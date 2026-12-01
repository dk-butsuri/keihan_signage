"""番組表（docs/program-plan.md の6章）。検証・評価・今のデータからの移行・1日ぶんの区間まとめ。

ファイルや時計には触れない純粋な関数だけを置く（controller/main.py が読み書きと配信を受け持つ）。
"""
import calendar
import json
import re
import secrets
from datetime import date, datetime, timedelta
from typing import Callable, Iterable, Optional

VERSION = 2
DAY_NAMES = "月火水木金土日"
MAX_SHOW = 6
_BLOCK_ID = re.compile(r"b-[0-9a-f]{6}")
_PERIOD_ID = re.compile(r"p-[0-9a-f]{6}")
_ITEM_ID = re.compile(r"m-[0-9a-f]{12}")
_DECORATION_ID = re.compile(r"[a-z0-9-]{1,32}")
_TIME = re.compile(r"\d\d:\d\d")
_MONTH_DAY = re.compile(r"(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])")
_FULL_DATE = re.compile(r"\d{4}-\d\d-\d\d")


class ProgramError(ValueError):
    """検証に通らなかったとき。文は利用者にそのまま見せる（日本語で、どこが悪いかを含める）"""


def _day_label(block: dict) -> str:
    day = block.get("day")
    return DAY_NAMES[day - 1] if isinstance(day, int) and not isinstance(day, bool) and 1 <= day <= 7 else "?"


def _block_label(where: str, block, index: int) -> str:
    if isinstance(block, dict) and isinstance(block.get("from"), str) and isinstance(block.get("to"), str):
        return f"{where}の{_day_label(block)}曜 {block['from']}〜{block['to']} のブロック"
    return f"{where}の{index + 1}番目のブロック"


def _minutes(text: str) -> int:
    return int(text[:2]) * 60 + int(text[3:])


def _check_time(value, label: str, lowest: int, highest: int) -> str:
    if not (isinstance(value, str) and _TIME.fullmatch(value)):
        raise ProgramError(f"{label}: 時刻は「12:35」のように入れてください")
    minutes = _minutes(value)
    if value[3:] >= "60" or minutes % 5 or not lowest <= minutes <= highest:
        raise ProgramError(f"{label}: 時刻 {value} は使えません（5分刻みで、始まりは 00:00〜23:55、終わりは 00:05〜24:00）")
    return value


def _valid_month_day(value) -> bool:
    if not (isinstance(value, str) and _MONTH_DAY.fullmatch(value)):
        return False
    month, day = int(value[:2]), int(value[3:])
    return day <= calendar.monthrange(2000, month)[1]


def _check_show(show, label: str, screens: Optional[dict]) -> list[dict]:
    if not isinstance(show, list) or not 1 <= len(show) <= MAX_SHOW:
        raise ProgramError(f"{label}: 出すものは1〜{MAX_SHOW}個にしてください")
    out = []
    for entry in show:
        if not isinstance(entry, dict) or not isinstance(entry.get("screen"), str):
            raise ProgramError(f"{label}: 出すものの画面が指定されていません")
        screen = entry["screen"]
        # screens が None のときは画面の一覧が無い（transit に届かない）ので、画面の種類は見ず形だけ確かめる
        manifest = {"selectable": True, "item": "item" in entry} if screens is None else screens.get(screen)
        if manifest is None or not manifest.get("selectable"):
            raise ProgramError(f"{label}: 画面「{screen}」は選べません")
        item = {"screen": screen}
        if manifest.get("item"):
            if not (isinstance(entry.get("item"), str) and _ITEM_ID.fullmatch(entry["item"])):
                raise ProgramError(f"{label}: 画面「{manifest.get('label', screen)}」には素材を選んでください")
            item["item"] = entry["item"]
        elif "item" in entry:
            raise ProgramError(f"{label}: 画面「{manifest.get('label', screen)}」は素材を取りません")
        seconds = entry.get("seconds")
        if len(show) >= 2 or seconds is not None:
            if not (isinstance(seconds, int) and not isinstance(seconds, bool) and 5 <= seconds <= 600):
                raise ProgramError(f"{label}: 秒数は 5〜600 の整数にしてください（画面「{manifest.get('label', screen)}」）")
            item["seconds"] = seconds
        out.append(item)
    return out


def _check_blocks(blocks, where: str, screens: Optional[dict], used_ids: set) -> list[dict]:
    if not isinstance(blocks, list):
        raise ProgramError(f"{where}: blocks は配列にしてください")
    out = []
    for index, block in enumerate(blocks):
        label = _block_label(where, block, index)
        if not isinstance(block, dict):
            raise ProgramError(f"{label}: ブロックの形が違います")
        block_id = block.get("id")
        if not (isinstance(block_id, str) and _BLOCK_ID.fullmatch(block_id)):
            raise ProgramError(f"{label}: id は b- と16進6桁にしてください")
        if block_id in used_ids:
            raise ProgramError(f"{label}: id {block_id} が重複しています")
        used_ids.add(block_id)
        day = block.get("day")
        if not (isinstance(day, int) and not isinstance(day, bool) and 1 <= day <= 7):
            raise ProgramError(f"{label}: 曜日は 1（月）〜7（日）にしてください")
        start = _check_time(block.get("from"), f"{label}の始まり", 0, 23 * 60 + 55)
        end = _check_time(block.get("to"), f"{label}の終わり", 5, 24 * 60)
        if _minutes(start) >= _minutes(end):
            raise ProgramError(f"{label}: 終わりは始まりより後にしてください")
        out.append({"id": block_id, "day": day, "from": start, "to": end, "show": _check_show(block.get("show"), label, screens)})
    for day in range(1, 8):
        same_day = sorted((b for b in out if b["day"] == day), key=lambda b: b["from"])
        for earlier, later in zip(same_day, same_day[1:]):
            if later["from"] < earlier["to"]:
                raise ProgramError(f"{where}の{DAY_NAMES[day - 1]}曜: {earlier['from']}〜{earlier['to']} と {later['from']}〜{later['to']} のブロックが重なっています")
    return out


def _check_period_dates(period: dict, label: str) -> None:
    start, end = period.get("from"), period.get("to")
    if isinstance(start, str) and isinstance(end, str) and _FULL_DATE.fullmatch(start) and _FULL_DATE.fullmatch(end):
        try:
            first, last = date.fromisoformat(start), date.fromisoformat(end)
        except ValueError:
            raise ProgramError(f"{label}: 日付が正しくありません")
        if first > last:
            raise ProgramError(f"{label}: 終わりは始まり以降の日にしてください")
    elif not (_valid_month_day(start) and _valid_month_day(end)):
        raise ProgramError(f"{label}: 期間の始まりと終わりは、どちらも「2026-12-20」か、どちらも「12-20」の形にしてください")


def validate(program, screens: Optional[dict], decorations: Optional[Iterable[str]] = None) -> dict:
    """番組表（6.1）を検証し、知っているキーだけにそろえたものを返す。screens は id → manifest。
    decorations は transit の装飾の一覧（id）。渡すと、一覧にも known にも無い装飾を弾く。
    item を持つ画面は形だけ見て、素材が実在するかは見ない（消えた素材は評価のときに除く。6.2）"""
    if not isinstance(program, dict) or program.get("version") != VERSION:
        raise ProgramError(f"番組表の version は {VERSION} にしてください")
    usual = program.get("usual")
    if not isinstance(usual, dict):
        raise ProgramError("いつもの1週間（usual）がありません")
    used_ids: set = set()
    out_usual = {"background": _check_show(usual.get("background"), "いつもの1週間の「塗っていない時間」", screens),
                 "blocks": _check_blocks(usual.get("blocks"), "いつもの1週間", screens, used_ids)}
    periods = program.get("periods")
    if not isinstance(periods, list):
        raise ProgramError("periods は配列にしてください")
    out_periods = []
    for index, period in enumerate(periods):
        if not isinstance(period, dict):
            raise ProgramError(f"{index + 1}番目の期間の形が違います")
        name = period.get("name")
        label = f"期間「{name}」" if isinstance(name, str) and name else f"{index + 1}番目の期間"
        period_id = period.get("id")
        if not (isinstance(period_id, str) and _PERIOD_ID.fullmatch(period_id)):
            raise ProgramError(f"{label}: id は p- と16進6桁にしてください")
        if period_id in used_ids:
            raise ProgramError(f"{label}: id {period_id} が重複しています")
        used_ids.add(period_id)
        if not (isinstance(name, str) and 1 <= len(name) <= 20):
            raise ProgramError(f"{label}: 名前は1〜20文字にしてください")
        _check_period_dates(period, label)
        out_periods.append({"id": period_id, "name": name, "from": period["from"], "to": period["to"],
                            "blocks": _check_blocks(period.get("blocks"), label, screens, used_ids)})
    return {"version": VERSION, "usual": out_usual, "periods": out_periods,
            "decorations": _check_decorations(program.get("decorations"), decorations)}


def _check_decorations(data, available: Optional[Iterable[str]]) -> dict:
    if not isinstance(data, dict):
        raise ProgramError("装飾（decorations）がありません")
    known = data.get("known")
    if not (isinstance(known, list) and all(isinstance(k, str) and _DECORATION_ID.fullmatch(k) for k in known)):
        raise ProgramError("装飾の known は装飾の id の配列にしてください")
    known = list(dict.fromkeys(known))
    override = data.get("override")
    if override is not None and not (isinstance(override, str) and _DECORATION_ID.fullmatch(override)):
        raise ProgramError("装飾の強制（override）は null か \"off\" か装飾の id にしてください")
    items = data.get("items")
    if not isinstance(items, list):
        raise ProgramError("装飾の items は配列にしてください")
    allowed = set(available) | set(known) if available else None
    out, seen = [], set()
    for item in items:
        if not (isinstance(item, dict) and isinstance(item.get("id"), str) and _DECORATION_ID.fullmatch(item["id"])):
            raise ProgramError("装飾の id が正しくありません")
        name = item["id"]
        if name in seen:
            raise ProgramError(f"装飾「{name}」が重複しています")
        seen.add(name)
        if allowed is not None and name not in allowed:
            raise ProgramError(f"装飾「{name}」は transit にありません")
        if not (_valid_month_day(item.get("from")) and _valid_month_day(item.get("to"))):
            raise ProgramError(f"装飾「{name}」の期間は「12-01」のように月-日で入れてください")
        if not isinstance(item.get("enabled"), bool):
            raise ProgramError(f"装飾「{name}」の enabled は真偽にしてください")
        out.append({"id": name, "from": item["from"], "to": item["to"], "enabled": item["enabled"]})
    return {"items": out, "override": override, "known": known}


def validate_show(show, label: str, screens: Optional[dict]) -> list[dict]:
    """手動の切り替え（6.5）の show。ブロックの show と同じ検証"""
    return _check_show(show, label, screens)


def _clamp(year: int, month: int, day: int) -> date:
    # 毎年の期間の 02-29 は、うるう年でない年には 02-28 として扱う
    return date(year, month, min(day, calendar.monthrange(year, month)[1]))


def _span(start: str, end: str, day: date) -> Optional[tuple[date, date]]:
    """期間 start〜end が day を含むときの、その期間の実際の（始まりの日, 終わりの日）。含まなければ None"""
    if len(start) == 10:
        first, last = date.fromisoformat(start), date.fromisoformat(end)
        return (first, last) if first <= last and first <= day <= last else None
    wraps = start > end
    for year in (day.year - 1, day.year):
        first = _clamp(year, int(start[:2]), int(start[3:]))
        last = _clamp(year + 1 if wraps else year, int(end[:2]), int(end[3:]))
        if first <= day <= last:
            return first, last
    return None


def _shortest(candidates: list[tuple[date, date, int, dict]]) -> list[dict]:
    """短い順（同じなら始まりの遅い順、それも同じなら後ろにあるもの順）"""
    return [c[3] for c in sorted(candidates, key=lambda c: ((c[1] - c[0]).days, -c[0].toordinal(), -c[2]))]


def _block_at(blocks: list[dict], weekday: int, clock: str, item_exists: Callable[[str], bool]):
    for block in blocks:
        if block["day"] == weekday and block["from"] <= clock < block["to"]:
            show = [e for e in block["show"] if "item" not in e or item_exists(e["item"])]
            if show:
                return block, show
    return None


def _decoration(program: dict, day: date, available: Optional[set]) -> Optional[str]:
    data = program["decorations"]
    if data["override"] is not None:
        chosen = None if data["override"] == "off" else data["override"]
        return chosen if chosen is None or available is None or chosen in available else None
    found = []
    for index, item in enumerate(data["items"]):
        if not item["enabled"] or (available is not None and item["id"] not in available):
            continue
        span = _span(item["from"], item["to"], day)
        if span:
            found.append(((span[1] - span[0]).days, index, item["id"]))
    return min(found)[2] if found else None


def _evaluate(program: dict, day: date, clock: str, item_exists: Callable[[str], bool]) -> dict:
    weekday = day.isoweekday()
    candidates = []
    for index, period in enumerate(program["periods"]):
        span = _span(period["from"], period["to"], day)
        if span:
            candidates.append((span[0], span[1], index, period))
    for period in _shortest(candidates):
        hit = _block_at(period["blocks"], weekday, clock, item_exists)
        if hit:
            return {"show": hit[1], "source": {"kind": "period", "id": period["id"], "block": hit[0]["id"]}}
    hit = _block_at(program["usual"]["blocks"], weekday, clock, item_exists)
    if hit:
        return {"show": hit[1], "source": {"kind": "usual", "id": None, "block": hit[0]["id"]}}
    show = [e for e in program["usual"]["background"] if "item" not in e or item_exists(e["item"])]
    return {"show": show, "source": {"kind": "background", "id": None, "block": None}}


def _never(item: str) -> bool:
    return False


def evaluate(program: dict, at: datetime, item_exists: Optional[Callable[[str], bool]] = None,
             decorations: Optional[Iterable[str]] = None) -> dict:
    """6.2。item_exists は素材が実在し期限内かを返す（素材がまだ無いあいだは省略でき、item を持つ要素はすべて除かれる）。
    decorations は transit の装飾の一覧（id）。渡すと、一覧に無い装飾を除く"""
    available = set(decorations) if decorations is not None else None
    result = _evaluate(program, at.date(), f"{at.hour:02d}:{at.minute:02d}", item_exists or _never)
    result["decoration"] = _decoration(program, at.date(), available)
    return result


def day_segments(program: dict, day: date, item_exists: Optional[Callable[[str], bool]] = None,
                 decorations: Optional[Iterable[str]] = None) -> dict:
    """その日の 0〜24時を1分ごとに評価し、結果が同じ区間をまとめる（7.6 の day）"""
    exists = item_exists or _never
    segments: list[dict] = []
    for minute in range(24 * 60):
        clock = f"{minute // 60:02d}:{minute % 60:02d}"
        result = _evaluate(program, day, clock, exists)
        if segments and segments[-1]["show"] == result["show"] and segments[-1]["source"] == result["source"]:
            continue
        if segments:
            segments[-1]["to"] = clock
        segments.append({"from": clock, **result, "to": "24:00"})
    available = set(decorations) if decorations is not None else None
    return {"date": day.isoformat(), "segments": segments, "decoration": _decoration(program, day, available)}


def _new_id(prefix: str, digits: int, used: set) -> str:
    while True:
        value = prefix + secrets.token_hex(digits // 2)
        if value not in used:
            used.add(value)
            return value


def new_block_id(program: dict) -> str:
    used = {b["id"] for b in program["usual"]["blocks"]} | {b["id"] for p in program["periods"] for b in p["blocks"]}
    return _new_id("b-", 6, used)


def migrate(schedule: dict, seasons: dict) -> dict:
    """今の schedule.json（予定）と装飾の一覧（controller.load_seasons() の形）から、同じ動きになる番組表を作る（6.7）。
    ブロックは5分刻みなので、5分刻みでない予定の時刻は手前の5分に切り下げる"""
    default = schedule.get("default_mode", "transit")
    points = [(0, default)]
    for rule in sorted(schedule.get("rules", []), key=lambda r: r["time"]):
        hour, minute = rule["time"].split(":")
        points.append((int(hour) * 60 + int(minute), rule["mode"]))
    used: set = set()
    blocks = []
    for index, (start, mode) in enumerate(points):
        end = points[index + 1][0] if index + 1 < len(points) else 24 * 60
        start, end = start // 5 * 5, end // 5 * 5
        if mode == default or start >= end:
            continue
        for day in range(1, 8):
            blocks.append({"id": _new_id("b-", 6, used), "day": day, "from": f"{start // 60:02d}:{start % 60:02d}",
                           "to": f"{end // 60:02d}:{end % 60:02d}", "show": [{"screen": mode}]})
    items, known = [], []
    for period in seasons["periods"]:
        if period["id"] not in known:
            known.append(period["id"])
            items.append({"id": period["id"], "from": period["from"], "to": period["to"], "enabled": True})
    return {"version": VERSION, "usual": {"background": [{"screen": default}], "blocks": blocks}, "periods": [],
            "decorations": {"items": items, "override": seasons.get("override"), "known": known}}


def add_known(program: dict, catalog: list[dict]) -> bool:
    """transit の装飾の一覧に、known に無い装飾が増えていたら、meta.json の期間で items の末尾に足す。足したら True"""
    data = program["decorations"]
    changed = False
    for entry in catalog:
        if entry["id"] in data["known"]:
            continue
        data["known"].append(entry["id"])
        if not any(item["id"] == entry["id"] for item in data["items"]):
            data["items"].append({"id": entry["id"], "from": entry["from"], "to": entry["to"], "enabled": True})
        changed = True
    return changed


def dump(program: dict) -> str:
    return json.dumps(program, ensure_ascii=False, indent=2)

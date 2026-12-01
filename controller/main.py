import asyncio
import json
import os
import re
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import AsyncGenerator, Optional

import httpx
import yaml

try:
    from version import VersionBook, code_hash
except ImportError:  # テストでは controller パッケージとして読み込む
    from controller.version import VersionBook, code_hash
try:
    import program as programs
except ImportError:
    from controller import program as programs
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import HTMLResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from fastapi.middleware.cors import CORSMiddleware

TRANSIT_URL = os.getenv("TRANSIT_URL", "http://transit:8000")
CLOCK_URL = os.getenv("CLOCK_URL", "http://transit:8000/clock")
# 未設定なら管理操作をすべて拒否する。既定のパスワードで動かさないため
ADMIN_TOKEN = os.getenv("ADMIN_TOKEN", "")
DATA_DIR = Path(os.getenv("DATA_DIR", "/app/data"))
# 旧い予定・装飾の設定。番組表への移行（起動時に1回）でだけ読む。以後は読まない
SCHEDULE_FILE = DATA_DIR / "schedule.json"
# 番組表（docs/program-plan.md）。端末が見るのは PROGRAM_FILE だけで、管理画面の編集は DRAFT_FILE に入る
PROGRAM_FILE = DATA_DIR / "program.json"
DRAFT_FILE = DATA_DIR / "program.draft.json"
# バージョン（YYMMDD-N）の記録。controller と transit のプログラムが変わるたびに進む（version.py）
versions = VersionBook(DATA_DIR / "version.json")
CONFIG_FILE = Path(os.getenv("CONFIG_FILE", "/app/config.yml"))

VALID_MODES = {"transit", "clock"}
SERVICE_URLS = {"transit": TRANSIT_URL, "clock": CLOCK_URL}

app = FastAPI()
templates = Jinja2Templates(directory="templates")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 手動の切り替え（{"show": [...], "until": datetime}）。メモリだけに持つので、controller を作り直すと戻る（今までと同じ）
manual_override: Optional[dict] = None
# 公開中の番組表。起動時に program.json から読む（無ければ今の予定から作る）
program: dict = {"version": programs.VERSION, "usual": {"background": [{"screen": "clock"}], "blocks": []},
                 "periods": [], "decorations": {"items": [], "override": None, "known": []}}
# transit の /api/status から読んだ割り込みの材料。_poll_transit が30秒ごとに取り直す
transit_state = {"weather_warnings": 0, "keihan_affected": False}
# 起動から最初の配信まで、配信を止めておく。transit の一覧が取れる前は、画面の一覧が空のまま端末に届いてしまうため。
# テストはアプリの起動を通らないので、最初から開けておく
first_delivery = asyncio.Event()
first_delivery.set()
STARTUP_WAIT_SECONDS = 10
subscribers: list[asyncio.Queue] = []
display_clients: dict[int, dict] = {}
# 端末が自分で送ってくる画面・OSの情報。端末のタブごとの id で引く
display_info: dict[str, dict] = {}
FRAMES_HISTORY = 60


def _require_admin(request: Request) -> None:
    if not ADMIN_TOKEN or request.headers.get("Authorization", "") != f"Bearer {ADMIN_TOKEN}":
        raise HTTPException(status_code=401, detail="Unauthorized")


def load_schedule() -> dict:
    try:
        data = json.loads(SCHEDULE_FILE.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            return data
    except (OSError, ValueError):
        pass
    return {"default_mode": "transit", "rules": []}



# 旧い季節の装飾の設定（season.json）。番組表への移行でだけ読む。装飾は transit の templates/seasons/ のフォルダ名
SEASON_FILE = DATA_DIR / "season.json"
_SEASON_ID = re.compile(r"[a-z0-9-]{1,32}")
_MONTH_DAY = re.compile(r"(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])")
# 装飾の一覧（名前と既定の期間。transit の templates/seasons/*/meta.json）。_poll_transit が30秒ごとに取り直す
season_catalog: list[dict] = []
# 画面パッケージの一覧（transit の templates/screens/*/manifest.json）。season_catalog と同じく _poll_transit が取り直す
screen_catalog: list[dict] = []


def load_seasons() -> dict:
    """装飾の一覧に、管理画面で変えた期間（season.json）を重ねたもの。一覧にあって保存していない装飾は meta.json の期間"""
    try:
        saved = _valid_seasons(json.loads(SEASON_FILE.read_text(encoding="utf-8")))
    except (OSError, ValueError):
        saved = {"override": None, "periods": []}
    if not season_catalog:
        return {"override": saved["override"], "periods": [{**p, "label": p["id"]} for p in saved["periods"]]}
    chosen = {p["id"]: p for p in saved["periods"]}
    periods = [{"id": item["id"], "label": item["label"], "from": chosen.get(item["id"], item)["from"],
                "to": chosen.get(item["id"], item)["to"]} for item in season_catalog]
    return {"override": saved["override"], "periods": periods}


def _valid_catalog(items) -> list[dict]:
    if not isinstance(items, list):
        raise ValueError("seasons must be a list")
    catalog = []
    for item in items:
        if not (isinstance(item, dict) and isinstance(item.get("id"), str) and _SEASON_ID.fullmatch(item["id"])
                and isinstance(item.get("label"), str)
                and all(isinstance(item.get(k), str) and _MONTH_DAY.fullmatch(item[k]) for k in ("from", "to"))):
            raise ValueError("each season needs id, label, from and to")
        catalog.append({key: item[key] for key in ("id", "label", "from", "to")})
    return catalog


def _valid_screens(items) -> list[dict]:
    if not isinstance(items, list):
        raise ValueError("screens must be a list")
    for item in items:
        if not (isinstance(item, dict) and isinstance(item.get("id"), str) and isinstance(item.get("entry"), str)
                and isinstance(item.get("label"), str) and item.get("features") in ("reload", "refresh", "ignore")
                and item.get("enter") in ("hold", "none") and isinstance(item.get("special"), dict)
                and isinstance(item.get("outros"), list)):
            raise ValueError("each screen needs id, label, entry, enter, features, special and outros")
    return items


def _valid_seasons(data) -> dict:
    if not isinstance(data, dict) or not isinstance(data.get("periods"), list):
        raise ValueError("periods must be a list")
    override = data.get("override")
    if override is not None and not (isinstance(override, str) and _SEASON_ID.fullmatch(override)):
        raise ValueError("override must be null, \"off\" or a season id")
    periods = []
    for period in data["periods"]:
        values = [period.get(key) for key in ("id", "from", "to")] if isinstance(period, dict) else [None]
        if not all(isinstance(value, str) for value in values):
            raise ValueError("each period needs id, from and to")
        if not (_SEASON_ID.fullmatch(values[0]) and _MONTH_DAY.fullmatch(values[1]) and _MONTH_DAY.fullmatch(values[2])):
            raise ValueError("id must be a season id, from and to must be MM-DD")
        periods.append(dict(zip(("id", "from", "to"), values)))
    return {"override": override, "periods": periods}


def _features() -> dict:
    """表示する情報のオン・オフ。管理画面と同じく、書かれていない項目はオンとみなす"""
    try:
        features = (yaml.safe_load(CONFIG_FILE.read_text(encoding="utf-8")) or {}).get("features") or {}
    except Exception:
        features = {}
    return {key: features.get(key, True) is not False for key in ("trains", "buses", "delays", "weather")}


def _transit_features() -> tuple[bool, bool]:
    """列車とバスがそれぞれオンか"""
    features = _features()
    return features["trains"], features["buses"]


def _transit_disabled() -> bool:
    """列車とバスがどちらもオフなら、交通情報の画面に出すものがないので時計にする"""
    return _transit_features() == (False, False)


# 京阪が見合わせ時の画面（transit の /api/status の trains.suspended）になっているか。schedule_loop が30秒ごとに取り直す
keihan_suspended = False


def _interrupt() -> Optional[str]:
    """番組表より優先する割り込み（6.4）。最初に当てはまったもの"""
    if keihan_suspended:
        return "suspended"
    if transit_state["weather_warnings"] >= 1:
        return "weather"
    if transit_state["keihan_affected"]:
        return "keihan"
    return None


async def _poll_transit() -> Optional[bool]:
    """transit の /api/status を読み直す。見合わせ・割り込みの材料が変わったら True、変わらなければ False、取れなければ None
    （取れないときは前の状態のまま）。ついでに transit のプログラムのハッシュを読み、変わっていればバージョンを進めて端末に知らせる"""
    global keihan_suspended
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(f"{TRANSIT_URL}/api/status")
        status = response.json()
        suspended = bool(status["trains"]["suspended"])
    except Exception:
        return None
    build = versions.build
    try:
        versions.note("transit", status.get("code_hash") or "")
    except OSError:
        pass
    before = (keihan_suspended, _interrupt())
    keihan_suspended = suspended
    weather, delays = status.get("weather"), status.get("delays")
    transit_state["weather_warnings"] = weather["warnings"] if isinstance(weather, dict) and isinstance(weather.get("warnings"), int) else 0
    transit_state["keihan_affected"] = bool(delays.get("keihan_affected")) if isinstance(delays, dict) else False
    changed = before != (keihan_suspended, _interrupt())
    catalog_changed = False
    try:
        catalog = _valid_catalog(status.get("seasons"))
        catalog_changed = catalog != season_catalog
        season_catalog[:] = catalog
    except ValueError:
        pass
    try:
        screens = _valid_screens(status.get("screens"))
        catalog_changed = catalog_changed or screens != screen_catalog
        screen_catalog[:] = screens
    except ValueError:
        pass
    if season_catalog and first_delivery.is_set():
        try:
            catalog_changed = _add_known_decorations() or catalog_changed
        except OSError:
            pass
    if versions.build != build or catalog_changed:
        await broadcast_status()
    return changed


async def _refresh_suspension() -> bool:
    return bool(await _poll_transit())


def _transit_view() -> str:
    """交通情報の時間帯に出す画面。
    両方オンならいつもの画面（full）。片方だけオンなら、その発車案内を主役にした画面（transit の /board/...）。
    ただし京阪が見合わせ時の画面になるときは、片方だけでも、その専用の画面を持ついつもの画面にする"""
    trains, buses = _transit_features()
    if keihan_suspended:
        return "full"
    if trains and not buses:
        return "train"
    if buses and not trains:
        return "bus"
    return "full"


def _screen_id(mode: str) -> str:
    """いま出す画面パッケージの id。交通情報の時間帯は、列車とバスのオンオフで決まる画面（_transit_view）になる"""
    if mode == "transit":
        return {"bus": "board-bus", "train": "board-train"}.get(_transit_view(), "transit")
    return mode


def _screen_map() -> dict:
    return {item["id"]: item for item in screen_catalog}


def _decoration_ids() -> Optional[list[str]]:
    """transit の装飾の一覧。取れるまでは None（番組表の装飾をそのまま使う）"""
    return [item["id"] for item in season_catalog] if season_catalog else None


def _item_exists(item: str) -> bool:
    return False  # 素材（段階3）はまだ無いので、素材を持つ要素はすべて除かれる


def _active_override() -> Optional[dict]:
    global manual_override
    if manual_override and datetime.now() >= manual_override["until"]:
        manual_override = None
    return manual_override


def _replace_transit(entry: dict) -> dict:
    """番組表の「交通情報」は、列車とバスのオンオフに合わせて時計・バス「測量」・電車「測量」に置き換える（今までと同じ判定）"""
    if entry["screen"] != "transit":
        return entry
    return {**entry, "screen": "clock" if _transit_disabled() else _screen_id("transit")}


def _same_item(a: dict, b: dict) -> bool:
    return (a["screen"], a.get("item")) == (b["screen"], b.get("item"))


def _merge_same(show: list[dict]) -> list[dict]:
    """置き換えで同じ画面が並んだら1つにする（同じ画面への切り替えは起きないので、秒数だけ足す）"""
    merged: list[dict] = []
    for entry in show:
        if merged and _same_item(merged[-1], entry):
            if "seconds" in entry and "seconds" in merged[-1]:
                merged[-1]["seconds"] += entry["seconds"]
        else:
            merged.append(dict(entry))
    while len(merged) > 1 and _same_item(merged[0], merged[-1]):
        last = merged.pop()
        if "seconds" in last and "seconds" in merged[0]:
            merged[0]["seconds"] += last["seconds"]
    return merged


def _compose(now: datetime) -> dict:
    """いま端末に出すものを決める。番組表（または手動の切り替え）→ 交通情報の置き換え → 割り込み（6.4）の順"""
    result = programs.evaluate(program, now, _item_exists, _decoration_ids())
    override = _active_override()
    chosen = override["show"] if override else result["show"]
    show = _merge_same([_replace_transit(entry) for entry in chosen])
    manifests = _screen_map()
    show = [entry for entry in show if entry["screen"] in manifests]
    interrupt = _interrupt()
    if interrupt:
        transit_screens = [entry for entry in show if manifests[entry["screen"]]["transit"]]
        if transit_screens:
            show = [transit_screens[0]]
    show = [{**entry, "entry": manifests[entry["screen"]]["entry"]} for entry in show]
    return {"show": show, "interrupt": interrupt, "program_source": result["source"], "season": result["decoration"],
            "scheduled": chosen[0]["screen"] if chosen else None}


def _mode_status() -> dict:
    composed = _compose(datetime.now())
    override = _active_override()
    show = composed["show"]
    screen = show[0]["screen"] if show else None
    # mode・transit_view・screen は古い端末と管理画面のために残している（段階3で mode・transit_view を消す）
    status = {"mode": "clock" if screen == "clock" else "transit", "screen": screen, "show": show,
              "interrupt": composed["interrupt"], "program_source": composed["program_source"]}
    if override:
        status.update(source="manual", override_until=override["until"].isoformat())
    else:
        status.update(source="schedule", override_until=None)
    # 予定・手動で決まった画面は scheduled_mode に残し、オフが解ければそちらに戻す
    status["scheduled_mode"] = composed["scheduled"]
    status["transit_disabled"] = _transit_disabled()
    status["transit_view"] = _transit_view()
    status["features"] = _features()
    # 端末は build が変わったら画面を読み直す（version は人が読む番号）
    status["version"] = versions.version
    status["build"] = versions.build
    status["season"] = composed["season"]
    status["screens"] = {item["id"]: {key: value for key, value in item.items() if key != "id"} for item in screen_catalog}
    return status


async def broadcast_status() -> None:
    if not first_delivery.is_set():
        return
    payload = json.dumps(_mode_status())
    for q in subscribers:
        await q.put(payload)


def _write_json(path: Path, data) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(programs.dump(data), encoding="utf-8")
    os.replace(temporary, path)


def _read_program(path: Path) -> Optional[dict]:
    """番組表のファイルを検証して読む。無い・壊れているときは None。
    画面の一覧が取れていれば画面の種類まで見る（取れていなければ形だけ）"""
    try:
        return programs.validate(json.loads(path.read_text(encoding="utf-8")), _screen_map() or None, None)
    except (OSError, ValueError) as error:
        if path.exists():
            print(f"[program] {path.name} is invalid: {error}")
        return None


def _load_program() -> None:
    """公開中の番組表を読む。program.json が無ければ、今の schedule.json・season.json から作って、公開用と下書きの両方に書く（6.7）"""
    global program
    loaded = _read_program(PROGRAM_FILE)
    if loaded is not None:
        program = loaded
        return
    migrated = programs.migrate(load_schedule(), load_seasons())
    if PROGRAM_FILE.exists():
        # 壊れたファイルを自動で上書きしない。直るまでは今の予定から作ったものをメモリだけで使う
        program = migrated
        return
    try:
        _write_json(PROGRAM_FILE, migrated)
        _write_json(DRAFT_FILE, migrated)
    except OSError as error:
        print(f"[program] cannot write the migrated program: {error}")
    program = migrated
    print("[program] migrated schedule.json and season.json to program.json")


def _load_draft() -> dict:
    """下書き。無い・壊れているときは公開中のもの"""
    return _read_program(DRAFT_FILE) or program


def _add_known_decorations() -> bool:
    """transit の装飾の一覧に増えたものを、公開中と下書きの両方の番組表に足して保存する（6.1）。変えたら True"""
    changed = programs.add_known(program, season_catalog)
    if changed:
        _write_json(PROGRAM_FILE, program)
    draft = _read_program(DRAFT_FILE)
    if draft is not None:
        if programs.add_known(draft, season_catalog):
            _write_json(DRAFT_FILE, draft)
            changed = True
    elif changed:
        _write_json(DRAFT_FILE, program)
    return changed


async def schedule_loop() -> None:
    while True:
        await asyncio.sleep(30)
        try:
            await _refresh_suspension()
            # 番組表の時間帯の切り替わりと手動の切り替えの期限切れは、この30秒ごとの配信で端末に届く
            await broadcast_status()
        except Exception:
            pass


async def _startup_sequence() -> None:
    """transit の一覧（画面・装飾）が取れるまで最大 STARTUP_WAIT_SECONDS 秒、1秒ごとに試してから、最初の配信を始める"""
    try:
        deadline = time.monotonic() + STARTUP_WAIT_SECONDS
        while True:
            try:
                if await asyncio.wait_for(_poll_transit(), max(0.1, deadline - time.monotonic())) is not None:
                    break
            except asyncio.TimeoutError:
                pass
            if time.monotonic() >= deadline:
                break
            await asyncio.sleep(1)
        _load_program()
        if season_catalog:
            try:
                _add_known_decorations()
            except OSError:
                pass
    except Exception as error:
        print(f"[startup] {error!r}")
    finally:
        first_delivery.set()
        await broadcast_status()


@app.on_event("startup")
async def startup() -> None:
    try:
        versions.note("controller", code_hash(Path(__file__).parent))
    except OSError:
        pass
    first_delivery.clear()
    asyncio.create_task(_startup_sequence())
    asyncio.create_task(schedule_loop())


async def _wait_first_delivery() -> None:
    try:
        await asyncio.wait_for(first_delivery.wait(), STARTUP_WAIT_SECONDS + 5)
    except asyncio.TimeoutError:
        pass


@app.get("/", response_class=HTMLResponse)
async def display(request: Request):
    return templates.TemplateResponse("display.html", {"request": request})


SERVICE_WORKER = Path(__file__).parent / "sw.js"


# 範囲を / にするため、ルートから配る。build を埋め込むので、版が変わるとブラウザが新しい版に入れ替える
@app.get("/sw.js")
async def service_worker():
    return Response(content=SERVICE_WORKER.read_text(encoding="utf-8").replace("__BUILD__", versions.build),
                    media_type="text/javascript", headers={"Cache-Control": "no-cache"})


@app.get("/admin", response_class=HTMLResponse)
async def admin(request: Request):
    return templates.TemplateResponse("admin.html", {"request": request})


@app.get("/admin/program", response_class=HTMLResponse)
async def admin_program(request: Request):
    return templates.TemplateResponse("program.html", {"request": request, "build": versions.build})


# 他のルートより前に置く必要はない（/static で始まるパスは他のどのルートにも当たらない）
app.mount("/static", StaticFiles(directory=Path(__file__).parent / "static"), name="static")


@app.get("/api/version")
async def get_version():
    return versions.summary()


@app.get("/api/mode")
async def get_mode():
    await _wait_first_delivery()
    return _mode_status()


async def _start_override(show, minutes) -> dict:
    global manual_override
    if not (isinstance(minutes, int) and not isinstance(minutes, bool) and 1 <= minutes <= 24 * 60):
        raise HTTPException(status_code=400, detail="minutes は 1〜1440 の整数にしてください")
    try:
        checked = programs.validate_show(show, "手動の切り替え", _screen_map() or None)
    except programs.ProgramError as error:
        raise HTTPException(status_code=400, detail=str(error))
    manual_override = {"show": checked, "until": datetime.now() + timedelta(minutes=minutes)}
    await broadcast_status()
    return _mode_status()


@app.post("/api/override")
async def set_override(request: Request):
    _require_admin(request)
    body = await request.json()
    return await _start_override(body.get("show"), body.get("minutes", 60))


@app.delete("/api/override")
async def clear_override(request: Request):
    _require_admin(request)
    global manual_override
    manual_override = None
    await broadcast_status()
    return _mode_status()


# 古い管理画面が使う入口。画面を1つ選ぶ手動の切り替えと同じ
@app.post("/api/mode")
async def set_mode(request: Request):
    _require_admin(request)
    body = await request.json()
    mode = body.get("mode")
    if mode not in VALID_MODES:
        raise HTTPException(status_code=400, detail=f"mode must be one of {VALID_MODES}")
    return await _start_override([{"screen": mode}], int(body.get("override_minutes", 60)))


@app.delete("/api/mode/override")
async def clear_mode_override(request: Request):
    return await clear_override(request)


@app.get("/api/mode/stream")
async def mode_stream(request: Request):
    queue: asyncio.Queue = asyncio.Queue()
    subscribers.append(queue)
    # 管理画面以外の接続はすべて表示端末として数える（更新前に開いた端末は client を付けずに接続してくる）
    is_display = request.query_params.get("client") != "admin"
    if is_display:
        display_clients[id(queue)] = {"since": datetime.now(), "id": request.query_params.get("id", "")[:64]}

    async def event_generator() -> AsyncGenerator[str, None]:
        try:
            await _wait_first_delivery()
            yield f"data: {json.dumps(_mode_status())}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    payload = await asyncio.wait_for(queue.get(), timeout=25)
                    yield f"data: {payload}\n\n"
                except asyncio.TimeoutError:
                    # コメント行だと端末の onmessage に届かず、途切れたことに気づけないので、名前付きのイベントで送る
                    yield "event: ping\ndata: {}\n\n"
        finally:
            subscribers.remove(queue)
            display_clients.pop(id(queue), None)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/api/auth")
async def check_auth(request: Request):
    _require_admin(request)
    return Response(status_code=204)


def _display_groups() -> list[dict]:
    """つながっている端末を、タブごとの id でまとめる。
    Cloudflare 越しだと切れた接続がしばらく残るので、同じタブの接続は1台に数える（id を送らない古い端末は1本ずつ）"""
    groups: dict[str, dict] = {}
    for key, client in display_clients.items():
        group_key = client["id"] or f"conn-{key}"
        group = groups.setdefault(group_key, {"id": client["id"], "since": client["since"], "connections": 0})
        group["since"] = max(group["since"], client["since"])
        group["connections"] += 1
    return sorted(groups.values(), key=lambda g: g["since"])


def _is_admin(request: Request) -> bool:
    return bool(ADMIN_TOKEN) and request.headers.get("Authorization", "") == f"Bearer {ADMIN_TOKEN}"


@app.get("/api/displays")
async def get_displays(request: Request):
    groups = _display_groups()
    result = {"count": len(groups), "connected_since": [g["since"].isoformat() for g in groups]}
    # 画面やOSの情報は端末を特定する手がかりになるので、ログインした管理画面にだけ返す
    if _is_admin(request):
        result["clients"] = [{"since": g["since"].isoformat(), "connections": g["connections"],
                              **display_info.get(g["id"], {})} for g in groups]
    return result


def _numbers(value, count: int) -> Optional[list]:
    if not isinstance(value, list) or len(value) != count or not all(isinstance(v, (int, float)) and 0 <= v < 100000 for v in value):
        return None
    return value


def _in_range(value, low, high, integer: bool) -> bool:
    # bool は int の仲間なので、true が 1 として通らないよう先に除く
    if isinstance(value, bool) or not isinstance(value, int if integer else (int, float)):
        return False
    return low <= value <= high


def _ago(milliseconds) -> Optional[datetime]:
    if not isinstance(milliseconds, (int, float)) or not 0 <= milliseconds < 400 * 86400000:
        return None
    return datetime.now() - timedelta(milliseconds=milliseconds)


@app.post("/api/displays/info", status_code=204)
async def post_display_info(request: Request):
    body = await request.body()
    if len(body) > 4096:
        raise HTTPException(status_code=413, detail="too large")
    try:
        data = json.loads(body)
    except ValueError:
        raise HTTPException(status_code=400, detail="invalid json")
    if not isinstance(data, dict) or not isinstance(data.get("id"), str) or not data["id"]:
        raise HTTPException(status_code=400, detail="id is required")
    connected = {c["id"] for c in display_clients.values()}
    for key in [k for k, v in display_info.items() if k not in connected and datetime.now() - v["updated"] > timedelta(hours=1)]:
        display_info.pop(key, None)
    if data["id"][:64] not in display_info and len(display_info) >= 50:
        raise HTTPException(status_code=429, detail="too many displays")
    frames = data.get("frames")
    if not (isinstance(frames, dict) and _in_range(frames.get("avg"), 0, 240, False) and _in_range(frames.get("min"), 0, 240, True)
            and _in_range(frames.get("seconds"), 1, 60, True)):
        frames = None
    else:
        frames = {"avg": frames["avg"], "min": frames["min"], "seconds": frames["seconds"]}
    previous = display_info.get(data["id"][:64], {}).get("frames_history", [])
    history = previous[-(FRAMES_HISTORY - 1):] if frames else previous
    display_info[data["id"][:64]] = {
        "user_agent": request.headers.get("user-agent", "")[:300],
        "screen": _numbers(data.get("screen"), 2), "viewport": _numbers(data.get("viewport"), 2),
        "dpr": data.get("dpr") if isinstance(data.get("dpr"), (int, float)) and 0 < data["dpr"] < 20 else None,
        "platform": _text(data.get("platform"), 40), "platform_version": _text(data.get("platform_version"), 40),
        "model": _text(data.get("model"), 80), "browser": _text(data.get("browser"), 80),
        "language": _text(data.get("language"), 20), "updated": datetime.now(),
        "tab_started": _ago(data.get("tab_age_ms")), "page_loaded": _ago(data.get("page_age_ms")),
        "page": _text(data.get("page"), 100), "build": _text(data.get("build"), 40), "version": _text(data.get("version"), 40),
        "frames": frames, "season": _text(data.get("season"), 40), "frames_history": history,
    }
    if frames:
        entry = display_info[data["id"][:64]]
        history.append({"at": entry["updated"].isoformat(), "avg": frames["avg"], "min": frames["min"],
                        "page": entry["page"], "season": entry["season"]})
    return Response(status_code=204)


# ホストが NTP で同期しているので、自前で NTP に問い合わせない（待つ間の分だけ表示が進んでいた）
@app.get("/api/time")
async def get_time():
    return JSONResponse(content={"ts": time.time()}, headers={"Cache-Control": "no-store"})



ERRORS_FILE = DATA_DIR / "errors.json"
ERRORS_KEEP = 100
ERROR_KINDS = {"error", "rejection", "resource", "offline"}
# 端末は認証なしで送ってくるので、外から大量に送られてもファイルが膨らまないよう、受け付ける量に上限を置く
ERROR_RATE_PER_MINUTE = 60
_error_times: list[float] = []


def load_errors() -> list[dict]:
    try:
        return json.loads(ERRORS_FILE.read_text(encoding="utf-8"))
    except Exception:
        return []


def _text(value, limit: int) -> str:
    return str(value or "")[:limit]


@app.post("/api/errors", status_code=204)
async def report_errors(request: Request):
    body = await request.body()
    if len(body) > 32768:
        raise HTTPException(status_code=413, detail="too large")
    try:
        reports = json.loads(body)
    except ValueError:
        raise HTTPException(status_code=400, detail="invalid json")
    if not isinstance(reports, list):
        raise HTTPException(status_code=400, detail="must be a list")
    now = time.time()
    _error_times[:] = [t for t in _error_times if now - t < 60]
    room = ERROR_RATE_PER_MINUTE - len(_error_times)
    if room <= 0:
        raise HTTPException(status_code=429, detail="too many reports")
    items = load_errors()
    by_key = {(i["kind"], i["message"], i["source"], i["page"]): i for i in items}
    stamp = datetime.now().isoformat(timespec="seconds")
    for report in reports[:min(20, room)]:
        if not isinstance(report, dict) or report.get("kind") not in ERROR_KINDS:
            continue
        _error_times.append(now)
        key = (report["kind"], _text(report.get("message"), 300), _text(report.get("source"), 200), _text(report.get("page"), 100))
        count = report.get("count")
        count = count if isinstance(count, int) and 0 < count < 10000 else 1
        item = by_key.get(key)
        if item is None:
            item = by_key[key] = {"kind": key[0], "message": key[1], "source": key[2], "page": key[3], "count": 0, "first": stamp}
        item["count"] += count
        item["last"] = stamp
        item["build"] = _text(report.get("build"), 20)
        item["detail"] = _text(report.get("detail"), 500)
    kept = sorted(by_key.values(), key=lambda i: i["last"], reverse=True)[:ERRORS_KEEP]
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    ERRORS_FILE.write_text(json.dumps(kept, ensure_ascii=False, indent=1), encoding="utf-8")
    return Response(status_code=204)


@app.get("/api/errors")
async def get_errors():
    return {"items": load_errors()}


@app.delete("/api/errors", status_code=204)
async def clear_errors(request: Request):
    _require_admin(request)
    ERRORS_FILE.unlink(missing_ok=True)
    return Response(status_code=204)


def _describe(entry: dict) -> dict:
    manifest = _screen_map().get(entry["screen"], {})
    thumb = manifest.get("thumb")
    return {**entry, "label": manifest.get("label", entry["screen"]),
            "thumb": f"/transit/screens/{entry['screen']}/{thumb}" if thumb else None, "transit": bool(manifest.get("transit"))}


def _check_program(data) -> dict:
    if not screen_catalog:
        raise HTTPException(status_code=503, detail="画面の一覧を transit から取得できません。しばらくしてからやり直してください")
    try:
        return programs.validate(data, _screen_map(), _decoration_ids())
    except programs.ProgramError as error:
        raise HTTPException(status_code=400, detail=str(error))


def _program_source(name: str) -> dict:
    if name == "draft":
        return _load_draft()
    if name == "published":
        return program
    raise HTTPException(status_code=400, detail="source は draft か published にしてください")


@app.get("/api/program")
async def get_program():
    draft = _load_draft()
    return {"published": program, "draft": draft, "dirty": draft != program,
            "screens": {item["id"]: {key: value for key, value in item.items() if key != "id"} for item in screen_catalog},
            "decorations": [{key: item[key] for key in ("id", "label", "from", "to")} for item in season_catalog]}


@app.put("/api/program/draft")
async def put_program_draft(request: Request):
    _require_admin(request)
    try:
        body = await request.json()
    except ValueError:
        raise HTTPException(status_code=400, detail="JSON として読めません")
    checked = _check_program(body)
    _write_json(DRAFT_FILE, checked)
    return {"draft": checked, "dirty": checked != program}


@app.post("/api/program/publish")
async def publish_program(request: Request):
    _require_admin(request)
    global program
    checked = _check_program(_load_draft())
    _write_json(PROGRAM_FILE, checked)
    _write_json(DRAFT_FILE, checked)
    program = checked
    await broadcast_status()
    return {"published": program, "dirty": False}


@app.delete("/api/program/draft")
async def discard_program_draft(request: Request):
    _require_admin(request)
    _write_json(DRAFT_FILE, program)
    return {"draft": program, "dirty": False}


@app.get("/api/program/at")
async def get_program_at(at: str, source: str = "published"):
    try:
        moment = datetime.strptime(at, "%Y-%m-%dT%H:%M")
    except ValueError:
        raise HTTPException(status_code=400, detail="at は 2026-12-22T15:00 の形にしてください")
    result = programs.evaluate(_program_source(source), moment, _item_exists, _decoration_ids())
    return {"at": at, **result, "show": [_describe(entry) for entry in result["show"]]}


@app.get("/api/program/day")
async def get_program_day(date: str, source: str = "published"):
    try:
        day = datetime.strptime(date, "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(status_code=400, detail="date は 2026-12-22 の形にしてください")
    result = programs.day_segments(_program_source(source), day, _item_exists, _decoration_ids())
    for segment in result["segments"]:
        segment["show"] = [_describe(entry) for entry in segment["show"]]
    return result


@app.get("/api/config")
async def get_config():
    if not CONFIG_FILE.exists():
        raise HTTPException(status_code=404, detail="config.yml not found")
    return Response(content=CONFIG_FILE.read_text(encoding="utf-8"), media_type="text/plain; charset=utf-8")


@app.get("/api/config/json")
async def get_config_json():
    if not CONFIG_FILE.exists():
        raise HTTPException(status_code=404, detail="config.yml not found")
    return yaml.safe_load(CONFIG_FILE.read_text(encoding="utf-8"))


@app.put("/api/config")
async def put_config(request: Request):
    _require_admin(request)
    text = (await request.body()).decode("utf-8")
    try:
        yaml.safe_load(text)
    except yaml.YAMLError as e:
        raise HTTPException(status_code=400, detail=f"Invalid YAML: {e}")
    return await _write_config(text)


@app.put("/api/config/json")
async def put_config_json(request: Request):
    _require_admin(request)
    data = await request.json()
    if not isinstance(data, dict):
        raise HTTPException(status_code=400, detail="config must be an object")
    return await _write_config(yaml.safe_dump(data, allow_unicode=True, sort_keys=False))


async def _write_config(text: str) -> dict:
    # config.yml はファイル単位の bind mount なので、置き換えずに中身だけ書き換える（inode を保つ）
    with CONFIG_FILE.open("r+", encoding="utf-8") as f:
        f.seek(0)
        f.write(text)
        f.truncate()
    try:
        async with httpx.AsyncClient(timeout=5) as client:
            await client.post(f"{TRANSIT_URL}/api/config/reload")
        reloaded = True
    except Exception:
        reloaded = False
    # 列車・バスをオフにしたら30秒を待たずに時計へ切り替える
    await broadcast_status()
    return {"ok": True, "reloaded": reloaded}


async def _proxy(target_base: str, path: str, request: Request) -> Response:
    url = f"{target_base}/{path}"
    async with httpx.AsyncClient(timeout=10) as client:
        try:
            resp = await client.request(
                method=request.method,
                url=url,
                params=request.query_params.multi_items(),
                headers={k: v for k, v in request.headers.items() if k.lower() != "host"},
                content=await request.body(),
            )
            excluded = {"transfer-encoding", "connection"}
            headers = {k: v for k, v in resp.headers.items() if k.lower() not in excluded}
            return Response(content=resp.content, status_code=resp.status_code, headers=headers)
        except httpx.RequestError:
            raise HTTPException(status_code=502, detail="Upstream unreachable")


@app.api_route("/demo", methods=["GET", "HEAD"])
@app.api_route("/demo/", methods=["GET", "HEAD"])
async def proxy_demo_root(request: Request):
    return await _proxy(TRANSIT_URL, "demo", request)


@app.post("/demo/playground/evaluate")
async def proxy_playground_evaluate(request: Request):
    return await _proxy(TRANSIT_URL, "demo/playground/evaluate", request)


@app.api_route("/demo/{path:path}", methods=["GET", "HEAD"])
async def proxy_demo(path: str, request: Request):
    return await _proxy(TRANSIT_URL, f"demo/{path}", request)


@app.api_route("/transit/{path:path}", methods=["GET", "HEAD", "POST"])
async def proxy_transit(path: str, request: Request):
    return await _proxy(TRANSIT_URL, path, request)


@app.api_route("/transit", methods=["GET", "HEAD", "POST"])
@app.api_route("/transit/", methods=["GET", "HEAD", "POST"])
async def proxy_transit_root(request: Request):
    return await _proxy(TRANSIT_URL, "", request)


@app.api_route("/clock/{path:path}", methods=["GET", "HEAD", "POST"])
async def proxy_clock(path: str, request: Request):
    return await _proxy(CLOCK_URL, path, request)


@app.api_route("/clock", methods=["GET", "HEAD", "POST"])
@app.api_route("/clock/", methods=["GET", "HEAD", "POST"])
async def proxy_clock_root(request: Request):
    return await _proxy(CLOCK_URL, "", request)

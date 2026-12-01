"""番組表（controller/program.py と、それを配信する controller/main.py）。docs/program-plan.md の6章・7.6"""
import asyncio
import copy
import json
from datetime import date, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

import screens
import seasons
from controller import main as controller
from controller import program as programs
from controller.program import ProgramError

SCREENS = {item["id"]: item for item in screens.catalog()}
# 素材を取る画面（段階3の media）。素材が実在しない扱いの検証に使う
SCREENS_WITH_MEDIA = {**SCREENS, "media": {**SCREENS["clock"], "label": "素材", "entry": "/transit/screens/media/", "item": True}}
ITEM = "m-0123456789ab"


def block(block_id, day, start, end, *screen, seconds=20):
    show = [{"screen": s} for s in screen]
    if len(show) > 1:
        show = [{**entry, "seconds": seconds} for entry in show]
    return {"id": block_id, "day": day, "from": start, "to": end, "show": show}


def make(blocks=(), periods=(), background="clock", decorations=None):
    return {"version": 2, "usual": {"background": [{"screen": background}], "blocks": list(blocks)}, "periods": list(periods),
            "decorations": decorations or {"items": [], "override": None, "known": []}}


def period(period_id, name, start, end, *blocks):
    return {"id": period_id, "name": name, "from": start, "to": end, "blocks": list(blocks)}


def at(text):
    return datetime.fromisoformat(text)


def screens_at(program, text, **kwargs):
    return [e["screen"] for e in programs.evaluate(program, at(text), **kwargs)["show"]]


# ---- 検証 ----

def test_valid_program_is_normalized():
    program = make([block("b-000001", 1, "12:35", "24:00", "transit")], [period("p-000001", "冬", "12-20", "12-25")])
    program["extra"] = 1
    checked = programs.validate(program, SCREENS)
    assert "extra" not in checked and checked["usual"]["blocks"][0]["show"] == [{"screen": "transit"}]


@pytest.mark.parametrize("change,message", [
    (lambda p: p.update(version=1), "version"),
    (lambda p: p["usual"]["blocks"].append(block("b-000001", 1, "12:35", "24:00", "transit")), "id b-000001 が重複"),
    (lambda p: p["usual"]["blocks"].append(block("x-1", 1, "12:35", "13:00", "transit")), "id は b-"),
    (lambda p: p["usual"]["blocks"].append(block("b-000002", 8, "12:35", "13:00", "transit")), "曜日"),
    (lambda p: p["usual"]["blocks"].append(block("b-000002", 1, "12:36", "13:00", "transit")), "5分刻み"),
    (lambda p: p["usual"]["blocks"].append(block("b-000002", 1, "12:35", "24:05", "transit")), "5分刻み"),
    (lambda p: p["usual"]["blocks"].append(block("b-000002", 1, "24:00", "24:00", "transit")), "5分刻み"),
    (lambda p: p["usual"]["blocks"].append(block("b-000002", 1, "13:00", "13:00", "transit")), "終わりは始まりより後"),
    (lambda p: p["usual"]["blocks"].append(block("b-000002", 1, "13:00", "12:00", "transit")), "終わりは始まりより後"),
    (lambda p: p["usual"]["blocks"].append(block("b-000002", 1, "12:00", "13:00", "board-bus")), "選べません"),
    (lambda p: p["usual"]["blocks"].append(block("b-000002", 1, "12:00", "13:00", "nope")), "選べません"),
    (lambda p: p["usual"]["blocks"].append({**block("b-000002", 1, "12:00", "13:00", "clock"), "show": []}), "1〜6個"),
    (lambda p: p["usual"]["blocks"].append(block("b-000002", 1, "12:00", "13:00", *["clock"] * 7)), "1〜6個"),
    (lambda p: p["usual"]["blocks"].append(block("b-000002", 1, "12:00", "13:00", "clock", "transit", seconds=3)), "秒数"),
    (lambda p: p["usual"]["blocks"].append(block("b-000002", 1, "12:00", "13:00", "clock", "transit", seconds=4)), "5〜600"),
    (lambda p: p["usual"]["blocks"].append(block("b-000002", 1, "12:00", "13:00", "clock", "transit", seconds=605)), "秒数"),
    (lambda p: p["usual"]["blocks"].append({**block("b-000002", 1, "12:00", "13:00", "clock", "transit"),
                                            "show": [{"screen": "clock", "seconds": 5}, {"screen": "transit"}]}), "秒数"),
    (lambda p: p["usual"]["blocks"].append({**block("b-000002", 1, "12:00", "13:00", "clock"), "show": [{"screen": "clock", "item": ITEM}]}), "素材を取りません"),
    (lambda p: p["usual"].update(background=[]), "塗っていない時間"),
    (lambda p: p["periods"].append(period("p-000001", "", "12-20", "12-25")), "名前は1〜20文字"),
    (lambda p: p["periods"].append(period("p-000001", "あ" * 21, "12-20", "12-25")), "名前は1〜20文字"),
    (lambda p: p["periods"].append(period("p-000001", "冬", "12-20", "2026-12-25")), "どちらも"),
    (lambda p: p["periods"].append(period("p-000001", "冬", "2026-12-26", "2026-12-25")), "終わりは始まり以降"),
    (lambda p: p["periods"].append(period("p-000001", "冬", "2026-02-30", "2026-03-01")), "日付が正しくありません"),
    (lambda p: p["periods"].append(period("p-000001", "冬", "13-01", "12-25")), "どちらも"),
    (lambda p: p["periods"].extend([period("p-000001", "冬", "12-20", "12-25"), period("p-000001", "春", "03-20", "03-25")]), "重複"),
    (lambda p: p["decorations"].update(known="x"), "known"),
    (lambda p: p["decorations"].update(override="../x"), "override"),
    (lambda p: p["decorations"]["items"].extend([{"id": "a", "from": "01-01", "to": "01-02", "enabled": True}] * 2), "重複"),
    (lambda p: p["decorations"]["items"].append({"id": "a", "from": "1-1", "to": "01-02", "enabled": True}), "月-日"),
    (lambda p: p["decorations"]["items"].append({"id": "a", "from": "02-30", "to": "03-02", "enabled": True}), "月-日"),
    (lambda p: p["decorations"]["items"].append({"id": "a", "from": "01-01", "to": "01-02", "enabled": 1}), "enabled"),
])
def test_invalid_programs_are_rejected_with_a_japanese_reason(change, message):
    program = make([block("b-000001", 1, "12:35", "24:00", "transit")])
    change(program)
    with pytest.raises(ProgramError) as error:
        programs.validate(program, SCREENS)
    assert message in str(error.value)


def test_overlapping_blocks_are_rejected_but_touching_ones_are_not():
    touching = make([block("b-000001", 1, "10:00", "12:00", "transit"), block("b-000002", 1, "12:00", "13:00", "clock"),
                     block("b-000003", 2, "10:00", "13:00", "clock")])
    programs.validate(touching, SCREENS)
    overlapping = make([block("b-000001", 1, "10:00", "12:05", "transit"), block("b-000002", 1, "12:00", "13:00", "clock")])
    with pytest.raises(ProgramError) as error:
        programs.validate(overlapping, SCREENS)
    assert "月曜" in str(error.value) and "重なっています" in str(error.value)
    # 期間の中も同じ規則で、別の表とは重なってよい
    in_period = make([block("b-000001", 1, "10:00", "12:00", "transit")],
                     [period("p-000001", "冬", "12-20", "12-25", block("b-000002", 1, "11:00", "13:00", "clock"),
                             block("b-000003", 1, "12:00", "14:00", "clock"))])
    with pytest.raises(ProgramError) as error:
        programs.validate(in_period, SCREENS)
    assert "冬" in str(error.value)


def test_leap_day_and_wrapping_periods_are_valid():
    programs.validate(make(periods=[period("p-000001", "うるう", "02-29", "03-01"), period("p-000002", "年末", "12-28", "01-03"),
                                    period("p-000003", "今年だけ", "2026-12-20", "2026-12-20")]), SCREENS)


def test_items_are_checked_by_shape_and_dropped_when_the_item_is_gone():
    program = make([{"id": "b-000001", "day": 1, "from": "12:00", "to": "13:00",
                     "show": [{"screen": "transit", "seconds": 20}, {"screen": "media", "item": ITEM, "seconds": 5}]}])
    programs.validate(program, SCREENS_WITH_MEDIA)
    for bad in ({"screen": "media", "seconds": 5}, {"screen": "media", "item": "m-1", "seconds": 5}):
        broken = copy.deepcopy(program)
        broken["usual"]["blocks"][0]["show"][1] = bad
        with pytest.raises(ProgramError) as error:
            programs.validate(broken, SCREENS_WITH_MEDIA)
        assert "素材" in str(error.value)
    assert screens_at(program, "2026-12-07T12:30") == ["transit"]  # 素材が無いので除かれる（2026-12-07 は月曜）
    assert screens_at(program, "2026-12-07T12:30", item_exists=lambda item: item == ITEM) == ["transit", "media"]


def test_validation_without_a_screen_list_checks_only_the_shape():
    programs.validate(make([block("b-000001", 1, "12:35", "24:00", "anything")]), None)
    with pytest.raises(ProgramError):
        programs.validate(make([block("b-000001", 1, "12:35", "25:00", "anything")]), None)


def test_unknown_decoration_is_rejected_unless_known():
    program = make(decorations={"items": [{"id": "gone", "from": "01-01", "to": "01-02", "enabled": True}], "override": None, "known": []})
    with pytest.raises(ProgramError):
        programs.validate(program, SCREENS, ["christmas"])
    program["decorations"]["known"] = ["gone"]
    programs.validate(program, SCREENS, ["christmas"])


# ---- 評価 ----

def test_usual_blocks_then_background():
    program = make([block("b-000001", 1, "12:35", "24:00", "transit")])
    assert programs.evaluate(program, at("2026-12-07T12:34"))["source"] == {"kind": "background", "id": None, "block": None}
    hit = programs.evaluate(program, at("2026-12-07T12:35"))
    assert hit["show"] == [{"screen": "transit"}] and hit["source"] == {"kind": "usual", "id": None, "block": "b-000001"}
    assert screens_at(program, "2026-12-07T23:59") == ["transit"]
    assert screens_at(program, "2026-12-08T12:35") == ["clock"]  # 火曜は塗っていない
    assert screens_at(program, "2026-12-14T00:00") == ["clock"]


def test_period_overrides_usual_and_a_gap_in_it_is_transparent():
    program = make([block("b-000001", 1, "12:35", "24:00", "transit")],
                   [period("p-000001", "冬", "2026-12-07", "2026-12-08", block("b-000002", 1, "10:00", "11:00", "clock", "transit"))])
    inside = programs.evaluate(program, at("2026-12-07T10:30"))
    assert inside["source"] == {"kind": "period", "id": "p-000001", "block": "b-000002"}
    assert [e["screen"] for e in inside["show"]] == ["clock", "transit"]
    # 期間の中の塗っていない時間は透明で、下のいつもの1週間がそのまま効く（背景ではなく、いつものブロック）
    assert programs.evaluate(program, at("2026-12-07T13:00"))["source"]["kind"] == "usual"
    assert programs.evaluate(program, at("2026-12-07T09:00"))["source"]["kind"] == "background"
    assert programs.evaluate(program, at("2026-12-14T10:30"))["source"]["kind"] == "background"  # 期間の外


def test_overlapping_periods_shortest_wins_then_later_start_then_later_in_list():
    long = period("p-000001", "長い", "2026-12-01", "2026-12-31", block("b-000001", 1, "00:00", "24:00", "transit"))
    short = period("p-000002", "短い", "2026-12-07", "2026-12-09", block("b-000002", 1, "00:00", "24:00", "clock"))
    assert screens_at(make(periods=[long, short]), "2026-12-07T12:00") == ["clock"]
    assert screens_at(make(periods=[short, long]), "2026-12-07T12:00") == ["clock"]
    # 同じ日数なら始まりの遅いほう
    early = period("p-000003", "先", "2026-12-05", "2026-12-08", block("b-000003", 1, "00:00", "24:00", "transit"))
    late = period("p-000004", "後", "2026-12-06", "2026-12-09", block("b-000004", 1, "00:00", "24:00", "clock"))
    assert screens_at(make(periods=[early, late]), "2026-12-07T12:00") == ["clock"]
    assert screens_at(make(periods=[late, early]), "2026-12-07T12:00") == ["clock"]
    # それも同じなら、periods の後ろにあるもの
    a = period("p-000005", "a", "2026-12-06", "2026-12-09", block("b-000005", 1, "00:00", "24:00", "transit"))
    b = period("p-000006", "b", "2026-12-06", "2026-12-09", block("b-000006", 1, "00:00", "24:00", "clock"))
    assert screens_at(make(periods=[a, b]), "2026-12-07T12:00") == ["clock"]
    assert screens_at(make(periods=[b, a]), "2026-12-07T12:00") == ["transit"]
    # 短い期間に塗っていない時間があれば、次に短い期間が効く
    gap = period("p-000007", "穴", "2026-12-07", "2026-12-07", block("b-000007", 1, "00:00", "01:00", "clock"))
    wide = period("p-000008", "広", "2026-12-01", "2026-12-31", block("b-000008", 1, "00:00", "24:00", "transit"))
    assert screens_at(make(periods=[gap, wide]), "2026-12-07T12:00") == ["transit"]
    assert screens_at(make(periods=[gap, wide]), "2026-12-07T00:30") == ["clock"]


@pytest.mark.parametrize("start,end,day,inside", [
    ("12-20", "12-25", "2026-12-20", True), ("12-20", "12-25", "2026-12-25", True), ("12-20", "12-25", "2026-12-26", False),
    ("12-20", "12-25", "2031-12-22", True),  # 毎年
    ("12-28", "01-03", "2026-12-28", True), ("12-28", "01-03", "2027-01-03", True), ("12-28", "01-03", "2027-01-04", False),
    ("12-28", "01-03", "2026-01-02", True), ("12-28", "01-03", "2026-12-27", False),
    ("2026-12-20", "2026-12-25", "2027-12-22", False),  # 年つきはその年だけ
    ("2026-12-20", "2026-12-25", "2026-12-22", True),
    ("02-29", "03-01", "2027-02-28", True), ("02-29", "03-01", "2027-03-01", True), ("02-29", "03-01", "2027-03-02", False),
    ("02-29", "03-01", "2028-02-29", True),
])
def test_period_dates(start, end, day, inside):
    program = make(periods=[period("p-000001", "p", start, end, block("b-000001", date.fromisoformat(day).isoweekday(), "00:00", "24:00", "transit"))])
    assert (screens_at(program, f"{day}T12:00") == ["transit"]) is inside


def test_yearly_period_length_decides_against_a_longer_one_across_the_new_year():
    wrapped = period("p-000001", "年末", "12-28", "01-03", block("b-000001", 1, "00:00", "24:00", "clock"),
                     block("b-000011", 2, "00:00", "24:00", "clock"), block("b-000012", 3, "00:00", "24:00", "clock"),
                     block("b-000013", 4, "00:00", "24:00", "clock"), block("b-000014", 5, "00:00", "24:00", "clock"),
                     block("b-000015", 6, "00:00", "24:00", "clock"), block("b-000016", 7, "00:00", "24:00", "clock"))
    winter = period("p-000002", "冬", "12-01", "02-28", *[block(f"b-0000{20 + d}", d, "00:00", "24:00", "transit") for d in range(1, 8)])
    program = make(periods=[winter, wrapped])
    assert screens_at(program, "2027-01-02T12:00") == ["clock"]
    assert screens_at(program, "2027-01-05T12:00") == ["transit"]


def test_expired_item_leaves_an_empty_block_so_the_next_level_applies():
    only_item = {"id": "b-000002", "day": 1, "from": "00:00", "to": "24:00", "show": [{"screen": "media", "item": ITEM}]}
    program = make([block("b-000001", 1, "00:00", "24:00", "transit")], [{**period("p-000001", "冬", "2026-12-07", "2026-12-07"), "blocks": [only_item]}])
    assert programs.evaluate(program, at("2026-12-07T12:00"), item_exists=lambda item: True)["source"]["kind"] == "period"
    gone = programs.evaluate(program, at("2026-12-07T12:00"))
    assert gone["source"]["kind"] == "usual" and gone["show"] == [{"screen": "transit"}]
    background_item = {"version": 2, "usual": {"background": [{"screen": "media", "item": ITEM}], "blocks": []}, "periods": [],
                       "decorations": {"items": [], "override": None, "known": []}}
    assert programs.evaluate(background_item, at("2026-12-07T12:00"))["show"] == []


# ---- 装飾 ----

def decorations(*items, override=None):
    return {"items": [{"id": i, "from": f, "to": t, "enabled": e} for i, f, t, e in items], "override": override, "known": [i[0] for i in items]}


def season_at(program, text, available=None):
    return programs.evaluate(program, at(text), decorations=available)["decoration"]


def test_decoration_picks_the_shortest_then_the_earlier_item():
    program = make(decorations=decorations(("wide", "12-01", "12-31", True), ("narrow", "12-20", "12-25", True)))
    assert season_at(program, "2026-12-22T12:00") == "narrow"
    assert season_at(program, "2026-12-10T12:00") == "wide"
    assert season_at(program, "2026-11-30T12:00") is None
    tie = make(decorations=decorations(("a", "12-20", "12-25", True), ("b", "12-21", "12-26", True)))
    assert season_at(tie, "2026-12-22T12:00") == "a"
    assert season_at(make(decorations=decorations(("b", "12-21", "12-26", True), ("a", "12-20", "12-25", True))), "2026-12-22T12:00") == "b"


def test_decoration_disabled_override_wrapping_and_unavailable():
    off = make(decorations=decorations(("a", "12-20", "12-25", False)))
    assert season_at(off, "2026-12-22T12:00") is None
    wrapped = make(decorations=decorations(("ny", "12-28", "01-03", True)))
    assert season_at(wrapped, "2027-01-02T12:00") == "ny" and season_at(wrapped, "2027-01-04T12:00") is None
    forced = make(decorations=decorations(("a", "12-20", "12-25", True), override="a"))
    assert season_at(forced, "2026-07-01T12:00") == "a"
    assert season_at(make(decorations=decorations(("a", "12-20", "12-25", True), override="off")), "2026-12-22T12:00") is None
    assert season_at(forced, "2026-12-22T12:00", available=["b"]) is None  # transit の一覧に無い装飾は除く
    assert season_at(make(decorations=decorations(("a", "12-20", "12-25", True))), "2026-12-22T12:00", available=["b"]) is None
    assert season_at(make(decorations=decorations(("a", "12-20", "12-25", True))), "2026-12-22T12:00", available=["a"]) == "a"


def test_new_decoration_folders_are_added_at_the_end_with_their_own_period():
    program = make(decorations=decorations(("a", "12-20", "12-25", False)))
    catalog = [{"id": "a", "label": "A", "from": "01-01", "to": "01-02"}, {"id": "z", "label": "Z", "from": "06-01", "to": "06-07"}]
    assert programs.add_known(program, catalog) is True
    assert program["decorations"]["items"][-1] == {"id": "z", "from": "06-01", "to": "06-07", "enabled": True}
    assert program["decorations"]["known"] == ["a", "z"] and program["decorations"]["items"][0]["enabled"] is False
    assert programs.add_known(program, catalog) is False
    # 利用者が消した（known にあって items に無い）装飾は、一覧にあっても足し直さない
    program["decorations"]["items"].pop()
    assert programs.add_known(program, catalog) is False and len(program["decorations"]["items"]) == 1


# ---- 今のデータからの移行 ----

def old_mode_at(schedule, now):
    """移行前の controller/main.py の _apply_schedule の判定そのまま"""
    now_str = f"{now.hour:02d}:{now.minute:02d}"
    matched_mode = schedule.get("default_mode", "transit")
    for rule in sorted(schedule.get("rules", []), key=lambda r: r["time"]):
        if rule["time"] <= now_str:
            matched_mode = rule["mode"]
    return matched_mode


def old_active_season(data, today):
    """移行前の controller/main.py の active_season の判定そのまま"""
    if data["override"]:
        return None if data["override"] == "off" else data["override"]
    day = today.strftime("%m-%d")
    for period in data["periods"]:
        start, end = period["from"], period["to"]
        if (start <= day <= end) if start <= end else (day >= start or day <= end):
            return period["id"]
    return None


PRODUCTION_SCHEDULE = {"default_mode": "clock", "rules": [{"time": "12:35", "mode": "transit"}, {"time": "03:00", "mode": "clock"}]}
CATALOG_PERIODS = [{"id": item["id"], "label": item["label"], "from": item["from"], "to": item["to"]} for item in seasons.catalog()]
PRODUCTION_SEASONS = [
    {"override": "christmas", "periods": [{"id": i, "from": f, "to": t} for i, f, t in [
        ("shogatsu", "01-01", "01-10"), ("setsubun", "01-28", "02-03"), ("valentine", "02-07", "02-14"),
        ("doshisha", "11-23", "11-29"), ("christmas", "12-20", "12-25")]]},
    {"override": None, "periods": CATALOG_PERIODS},
    {"override": "off", "periods": CATALOG_PERIODS},
]


@pytest.mark.parametrize("schedule", [
    PRODUCTION_SCHEDULE,
    {"default_mode": "transit", "rules": [{"time": "07:30", "mode": "clock"}, {"time": "18:00", "mode": "transit"}, {"time": "23:55", "mode": "clock"}]},
    {"default_mode": "transit", "rules": []},
    {"default_mode": "clock", "rules": [{"time": "00:00", "mode": "transit"}]},
])
@pytest.mark.parametrize("season", PRODUCTION_SEASONS)
def test_migration_matches_the_old_decisions_every_minute_of_2026(schedule, season):
    program = programs.validate(programs.migrate(schedule, season), SCREENS)
    day = date(2026, 1, 1)
    while day <= date(2026, 12, 31):
        result = programs.day_segments(program, day)
        segments = iter(result["segments"])
        current = next(segments)
        for minute in range(24 * 60):
            clock = f"{minute // 60:02d}:{minute % 60:02d}"
            if clock >= current["to"] and current["to"] != "24:00":
                current = next(segments)
            now = datetime(day.year, day.month, day.day, minute // 60, minute % 60)
            assert [e["screen"] for e in current["show"]] == [old_mode_at(schedule, now)], now
        assert result["decoration"] == old_active_season(season, datetime(day.year, day.month, day.day)), day
        day += timedelta(days=1)


def test_migration_of_the_production_files_has_the_planned_shape():
    migrated = programs.migrate(PRODUCTION_SCHEDULE, PRODUCTION_SEASONS[0])
    assert migrated["usual"]["background"] == [{"screen": "clock"}] and migrated["periods"] == []
    assert sorted((b["day"], b["from"], b["to"], b["show"][0]["screen"]) for b in migrated["usual"]["blocks"]) == \
        [(d, "12:35", "24:00", "transit") for d in range(1, 8)]
    assert len({b["id"] for b in migrated["usual"]["blocks"]}) == 7
    assert [i["id"] for i in migrated["decorations"]["items"]] == ["shogatsu", "setsubun", "valentine", "doshisha", "christmas"]
    assert migrated["decorations"]["override"] == "christmas" and migrated["decorations"]["known"] == [i["id"] for i in migrated["decorations"]["items"]]
    assert all(i["enabled"] for i in migrated["decorations"]["items"])


def test_migration_floors_times_that_are_not_on_the_five_minute_grid():
    migrated = programs.migrate({"default_mode": "clock", "rules": [{"time": "12:37", "mode": "transit"}]}, {"override": None, "periods": []})
    assert {(b["from"], b["to"]) for b in migrated["usual"]["blocks"]} == {("12:35", "24:00")}
    programs.validate(migrated, SCREENS)


# ---- 1日の区間 ----

def test_day_segments_merge_equal_minutes():
    program = make([block("b-000001", 1, "12:35", "18:00", "transit"), block("b-000002", 1, "18:00", "24:00", "transit"),
                    block("b-000003", 1, "06:00", "07:00", "clock", "transit")])
    result = programs.day_segments(program, date(2026, 12, 7))
    assert [(s["from"], s["to"], [e["screen"] for e in s["show"]], s["source"]["kind"], s["source"]["block"]) for s in result["segments"]] == [
        ("00:00", "06:00", ["clock"], "background", None), ("06:00", "07:00", ["clock", "transit"], "usual", "b-000003"),
        ("07:00", "12:35", ["clock"], "background", None), ("12:35", "18:00", ["transit"], "usual", "b-000001"),
        ("18:00", "24:00", ["transit"], "usual", "b-000002")]
    other = programs.day_segments(program, date(2026, 12, 8))
    assert other["segments"] == [{"from": "00:00", "to": "24:00", "show": [{"screen": "clock"}], "source": {"kind": "background", "id": None, "block": None}}]


# ---- controller ----

@pytest.fixture
def client(tmp_path, monkeypatch, show_screen):
    show_screen("clock")
    monkeypatch.setattr(controller, "DATA_DIR", tmp_path)
    monkeypatch.setattr(controller, "PROGRAM_FILE", tmp_path / "program.json")
    monkeypatch.setattr(controller, "DRAFT_FILE", tmp_path / "program.draft.json")
    monkeypatch.setattr(controller, "SCHEDULE_FILE", tmp_path / "schedule.json")
    monkeypatch.setattr(controller, "SEASON_FILE", tmp_path / "season.json")
    monkeypatch.setattr(controller, "CONFIG_FILE", tmp_path / "config.yml")
    monkeypatch.setattr(controller, "ADMIN_TOKEN", "secret")
    monkeypatch.setattr(controller, "keihan_suspended", False)
    monkeypatch.setattr(controller, "season_catalog", seasons.catalog())
    # with を使わない（アプリの起動の流れは transit を待ち、番組表を読み直してしまう）。起動の流れは別のテストで確かめる
    test_client = TestClient(controller.app)
    yield test_client
    test_client.close()


AUTH = {"Authorization": "Bearer secret"}


def put_program(monkeypatch, program):
    monkeypatch.setattr(controller, "program", programs.validate(program, SCREENS))


def current_block(screen_a, screen_b=None, seconds=(10, 5)):
    now = datetime.now()
    day = now.isoweekday()
    show = [{"screen": screen_a}] if screen_b is None else [{"screen": screen_a, "seconds": seconds[0]}, {"screen": screen_b, "seconds": seconds[1]}]
    return {"id": "b-000001", "day": day, "from": "00:00", "to": "24:00", "show": show}


def test_status_carries_show_with_entries_and_the_program_source(client, monkeypatch):
    put_program(monkeypatch, make([current_block("transit", "clock")]))
    status = client.get("/api/mode").json()
    assert status["show"] == [{"screen": "transit", "seconds": 10, "entry": "/transit/"}, {"screen": "clock", "seconds": 5, "entry": "/clock/"}]
    assert status["program_source"] == {"kind": "usual", "id": None, "block": "b-000001"} and status["interrupt"] is None
    assert status["screens"]["transit"]["thumb"] == "thumb.jpg" and status["screen"] == "transit" and status["mode"] == "transit"


@pytest.mark.parametrize("features,expected", [
    ({"trains": False, "buses": False}, ["clock", "clock"]),
    ({"trains": True, "buses": False}, ["board-train", "clock"]),
    ({"trains": False, "buses": True}, ["board-bus", "clock"]),
    ({}, ["transit", "clock"]),
])
def test_transit_in_the_show_follows_the_feature_switches(client, monkeypatch, features, expected):
    controller.CONFIG_FILE.write_text(json.dumps({"features": features}), encoding="utf-8")
    put_program(monkeypatch, make([current_block("transit", "clock")]))
    show = client.get("/api/mode").json()["show"]
    if features == {"trains": False, "buses": False}:
        assert [e["screen"] for e in show] == ["clock"] and show[0]["seconds"] == 15  # 同じ画面が並んだら1つにして秒数を足す
    else:
        assert [e["screen"] for e in show] == expected


@pytest.mark.parametrize("state,suspended,interrupt", [
    ({}, True, "suspended"), ({"weather_warnings": 1}, False, "weather"), ({"keihan_affected": True}, False, "keihan"),
    ({"weather_warnings": 2, "keihan_affected": True}, False, "weather"), ({"weather_warnings": 1}, True, "suspended"), ({}, False, None),
])
def test_interrupt_pins_the_transit_screen(client, monkeypatch, state, suspended, interrupt):
    monkeypatch.setattr(controller, "keihan_suspended", suspended)
    monkeypatch.setattr(controller, "transit_state", {"weather_warnings": 0, "keihan_affected": False, **state})
    put_program(monkeypatch, make([current_block("clock", "transit")]))
    status = client.get("/api/mode").json()
    assert status["interrupt"] == interrupt
    assert [e["screen"] for e in status["show"]] == (["transit"] if interrupt else ["clock", "transit"])


def test_interrupt_leaves_the_show_alone_without_a_transit_screen(client, monkeypatch):
    monkeypatch.setattr(controller, "keihan_suspended", True)
    put_program(monkeypatch, make([current_block("clock")]))
    assert [e["screen"] for e in client.get("/api/mode").json()["show"]] == ["clock"]
    put_program(monkeypatch, make([current_block("clock", "clock")]))
    assert [e["screen"] for e in client.get("/api/mode").json()["show"]] == ["clock"]


def test_interrupt_picks_the_board_screen_when_only_buses_are_on(client, monkeypatch):
    controller.CONFIG_FILE.write_text(json.dumps({"features": {"trains": False}}), encoding="utf-8")
    monkeypatch.setattr(controller, "transit_state", {"weather_warnings": 3, "keihan_affected": False})
    put_program(monkeypatch, make([current_block("clock", "transit")]))
    assert [e["screen"] for e in client.get("/api/mode").json()["show"]] == ["board-bus"]


def test_manual_override_replaces_the_program_but_not_the_interrupt(client, monkeypatch):
    put_program(monkeypatch, make([current_block("clock")]))
    assert client.post("/api/override", json={"show": [{"screen": "transit"}], "minutes": 60}).status_code == 401
    for bad in ({"show": [{"screen": "board-bus"}], "minutes": 60}, {"show": [{"screen": "transit"}], "minutes": 0},
                {"show": [{"screen": "transit"}, {"screen": "clock"}], "minutes": 60}, {"minutes": 60}):
        assert client.post("/api/override", json=bad, headers=AUTH).status_code == 400
    status = client.post("/api/override", json={"show": [{"screen": "transit"}], "minutes": 60}, headers=AUTH).json()
    assert status["source"] == "manual" and [e["screen"] for e in status["show"]] == ["transit"] and status["override_until"]
    assert status["program_source"]["kind"] == "usual"
    both = client.post("/api/override", json={"show": [{"screen": "clock", "seconds": 10}, {"screen": "transit", "seconds": 5}], "minutes": 30},
                       headers=AUTH).json()
    assert [e["screen"] for e in both["show"]] == ["clock", "transit"]
    monkeypatch.setattr(controller, "keihan_suspended", True)
    assert [e["screen"] for e in client.get("/api/mode").json()["show"]] == ["transit"]
    monkeypatch.setattr(controller, "keihan_suspended", False)
    cleared = client.delete("/api/override", headers=AUTH).json()
    assert cleared["source"] == "schedule" and [e["screen"] for e in cleared["show"]] == ["clock"]


def test_manual_override_expires_and_the_old_mode_entrance_still_works(client, monkeypatch):
    put_program(monkeypatch, make([current_block("clock")]))
    assert client.post("/api/mode", json={"mode": "transit", "override_minutes": 30}, headers=AUTH).json()["screen"] == "transit"
    controller.manual_override["until"] = datetime.now() - timedelta(seconds=1)
    status = client.get("/api/mode").json()
    assert status["source"] == "schedule" and status["screen"] == "clock"
    client.post("/api/mode", json={"mode": "transit"}, headers=AUTH)
    assert client.delete("/api/mode/override", headers=AUTH).json()["screen"] == "clock"
    assert client.post("/api/mode", json={"mode": "nope"}, headers=AUTH).status_code == 400


def test_season_comes_from_the_program(client, monkeypatch):
    put_program(monkeypatch, make(decorations={"items": [{"id": "christmas", "from": "01-01", "to": "12-31", "enabled": True}],
                                               "override": None, "known": ["christmas"]}))
    assert client.get("/api/mode").json()["season"] == "christmas"


def test_draft_publish_and_discard(client, monkeypatch):
    put_program(monkeypatch, make([current_block("clock")]))
    published = copy.deepcopy(controller.program)
    state = client.get("/api/program").json()
    assert state["published"] == published and state["draft"] == published and state["dirty"] is False
    assert set(state["screens"]) == set(SCREENS) and {d["id"] for d in state["decorations"]} == set(seasons.season_ids())
    draft = copy.deepcopy(published)
    draft["usual"]["blocks"][0]["show"] = [{"screen": "transit"}]
    assert client.put("/api/program/draft", json=draft).status_code == 401
    saved = client.put("/api/program/draft", json=draft, headers=AUTH)
    assert saved.status_code == 200 and saved.json()["dirty"] is True
    assert json.loads(controller.DRAFT_FILE.read_text(encoding="utf-8")) == draft
    assert client.get("/api/mode").json()["screen"] == "clock"  # 端末は公開済みだけを見る
    broken = copy.deepcopy(draft)
    broken["usual"]["blocks"][0].update({"from": "12:00", "to": "12:00"})
    rejected = client.put("/api/program/draft", json=broken, headers=AUTH)
    assert rejected.status_code == 400 and "終わりは始まりより後" in rejected.json()["detail"]
    assert client.put("/api/program/draft", content="{", headers=AUTH).status_code == 400
    assert client.post("/api/program/publish").status_code == 401
    queue = asyncio.Queue()
    controller.subscribers.append(queue)
    try:
        assert client.post("/api/program/publish", headers=AUTH).json()["dirty"] is False
        assert json.loads(queue.get_nowait())["screen"] == "transit"
    finally:
        controller.subscribers.remove(queue)
    assert json.loads(controller.PROGRAM_FILE.read_text(encoding="utf-8")) == draft and client.get("/api/mode").json()["screen"] == "transit"
    again = copy.deepcopy(draft)
    again["usual"]["blocks"][0]["show"] = [{"screen": "clock"}]
    client.put("/api/program/draft", json=again, headers=AUTH)
    assert client.get("/api/program").json()["dirty"] is True
    assert client.delete("/api/program/draft").status_code == 401
    assert client.delete("/api/program/draft", headers=AUTH).json()["draft"] == draft
    assert client.get("/api/program").json()["dirty"] is False


def test_saving_needs_the_screen_list(client, monkeypatch):
    monkeypatch.setattr(controller, "screen_catalog", [])
    assert client.put("/api/program/draft", json=make(), headers=AUTH).status_code == 503


def test_at_and_day_describe_the_screens(client, monkeypatch):
    put_program(monkeypatch, make([current_block("transit", "clock")]))
    now = datetime.now()
    result = client.get("/api/program/at", params={"at": now.strftime("%Y-%m-%dT%H:%M")}).json()
    assert result["show"][0] == {"screen": "transit", "seconds": 10, "label": "交通情報", "thumb": "/transit/screens/transit/thumb.jpg", "transit": True}
    assert result["show"][1]["transit"] is False and result["source"]["kind"] == "usual"
    day = client.get("/api/program/day", params={"date": now.strftime("%Y-%m-%d")}).json()
    assert [(s["from"], s["to"]) for s in day["segments"]] == [("00:00", "24:00")] and day["segments"][0]["show"][0]["label"] == "交通情報"
    draft = make([current_block("clock")])
    controller.DRAFT_FILE.write_text(json.dumps(draft), encoding="utf-8")
    assert client.get("/api/program/day", params={"date": now.strftime("%Y-%m-%d"), "source": "draft"}).json()["segments"][0]["show"][0]["screen"] == "clock"
    for params in ({"at": "x"}, {"at": "2026-12-01T10:00", "source": "nope"}):
        assert client.get("/api/program/at", params=params).status_code == 400
    assert client.get("/api/program/day", params={"date": "2026-13-01"}).status_code == 400


def test_a_transit_status_with_new_decorations_updates_both_files(client, monkeypatch):
    monkeypatch.setattr(controller, "season_catalog", [])
    migrated = programs.migrate({"default_mode": "clock", "rules": []}, {"override": None, "periods": [{"id": "christmas", "from": "12-20", "to": "12-25"}]})
    controller._write_json(controller.PROGRAM_FILE, migrated)
    controller._write_json(controller.DRAFT_FILE, migrated)
    monkeypatch.setattr(controller, "program", migrated)
    body = {"trains": {"suspended": False}, "seasons": [{"id": "christmas", "label": "C", "from": "12-20", "to": "12-25"},
                                                        {"id": "newone", "label": "N", "from": "06-01", "to": "06-07"}], "screens": screens.catalog()}
    client_type = httpx.AsyncClient
    monkeypatch.setattr(controller.httpx, "AsyncClient", lambda **kwargs: client_type(transport=httpx.MockTransport(lambda request: httpx.Response(200, json=body)), **kwargs))
    asyncio.run(controller._refresh_suspension())
    for path in (controller.PROGRAM_FILE, controller.DRAFT_FILE):
        saved = json.loads(path.read_text(encoding="utf-8"))["decorations"]
        assert saved["known"] == ["christmas", "newone"] and saved["items"][-1] == {"id": "newone", "from": "06-01", "to": "06-07", "enabled": True}


@pytest.mark.parametrize("body,expected", [
    ({"trains": {"suspended": False}, "weather": {"warnings": 2}}, ("weather", True)),
    ({"trains": {"suspended": False}, "delays": {"keihan_affected": True}}, ("keihan", True)),
    ({"trains": {"suspended": False}, "weather": {"warnings": 0}, "delays": {"keihan_affected": False}}, (None, False)),
    ({"trains": {"suspended": True}, "weather": {"warnings": 2}}, ("suspended", True)),
])
def test_interrupt_material_is_read_from_the_transit_status(body, expected, monkeypatch):
    monkeypatch.setattr(controller, "keihan_suspended", False)
    monkeypatch.setattr(controller, "transit_state", {"weather_warnings": 0, "keihan_affected": False})
    client_type = httpx.AsyncClient
    monkeypatch.setattr(controller.httpx, "AsyncClient", lambda **kwargs: client_type(transport=httpx.MockTransport(lambda request: httpx.Response(200, json=body)), **kwargs))
    assert asyncio.run(controller._refresh_suspension()) is expected[1]
    assert controller._interrupt() == expected[0]


# ---- 起動 ----

def test_first_delivery_waits_for_the_transit_lists_and_never_sends_an_empty_one(tmp_path, monkeypatch, show_screen):
    show_screen("clock")
    monkeypatch.setattr(controller, "screen_catalog", [])
    monkeypatch.setattr(controller, "season_catalog", [])
    monkeypatch.setattr(controller, "program", programs.migrate({"default_mode": "transit", "rules": []}, {"override": None, "periods": []}))
    for name in ("PROGRAM_FILE", "DRAFT_FILE", "SCHEDULE_FILE", "SEASON_FILE"):
        monkeypatch.setattr(controller, name, tmp_path / {"PROGRAM_FILE": "program.json", "DRAFT_FILE": "program.draft.json",
                                                         "SCHEDULE_FILE": "schedule.json", "SEASON_FILE": "season.json"}[name])
    monkeypatch.setattr(controller, "DATA_DIR", tmp_path)
    monkeypatch.setattr(controller, "CONFIG_FILE", tmp_path / "config.yml")
    (tmp_path / "schedule.json").write_text(json.dumps({"default_mode": "clock", "rules": [{"time": "00:00", "mode": "transit"}]}), encoding="utf-8")
    calls = []

    def upstream(request):
        calls.append(request)
        if len(calls) < 3:
            return httpx.Response(502)
        return httpx.Response(200, json={"trains": {"suspended": False}, "seasons": seasons.catalog(), "screens": screens.catalog()})

    client_type = httpx.AsyncClient
    monkeypatch.setattr(controller.httpx, "AsyncClient", lambda **kwargs: client_type(transport=httpx.MockTransport(upstream), **kwargs))
    monkeypatch.setattr(controller, "versions", controller.VersionBook(tmp_path / "version.json"))

    async def scenario():
        controller.first_delivery.clear()
        queue = asyncio.Queue()
        controller.subscribers.append(queue)
        await controller.broadcast_status()
        assert queue.empty(), "最初の配信の前は何も配らない"
        task = asyncio.create_task(controller._startup_sequence())
        await asyncio.sleep(0.2)
        assert not controller.first_delivery.is_set() and queue.empty()
        await asyncio.wait_for(task, 5)
        controller.subscribers.remove(queue)
        return json.loads(queue.get_nowait())

    first = asyncio.run(scenario())
    assert len(calls) == 3 and first["screens"] and first["show"] == [{"screen": "transit", "entry": "/transit/"}]
    assert (tmp_path / "program.json").exists() and (tmp_path / "program.draft.json").exists()
    assert json.loads((tmp_path / "program.json").read_text(encoding="utf-8")) == json.loads((tmp_path / "program.draft.json").read_text(encoding="utf-8"))


def test_startup_gives_up_after_the_wait_and_still_starts_delivering(tmp_path, monkeypatch, show_screen):
    show_screen("clock")
    monkeypatch.setattr(controller, "screen_catalog", [])
    monkeypatch.setattr(controller, "season_catalog", [])
    monkeypatch.setattr(controller, "STARTUP_WAIT_SECONDS", 1.5)
    for name, file in (("PROGRAM_FILE", "program.json"), ("DRAFT_FILE", "program.draft.json"), ("SCHEDULE_FILE", "schedule.json"), ("SEASON_FILE", "season.json")):
        monkeypatch.setattr(controller, name, tmp_path / file)
    monkeypatch.setattr(controller, "DATA_DIR", tmp_path)
    client_type = httpx.AsyncClient
    monkeypatch.setattr(controller.httpx, "AsyncClient", lambda **kwargs: client_type(transport=httpx.MockTransport(lambda request: httpx.Response(502)), **kwargs))
    controller.first_delivery.clear()
    asyncio.run(controller._startup_sequence())
    assert controller.first_delivery.is_set() and (tmp_path / "program.json").exists()


def test_a_broken_program_file_is_not_overwritten(tmp_path, monkeypatch, show_screen):
    show_screen("clock")
    monkeypatch.setattr(controller, "PROGRAM_FILE", tmp_path / "program.json")
    monkeypatch.setattr(controller, "DRAFT_FILE", tmp_path / "program.draft.json")
    monkeypatch.setattr(controller, "SCHEDULE_FILE", tmp_path / "schedule.json")
    monkeypatch.setattr(controller, "SEASON_FILE", tmp_path / "season.json")
    monkeypatch.setattr(controller, "DATA_DIR", tmp_path)
    (tmp_path / "program.json").write_text("{broken", encoding="utf-8")
    controller._load_program()
    assert (tmp_path / "program.json").read_text(encoding="utf-8") == "{broken" and not (tmp_path / "program.draft.json").exists()
    assert controller.program["usual"]["background"]

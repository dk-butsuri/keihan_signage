import json
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

import main
import screens
from controller import main as controller


def _write(tmp_path, monkeypatch, name, manifest):
    folder = tmp_path / name
    folder.mkdir()
    (folder / "manifest.json").write_text(manifest if isinstance(manifest, str) else json.dumps(manifest), encoding="utf-8")
    monkeypatch.setattr(screens, "SCREENS_DIR", tmp_path)


GOOD = {"label": "A", "entry": "/a/", "item": False, "selectable": True, "enter": "hold", "leave": False,
        "special": {"x": "atlas"}, "outros": [], "features": "reload", "transit": True}


def test_catalog_has_the_four_screens_of_stage_one():
    items = {item["id"]: item for item in screens.catalog()}
    assert list(items) == ["board-bus", "board-train", "clock", "transit"]
    assert items["transit"]["special"] == {"clock": "atlas", "board-bus": "atlas", "board-train": "atlas"}
    assert items["clock"]["outros"] == ["atlas"] and items["clock"]["features"] == "refresh"
    assert [items[i]["entry"] for i in items] == ["/transit/board/bus/", "/transit/board/train/", "/clock/", "/transit/"]
    assert [items[i]["selectable"] for i in items] == [False, False, True, True]
    assert items["board-bus"]["label"] == "バス「測量」" and items["board-train"]["transit"] is True
    assert all(not item["item"] and item["enter"] == "hold" and not item["leave"] for item in items.values())


def test_catalog_returns_id_ordered_valid_manifests(tmp_path, monkeypatch):
    for name in ("b-two", "a-one"):
        _write(tmp_path, monkeypatch, name, GOOD)
    assert [item["id"] for item in screens.catalog()] == ["a-one", "b-two"]
    assert screens.catalog()[0] == {"id": "a-one", **GOOD}


@pytest.mark.parametrize("key, value", [
    ("label", ""), ("label", 1), ("entry", "a/"), ("entry", "/a"), ("entry", None),
    ("item", "no"), ("selectable", 1), ("leave", None), ("transit", "yes"),
    ("enter", "wait"), ("features", "ignore!"), ("special", ["x"]), ("special", {"x": 1}),
    ("outros", "atlas"), ("outros", [1]),
])
def test_catalog_skips_manifests_with_bad_types(tmp_path, monkeypatch, key, value):
    _write(tmp_path, monkeypatch, "good", GOOD)
    (tmp_path / "bad").mkdir()
    (tmp_path / "bad" / "manifest.json").write_text(json.dumps({**GOOD, key: value}), encoding="utf-8")
    assert [item["id"] for item in screens.catalog()] == ["good"]


def test_catalog_skips_missing_keys_broken_json_missing_manifest_and_bad_ids(tmp_path, monkeypatch):
    _write(tmp_path, monkeypatch, "good", GOOD)
    _write(tmp_path, monkeypatch, "broken", "{not json")
    _write(tmp_path, monkeypatch, "Upper", GOOD)
    _write(tmp_path, monkeypatch, "partial", {k: v for k, v in GOOD.items() if k != "outros"})
    _write(tmp_path, monkeypatch, "not-object", "[]")
    (tmp_path / "empty").mkdir()
    assert [item["id"] for item in screens.catalog()] == ["good"]


def test_status_carries_the_catalog(monkeypatch):
    monkeypatch.setattr(main, "_cfg", {"trains": {}, "features": {}, "buses": {}, "weather": {}}, raising=False)
    client = TestClient(main.app)
    status = client.get("/api/status").json()
    assert [item["id"] for item in status["screens"]] == ["board-bus", "board-train", "clock", "transit"]
    client.close()


def test_every_screen_has_a_thumbnail_that_is_served():
    client = TestClient(main.app)
    for item in screens.catalog():
        assert item["thumb"] == "thumb.jpg"
        response = client.get(f"/screens/{item['id']}/thumb.jpg")
        assert response.status_code == 200 and response.headers["content-type"] == "image/jpeg" and response.content[:2] == b"\xff\xd8"
    client.close()


def test_thumb_must_name_a_jpg_in_the_folder(tmp_path, monkeypatch):
    _write(tmp_path, monkeypatch, "good", {**GOOD, "thumb": "thumb.jpg"})
    (tmp_path / "good" / "thumb.jpg").write_bytes(b"x")
    for name, thumb in (("missing", "nothere.jpg"), ("dir", "../good/thumb.jpg"), ("png", "thumb.png"), ("number", 1)):
        _write(tmp_path, monkeypatch, name, {**GOOD, "thumb": thumb})
    assert [item["id"] for item in screens.catalog()] == ["good"] and screens.catalog()[0]["thumb"] == "thumb.jpg"


def test_status_says_whether_a_keihan_line_is_affected(monkeypatch):
    monkeypatch.setattr(main, "_cfg", {"trains": {}, "features": {}, "buses": {}, "weather": {}}, raising=False)
    client = TestClient(main.app)
    monkeypatch.setattr(main, "latest_delay_data", [main.DelayInfo(line="JR京都線", status="遅延", detail="")])
    assert client.get("/api/status").json()["delays"]["keihan_affected"] is False
    monkeypatch.setattr(main, "latest_delay_data", [main.DelayInfo(line="JR京都線", status="遅延", detail=""), main.DelayInfo(line="京阪本線", status="遅延", detail="")])
    assert client.get("/api/status").json()["delays"]["keihan_affected"] is True
    client.close()


def test_screen_files_are_served_only_for_existing_names(tmp_path, monkeypatch):
    _write(tmp_path, monkeypatch, "demo", GOOD)
    (tmp_path / "demo" / "index.html").write_text("<p>hi</p>", encoding="utf-8")
    (tmp_path / "demo" / "notes.txt").write_text("x", encoding="utf-8")
    client = TestClient(main.app)
    assert client.get("/screens/demo/index.html").text == "<p>hi</p>"
    assert client.get("/screens/demo/index.html").headers["content-type"].startswith("text/html")
    for path in ("/screens/demo/notes.txt", "/screens/demo/missing.js", "/screens/none/index.html", "/screens/demo/manifest.json"):
        assert client.get(path).status_code == 404, path
    client.close()


@pytest.fixture
def wired(monkeypatch):
    monkeypatch.setattr(controller, "screen_catalog", screens.catalog())
    monkeypatch.setattr(controller, "keihan_suspended", False)
    monkeypatch.setattr(controller, "_features", lambda: {"trains": True, "buses": True, "delays": True, "weather": True})
    return controller


@pytest.mark.parametrize("mode, trains, buses, suspended, expected", [
    ("clock", True, True, False, "clock"),
    ("transit", True, True, False, "transit"),
    ("transit", True, False, False, "board-train"),
    ("transit", False, True, False, "board-bus"),
    ("transit", True, False, True, "transit"),
    ("transit", False, True, True, "transit"),
    ("transit", False, False, False, "clock"),
    ("clock", False, True, False, "clock"),
])
def test_controller_screen_follows_mode_and_features(wired, monkeypatch, show_screen, mode, trains, buses, suspended, expected):
    show_screen(mode)
    monkeypatch.setattr(controller, "keihan_suspended", suspended)
    monkeypatch.setattr(controller, "_features", lambda: {"trains": trains, "buses": buses, "delays": True, "weather": True})
    status = controller._mode_status()
    assert status["screen"] == expected
    assert expected in status["screens"] and "id" not in status["screens"][expected]
    assert status["screens"][expected]["entry"] == {"clock": "/clock/", "transit": "/transit/", "board-bus": "/transit/board/bus/", "board-train": "/transit/board/train/"}[expected]


def test_controller_screens_are_empty_until_transit_answers(monkeypatch):
    monkeypatch.setattr(controller, "screen_catalog", [])
    assert controller._mode_status()["screens"] == {}


def test_controller_reads_the_catalog_with_the_suspension_check(monkeypatch):
    import asyncio
    import httpx

    def upstream(request):
        return httpx.Response(200, json={"trains": {"suspended": False}, "seasons": [], "screens": screens.catalog(), "code_hash": "x"})

    client_type = httpx.AsyncClient
    monkeypatch.setattr(controller.httpx, "AsyncClient", lambda **kwargs: client_type(transport=httpx.MockTransport(upstream), **kwargs))
    sent = []

    async def broadcast():
        sent.append(1)

    monkeypatch.setattr(controller, "broadcast_status", broadcast)
    monkeypatch.setattr(controller, "screen_catalog", [])
    asyncio.run(controller._refresh_suspension())
    assert [item["id"] for item in controller.screen_catalog] == ["board-bus", "board-train", "clock", "transit"]
    assert sent, "一覧が変わったら端末に知らせる"

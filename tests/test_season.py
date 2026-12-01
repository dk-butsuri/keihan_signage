from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from controller import main as controller
import seasons


def test_season_files_are_served_only_from_existing_folders():
    from fastapi import FastAPI
    app = FastAPI()
    app.include_router(seasons.router)
    client = TestClient(app)
    assert "christmas" in seasons.season_ids()
    for prefix in ("/assets", "/demo/assets"):
        assert client.get(f"{prefix}/seasonal.js").status_code == 200
        assert client.get(f"{prefix}/seasons/christmas/theme.js").headers["content-type"].startswith("text/javascript")
        assert client.get(f"{prefix}/seasons/christmas/theme.css").headers["content-type"].startswith("text/css")
        assert client.get(f"{prefix}/seasons/christmas/seasonal.js").status_code == 404
        assert client.get(f"{prefix}/seasons/nope/theme.js").status_code == 404
    client.close()


def test_every_season_folder_has_a_valid_meta():
    # meta.json が無い・壊れている装飾は一覧に載らず、期間どおりに出なくなる
    assert [item["id"] for item in seasons.catalog()] != []
    assert sorted(item["id"] for item in seasons.catalog()) == seasons.season_ids()
    assert controller._valid_catalog(seasons.catalog()) == seasons.catalog()


def test_saved_periods_override_the_catalog(tmp_path, monkeypatch):
    monkeypatch.setattr(controller, "SEASON_FILE", tmp_path / "season.json")
    monkeypatch.setattr(controller, "season_catalog", [
        {"id": "christmas", "label": "クリスマス", "from": "12-01", "to": "12-25"},
        {"id": "valentine", "label": "バレンタイン", "from": "02-07", "to": "02-14"}])
    # 保存が無ければ meta.json の期間
    assert {p["id"]: (p["from"], p["to"]) for p in controller.load_seasons()["periods"]}["valentine"] == ("02-07", "02-14")
    # 管理画面で変えた期間が勝ち、一覧に無い装飾（フォルダを消したもの）は出さない
    (tmp_path / "season.json").write_text('{"override": null, "periods": [{"id": "valentine", "from": "02-13", "to": "02-14"},'
                                          ' {"id": "gone", "from": "01-01", "to": "12-31"}]}', encoding="utf-8")
    data = controller.load_seasons()
    assert [p["id"] for p in data["periods"]] == ["christmas", "valentine"]
    assert [(p["from"], p["to"]) for p in data["periods"]] == [("12-01", "12-25"), ("02-13", "02-14")]
    # transit から一覧が取れないあいだは、保存した期間だけで決める
    monkeypatch.setattr(controller, "season_catalog", [])
    assert [p["id"] for p in controller.load_seasons()["periods"]] == ["valentine", "gone"]


def test_catalog_from_transit_is_validated():
    for bad in (None, "x", [{"id": "../x", "label": "a", "from": "01-01", "to": "01-02"}],
                [{"id": "a", "label": "a", "from": "1-1", "to": "01-02"}], [{"id": "a", "from": "01-01", "to": "01-02"}]):
        with pytest.raises(ValueError):
            controller._valid_catalog(bad)

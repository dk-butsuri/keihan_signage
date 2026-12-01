from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from keihan_tracker import ActiveTrainData

import main


def _wire(train, station):
    """Mock の列車に、estimate_arrival が読む属性を持たせる。値はテストが置いた upcoming_trains と tracker から決める。"""
    stop = next(s for t, s in station.upcoming_trains if t is train)
    train.has_dia = True
    train.get_stop.return_value = stop
    if not isinstance(train, ActiveTrainData):
        return
    train.master = SimpleNamespace(active_trains=main.tracker.active_trains)
    stops = train.stop_stations if isinstance(train.stop_stations, list) else []
    if not any(s.station is station for s in stops):
        train.stop_stations = [*stops, SimpleNamespace(station=station, time=stop.time, is_stop=True)]
    if train.current_or_next_stop is None:
        train.current_or_next_stop = station


@pytest.fixture(autouse=True)
def eta_on_mock_trains(monkeypatch):
    real = main.estimate_arrival

    def wired(train, station, **kwargs):
        if isinstance(train, Mock):
            _wire(train, station)
        return real(train, station, **kwargs)

    monkeypatch.setattr(main, "estimate_arrival", wired)


def program_showing(screen):
    """いつでも screen を出す番組表（controller のテスト用）"""
    return {"version": 2, "usual": {"background": [{"screen": screen}], "blocks": []}, "periods": [],
            "decorations": {"items": [], "override": None, "known": []}}


@pytest.fixture
def show_screen(monkeypatch):
    """controller に画面の一覧と「いつでもこの画面」の番組表を持たせる。使い方: show_screen('transit')"""
    import screens
    from controller import main as controller

    def apply(screen):
        monkeypatch.setattr(controller, "screen_catalog", screens.catalog())
        monkeypatch.setattr(controller, "program", program_showing(screen))
        monkeypatch.setattr(controller, "manual_override", None)
        monkeypatch.setattr(controller, "transit_state", {"weather_warnings": 0, "keihan_affected": False})

    return apply

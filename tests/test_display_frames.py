from fastapi.testclient import TestClient

from controller import main as controller


def _post(client, frames, **extra):
    body = {'id': 'tab', 'page': '/transit/', **extra}
    if frames is not ...:
        body['frames'] = frames
    assert client.post('/api/displays/info', json=body).status_code == 204
    return controller.display_info['tab']


def test_frames_are_kept_only_when_in_range(monkeypatch):
    monkeypatch.setattr(controller, 'display_info', {})
    with TestClient(controller.app) as client:
        assert _post(client, {'avg': 59.5, 'min': 41, 'seconds': 60})['frames'] == {'avg': 59.5, 'min': 41, 'seconds': 60}
        assert _post(client, {'avg': 0, 'min': 0, 'seconds': 1})['frames'] == {'avg': 0, 'min': 0, 'seconds': 1}
        assert _post(client, {'avg': 240, 'min': 240, 'seconds': 60})['frames'] is not None
        for bad in [None, ..., 'x', [], {'avg': 241, 'min': 1, 'seconds': 5}, {'avg': -1, 'min': 1, 'seconds': 5},
                    {'avg': 30, 'min': 241, 'seconds': 5}, {'avg': 30, 'min': 1.5, 'seconds': 5},
                    {'avg': 30, 'min': 1, 'seconds': 0}, {'avg': 30, 'min': 1, 'seconds': 61},
                    {'avg': '30', 'min': 1, 'seconds': 5}, {'avg': True, 'min': 1, 'seconds': 5},
                    {'avg': 30, 'min': 1}]:
            assert _post(client, bad)['frames'] is None, bad


def test_frames_history_is_capped_at_60_and_survives_missing_frames(monkeypatch):
    monkeypatch.setattr(controller, 'display_info', {})
    monkeypatch.setattr(controller, 'ADMIN_TOKEN', 'secret')
    with TestClient(controller.app) as client:
        for n in range(70):
            _post(client, {'avg': n, 'min': n, 'seconds': 60}, season='christmas')
        info = _post(client, None, season='christmas')
        history = info['frames_history']
        assert len(history) == 60 and history[0]['avg'] == 10 and history[-1]['avg'] == 69
        assert set(history[-1]) == {'at', 'avg', 'min', 'page', 'season'}
        assert history[-1]['page'] == '/transit/' and history[-1]['season'] == 'christmas'
        assert info['frames'] is None and len(info['frames_history']) == 60
        controller.display_clients[1] = {'since': __import__('datetime').datetime(2026, 1, 1), 'id': 'tab'}
        try:
            clients = client.get('/api/displays', headers={'Authorization': 'Bearer secret'}).json()['clients']
        finally:
            controller.display_clients.pop(1, None)
        assert len(clients[0]['frames_history']) == 60 and clients[0]['season'] == 'christmas'


def test_season_is_saved_and_trimmed(monkeypatch):
    monkeypatch.setattr(controller, 'display_info', {})
    with TestClient(controller.app) as client:
        assert _post(client, ..., season='shogatsu')['season'] == 'shogatsu'
        assert _post(client, ..., season='x' * 100)['season'] == 'x' * 40
        assert _post(client, ...)['season'] == ''

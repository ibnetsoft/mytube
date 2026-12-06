from fastapi.testclient import TestClient
from worker import codex_local_console as console


def test_only_top_level_chat_navigation_may_cross_site():
    client = TestClient(console.app, base_url=console.ORIGIN)
    headers = {'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document'}
    response = client.get('/chat', headers=headers)
    assert response.status_code == 200
    assert 'AI채팅' in response.text
    assert '__LOCAL_TOKEN__' not in response.text
    assert response.headers['X-Frame-Options'] == 'DENY'
    assert "frame-ancestors 'none'" in response.headers['Content-Security-Policy']
    assert client.get('/', headers=headers).status_code == 403
    assert client.get('/api/chat', headers=headers).status_code == 403
    assert client.post('/api/chat', headers=headers, json={'message': 'blocked'}).status_code == 403
    assert client.get('/chat', headers={**headers, 'Sec-Fetch-Dest': 'iframe'}).status_code == 403
    assert client.get('/chat', headers={**headers, 'Sec-Fetch-Mode': 'cors'}).status_code == 403
    assert client.get('/chat', headers={'Host': 'evil.test:3003'}).status_code == 403
    assert client.get('/api/chat').status_code == 401


def test_popup_reuses_the_authenticated_local_chat(monkeypatch):
    calls = []
    class Chat:
        def snapshot(self):
            return {'messages': [{'role': 'user', 'text': 'existing'}], 'state': 'idle', 'error': ''}
        def send(self, message):
            calls.append(message)
            return {'messages': [{'role': 'user', 'text': message}], 'state': 'queued', 'error': ''}
    monkeypatch.setattr(console, 'chat', Chat())
    client = TestClient(console.app, base_url=console.ORIGIN, headers={'X-Codex-Local': console.TOKEN})
    assert client.get('/api/chat').json()['messages'][0]['text'] == 'existing'
    assert client.post('/api/chat', json={'message': 'hello'}).json()['state'] == 'queued'
    assert calls == ['hello']
    for asset in ('chat-popup.js', 'chat-popup.css'):
        assert client.get('/assets/' + asset).status_code == 200

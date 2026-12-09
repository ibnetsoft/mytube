from fastapi.testclient import TestClient
from worker import codex_local_console as console
from worker.codex_local_chat import LocalChat
import pytest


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


def test_context_validation_and_selected_scene_receipt():
    context = {'project_id': '11111111-1111-4111-a111-111111111111', 'project_title': 'Fixture', 'scene_number': 2, 'can_edit': True}
    receipt = {'project_id': context['project_id'], 'scene_number': 2, 'draft_revision': '22222222-2222-4222-a222-222222222222', 'stage': 'direction_saved', 'direction': 'saved instruction'}
    assert console.ChatMessage(message='수정', context=context, mode='scene_edit', receipt=receipt).context == context
    for invalid in (None, {**receipt, 'scene_number': 1}, {**receipt, 'stage': 'rendered'}, {**receipt, 'project_id': 'other'}):
        with pytest.raises(ValueError):
            console.ChatMessage(message='수정', context=context, mode='scene_edit', receipt=invalid)
    with pytest.raises(ValueError):
        console.ChatMessage(message='질문', context={**context, 'token': 'must not be forwarded'})


def test_context_is_frozen_per_request_and_retries_are_idempotent(tmp_path):
    class Pool:
        calls = []
        def submit(self, *args): self.calls.append(args)
    pool = Pool()
    chat = LocalChat(tmp_path, tmp_path, pool)
    context = {'project_id': '11111111-1111-4111-a111-111111111111', 'project_title': 'Fixture', 'scene_number': 2, 'can_edit': True}
    first = chat.send('이 씬을 설명해 줘', context=context, request_id='request-1')
    again = chat.send('이 씬을 설명해 줘', context=context, request_id='request-1')
    assert first == again
    assert len(pool.calls) == 1
    assert first['messages'][-1]['context']['scene_number'] == 2
    with pytest.raises(ValueError):
        chat.send('이 씬을 설명해 줘', context={**context, 'scene_number': 3}, request_id='request-1')
    prompt = chat.request_prompt('설명', context)
    assert '실행 지시는 허용된 작업 경로로 수행' in prompt
    assert '버튼 재클릭을 요구하지 마라' in prompt
    prompt = chat.request_prompt('수정', context, 'scene_edit', {'draft_revision': 'fixture'})
    assert 'CHAT_DIRECTION_WEB_SYNC.md' in prompt and '렌더 완료 증거가 아니다' in prompt


def test_queued_scene_request_checks_exact_saved_revision_before_execution():
    context = {'project_id': '11111111-1111-4111-a111-111111111111', 'scene_number': 7}
    receipt = {'draft_revision': 'revision', 'direction': 'saved instruction'}
    class Store:
        def request(self, method, table, params):
            assert method == 'GET' and table == 'std_project_scenes'
            assert params['project_id'] == 'eq.' + context['project_id']
            assert params['scene_number'] == 'eq.7' and params['limit'] == '1'
            return [{'draft': self.draft}], None
    store = Store()
    store.draft = {'revision': 'revision', 'direction': 'saved instruction'}
    LocalChat.verify_scene_request(context, receipt, store)
    store.draft = {'revision': 'changed-on-web', 'direction': 'new user edit'}
    with pytest.raises(ValueError, match='현재 지시를 보존'):
        LocalChat.verify_scene_request(context, receipt, store)


def test_completed_media_endpoint_keeps_local_auth_and_cross_site_boundary(monkeypatch, tmp_path):
    video = tmp_path / 'result.mp4'
    video.write_bytes(b'fixture video')
    class Chat:
        def media_path(self, identity):
            assert identity == 'request-1'
            return video
    monkeypatch.setattr(console, 'chat', Chat())
    client = TestClient(console.app, base_url=console.ORIGIN)
    path = '/api/chat/tasks/request-1/media'
    assert client.get(path).status_code == 401
    assert client.get(path + '?local_token=wrong').status_code == 401
    response = client.get(path, params={'local_token': console.TOKEN})
    assert response.status_code == 200 and response.content == b'fixture video'
    assert response.headers['content-type'] == 'video/mp4'
    assert client.get(path, params={'local_token': console.TOKEN}, headers={'Sec-Fetch-Site': 'cross-site'}).status_code == 403


def test_task_actions_require_local_auth_and_exact_attempt(monkeypatch):
    calls=[]
    class Chat:
        def cancel(self,identity,attempt): calls.append(('cancel',identity,attempt));return {'state':'idle','tasks':{}}
        def retry(self,identity,attempt): calls.append(('retry',identity,attempt));return {'state':'queued','tasks':{}}
    monkeypatch.setattr(console,'chat',Chat())
    client=TestClient(console.app,base_url=console.ORIGIN)
    for action in ('cancel','retry'):
        path='/api/chat/tasks/request-1/'+action
        assert client.post(path,json={'expected_attempt':1}).status_code==401
        assert client.post(path,headers={'X-Codex-Local':console.TOKEN,'Sec-Fetch-Site':'cross-site'},json={'expected_attempt':1}).status_code==403
        assert client.post(path,headers={'X-Codex-Local':console.TOKEN},json={'expected_attempt':0}).status_code==422
        assert client.post(path,headers={'X-Codex-Local':console.TOKEN},json={'expected_attempt':2}).status_code==200
    assert calls==[('cancel','request-1',2),('retry','request-1',2)]


def test_comparison_and_version_selection_keep_auth_and_validate_revision(monkeypatch):
    calls=[]
    class Chat:
        def comparison(self,identity):return {'selected':'after'}
        def select_version(self,identity,attempt,version,revision):
            calls.append((identity,attempt,version,revision));return {'selected':version}
    monkeypatch.setattr(console,'chat',Chat())
    client=TestClient(console.app,base_url=console.ORIGIN)
    headers={'X-Codex-Local':console.TOKEN}
    base='/api/chat/tasks/request-1/'
    assert client.get(base+'comparison').status_code==401
    assert client.get(base+'comparison',headers=headers).json()['selected']=='after'
    body={'expected_attempt':1,'version':'before','expected_revision':'2026-12-06T00:00:00Z'}
    assert client.post(base+'select-version',json=body).status_code==401
    assert client.post(base+'select-version',json=body,headers={**headers,'Sec-Fetch-Site':'cross-site'}).status_code==403
    assert client.post(base+'select-version',json={**body,'version':'other'},headers=headers).status_code==422
    assert client.post(base+'select-version',json={**body,'expected_revision':''},headers=headers).status_code==422
    assert client.post(base+'select-version',json=body,headers=headers).json()['selected']=='before'
    assert calls==[('request-1',1,'before',body['expected_revision'])]

import copy
import json
import threading
from concurrent.futures import ThreadPoolExecutor

import pytest
import requests
from fastapi.testclient import TestClient
from worker import script_worker_store as module
from worker import codex_local_console as console


IDENTITY = 'a' * 32
MESSAGE = 'Script job changed on another worker; reload before saving'


@pytest.fixture(autouse=True)
def environment(monkeypatch):
    monkeypatch.setenv('NEXT_PUBLIC_SUPABASE_URL', 'https://owned.example.invalid')
    monkeypatch.setenv('SUPABASE_SERVICE_ROLE_KEY', 'test-only-key')
    monkeypatch.setattr(module.time, 'sleep', lambda _: None)
    from worker import script_guidelines
    monkeypatch.setattr(script_guidelines, 'record_outcome', lambda *args: None)
    module._CONFLICTS.clear()
    yield
    module._CONFLICTS.clear()


def bundle():
    return {'job': {'id': IDENTITY, 'title': '보존할 대본', 'mode': 'new', 'status': 'awaiting_approval',
                    'worker_id': 'worker-a', 'created_at': 1, 'updated_at': 2, 'storage_revision': 1},
            'request': {'settings': 'confirmed'}, 'source': {'script': '원본'},
            'candidate': {'script': '완성한 로컬 대본'}, 'references': [{'url': 'https://source.example.invalid'}]}


def response(body, status=200, content_range=None):
    result = requests.Response()
    result.status_code = status
    result._content = json.dumps(body, ensure_ascii=False).encode()
    if content_range:
        result.headers['Content-Range'] = content_range
    return result


def transport(monkeypatch, remote, status=500):
    calls = []
    def send(method, url, **kwargs):
        calls.append((method, url, kwargs))
        if method == 'POST':
            return response({'code': '40001', 'message': MESSAGE}, status)
        assert kwargs['params']['id'] == 'eq.' + IDENTITY
        assert kwargs['params']['limit'] == 1
        assert kwargs['headers']['Prefer'] == ''
        return response([remote] if remote else [])
    monkeypatch.setattr(module.requests, 'request', send)
    return calls


@pytest.mark.parametrize('status', [400, 409, 500])
def test_actual_sqlstate_is_classified_independently_of_http_status(monkeypatch, status):
    monkeypatch.setattr(module.requests, 'request', lambda *a, **kw: response({'code': '40001', 'message': MESSAGE}, status))
    with pytest.raises(module.StoreRevisionConflict):
        module.ScriptStore().request('POST', 'rpc/save_script_worker_job')


@pytest.mark.parametrize('table,code,message', [
    ('rpc/another_function', '40001', MESSAGE),
    ('rpc/save_script_worker_job', '40001', 'could not serialize access due to concurrent update'),
    ('rpc/save_script_worker_job', '23505', 'another worker is active'),
])
def test_unrelated_failures_never_become_permanent_version_fences(monkeypatch, table, code, message):
    monkeypatch.setattr(module.requests, 'request', lambda *a, **kw: response({'code': code, 'message': message}, 500))
    with pytest.raises(module.StoreUnavailable) as failure:
        module.ScriptStore().request('POST', table)
    assert not isinstance(failure.value, module.StoreRevisionConflict)


def test_a_real_conflict_sends_one_write_and_one_read_instead_of_500_retries(monkeypatch):
    local = bundle()
    remote = {**module.ScriptStore._row(local), 'revision': 2, 'candidate': {'script': '원격에서 바뀐 대본'}}
    calls = transport(monkeypatch, remote)
    store = module.ScriptStore()
    for _ in range(500):
        with pytest.raises(module.StoreRevisionConflict):
            store.save(local)
    assert len(calls) == 2
    assert [call[0] for call in calls] == ['POST', 'GET']
    assert local['job']['storage_revision'] == 1
    assert local['candidate']['script'] == '완성한 로컬 대본'
    with pytest.raises(module.StoreRevisionConflict):
        module.ScriptStore().save(bundle())
    assert len(calls) == 2, 'A new store instance shares the stale-write fence'


@pytest.mark.parametrize('field', ['worker_id', 'status', 'request_data', 'source_snapshot', 'candidate', 'reference_sources', 'job_record'])
def test_recovery_compares_every_persisted_field_and_never_just_adopts_a_revision(monkeypatch, field):
    local = bundle(); remote = {**module.ScriptStore._row(local), 'revision': 2}
    remote[field] = 'different remote value'
    calls = transport(monkeypatch, remote)
    with pytest.raises(module.StoreRevisionConflict):
        module.ScriptStore().save(local)
    assert local['job']['storage_revision'] == 1
    assert len(calls) == 2


def test_lost_write_response_recovers_only_exact_committed_contents(monkeypatch):
    local = bundle(); saved = {**module.ScriptStore._row(local), 'revision': 2}; calls = []
    def send(method, url, **kwargs):
        calls.append(method)
        if calls == ['POST']:
            raise requests.ReadTimeout('server committed but response was lost')
        return response({'code': '40001', 'message': MESSAGE}, 500) if method == 'POST' else response([saved])
    monkeypatch.setattr(module.requests, 'request', send)
    store = module.ScriptStore()
    with pytest.raises(module.StoreUnavailable):
        store.save(local)
    assert store.save(local) == 2
    assert local['job']['storage_revision'] == 2
    assert 'sync_conflict' not in local['job']
    assert calls == ['POST', 'POST', 'GET']


def test_failed_conflict_read_cools_down_and_retries_only_the_read(monkeypatch):
    local = bundle(); saved = {**module.ScriptStore._row(local), 'revision': 2}
    now = [1000]; monkeypatch.setattr(module.time, 'time', lambda: now[0]); calls = []
    def send(method, url, **kwargs):
        calls.append(method)
        if method == 'POST':
            return response({'code': '40001', 'message': MESSAGE}, 500)
        if now[0] < 1061:
            raise requests.ReadTimeout('read unavailable')
        return response([saved])
    monkeypatch.setattr(module.requests, 'request', send)
    store = module.ScriptStore()
    with pytest.raises(module.StoreRevisionConflict):
        store.save(local)
    with pytest.raises(module.StoreRevisionConflict):
        store.save(local)
    assert calls == ['POST', 'GET', 'GET', 'GET']
    now[0] = 1061
    assert store.save(local) == 2
    assert calls == ['POST', 'GET', 'GET', 'GET', 'GET']


def test_remote_deletion_is_preserved_without_recreating_the_old_job(monkeypatch):
    calls = transport(monkeypatch, None)
    local = bundle()
    with pytest.raises(module.StoreRevisionConflict):
        module.ScriptStore().save(local)
    assert local['job']['sync_conflict']['remote_missing'] is True
    with pytest.raises(module.StoreRevisionConflict):
        module.ScriptStore().save(local)
    assert len(calls) == 2


def test_console_preserves_private_local_remote_copies_and_restart_fences(tmp_path, monkeypatch):
    local = bundle(); local['job']['candidate_hash'] = console.digest(local['candidate'])
    remote = {**module.ScriptStore._row(local), 'revision': 2, 'candidate': {'script': '원격 결과'}}
    calls = transport(monkeypatch, remote); store = module.ScriptStore(); jobs = console.Jobs(tmp_path, store)
    jobs.rows[IDENTITY] = local['job']
    for key in ['request', 'source', 'candidate', 'references']:
        console.write_json(tmp_path / IDENTITY / (key + '.json'), local[key])
    try:
        jobs.sync(IDENTITY)
        assert jobs.rows[IDENTITY]['sync_status'] == 'conflict'
        snapshots = list((tmp_path / IDENTITY / 'sync-conflicts').glob('*'))
        assert len(snapshots) == 1
        assert json.loads((snapshots[0] / 'local.json').read_text('utf-8'))['candidate'] == local['candidate']
        assert json.loads((snapshots[0] / 'remote.json').read_text('utf-8'))['candidate'] == remote['candidate']
        assert jobs.load(IDENTITY)['candidate'] == local['candidate']
        module._CONFLICTS.clear()  # Simulate a new process: the private job marker remains authoritative.
        restarted = console.Jobs(tmp_path, store)
        try:
            restarted.sync(IDENTITY)
            assert restarted.rows[IDENTITY]['sync_status'] == 'conflict'
            assert len(calls) == 2
            monkeypatch.setattr(console, 'jobs', restarted)
            client = TestClient(console.app, base_url=console.ORIGIN, headers={'X-Codex-Local': console.TOKEN})
            result = client.post('/api/jobs/' + IDENTITY + '/sync', json={})
            assert result.status_code == 409
        finally:
            restarted.pool.shutdown()
    finally:
        jobs.pool.shutdown()


def test_concurrent_stale_saves_share_a_job_fence(monkeypatch):
    entered, release = threading.Event(), threading.Event(); calls = []
    local = bundle(); remote = {**module.ScriptStore._row(local), 'revision': 2, 'status': 'canceled'}
    def send(method, url, **kwargs):
        calls.append(method)
        if method == 'POST':
            entered.set(); assert release.wait(5)
            return response({'code': '40001', 'message': MESSAGE}, 500)
        return response([remote])
    monkeypatch.setattr(module.requests, 'request', send)
    def save():
        with pytest.raises(module.StoreRevisionConflict):
            module.ScriptStore().save(copy.deepcopy(local))
    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(save); assert entered.wait(5)
        second = pool.submit(save); release.set(); first.result(5); second.result(5)
    assert calls == ['POST', 'GET']


def test_normal_reads_omit_counts_but_stats_and_history_keep_exact_totals(monkeypatch):
    preferences = []
    def send(method, url, **kwargs):
        preferences.append((kwargs['headers']['Prefer'], kwargs['params']))
        return response([], content_range='0-0/42' if kwargs['headers']['Prefer'] == 'count=exact' else '0-0/*')
    monkeypatch.setattr(module.requests, 'request', send)
    store = module.ScriptStore()
    assert store.request('GET', 'items')[1] is None
    stats = store.stats()
    assert stats['total'] == stats['approvals'] == 42
    assert store.history()['total'] == 42
    assert [prefer for prefer, _ in preferences].count('count=exact') == 3
    assert any(params == {'select': 'id,worker_id', 'status': 'in.(queued,running)'} for _, params in preferences)


def test_progress_does_not_invalidate_count_caches_but_state_changes_do(monkeypatch):
    calls = []; now = [100.0]; revision = [1]
    monkeypatch.setattr(module.time, 'monotonic', lambda: now[0])
    store = module.ScriptStore()
    def query(method, table, **kwargs):
        calls.append((method, kwargs.get('prefer', '')))
        if method == 'POST':
            revision[0] += 1; return revision[0], None
        return [], 42 if kwargs.get('prefer') == 'count=exact' else None
    monkeypatch.setattr(store, 'request', query)
    local = bundle(); store.save(local); store.stats(); epoch = store._history_epoch
    for i in range(10):
        now[0] += 1; local['job'].update(stage='progress ' + str(i), updated_at=i + 3)
        store.save(local); store.stats()
    assert sum(prefer == 'count=exact' for _, prefer in calls) == 2
    assert store._history_epoch == epoch
    local['job']['status'] = 'approved_pending_repair'
    store.save(local); store.stats()
    assert sum(prefer == 'count=exact' for _, prefer in calls) == 4
    assert store._history_epoch == epoch + 1


def test_concurrent_status_reads_share_the_existing_count_cache(monkeypatch):
    entered, release = threading.Event(), threading.Event(); calls = []
    store = module.ScriptStore()
    def query(method, table, **kwargs):
        calls.append(table)
        if len(calls) == 1:
            entered.set(); assert release.wait(5)
        return [], 42 if kwargs.get('prefer') == 'count=exact' else None
    monkeypatch.setattr(store, 'request', query)
    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(store.stats); assert entered.wait(5)
        second = pool.submit(store.stats); release.set()
        assert first.result(5)['total'] == second.result(5)['total'] == 42
    assert len(calls) == 3


def test_production_child_preserves_a_new_candidate_before_propagating_conflict(tmp_path, monkeypatch, capsys):
    from worker.codex_chat_production import script
    from worker import codex_local_workflow
    class Memory:
        def save(self, value):
            if value['candidate']:
                details = {'expected_revision': 1, 'remote_revision': 2, 'remote_checked': True}
                value['job']['sync_conflict'] = details
                raise module.StoreRevisionConflict(details, {'candidate': {'script': 'remote version'}})
            return 1
    monkeypatch.setattr(module, 'ScriptStore', Memory)
    monkeypatch.setattr(codex_local_workflow, 'produce', lambda *args: {'script': 'new local candidate', 'manual_workflow': {}})
    request = {'id': '11111111-1111-4111-8111-111111111111', 'attempt': 1, 'message': 'unit fixture only',
               'owner_email': 'fixture@example.invalid', 'receipt': {'confirmed': True, 'settings': {'title': 'Fixture', 'category': 'Fixture'}}}
    with pytest.raises(module.StoreRevisionConflict):
        script(request, tmp_path)
    directory = next((tmp_path / 'output/codex-local-console').iterdir())
    assert json.loads((directory / 'candidate.json').read_text('utf-8'))['script'] == 'new local candidate'
    assert json.loads((directory / 'job.json').read_text('utf-8'))['sync_status'] == 'conflict'
    snapshot = next((directory / 'sync-conflicts').iterdir())
    assert json.loads((snapshot / 'remote.json').read_text('utf-8'))['candidate']['script'] == 'remote version'
    assert 'production.result' not in capsys.readouterr().out


@pytest.mark.parametrize('corrupt', [False, True])
def test_termination_cannot_overwrite_conflict_recovery_or_stop_a_newer_remote_worker(tmp_path, monkeypatch, corrupt):
    import uuid
    from test_codex_cloud_chat import record, Store, ID
    from worker.codex_cloud_chat import CloudExecutor
    from worker.codex_chat_process import ChatCancelled
    row = record(); row['mode'] = 'script_generate'; calls = []
    class Reservations(Store):
        def get(self, identity):
            calls.append('get')
            return {'job': {'id': identity, 'status': 'running', 'worker_id': 'newer-worker', 'ai_chat_request_id': ID}}
        def save(self, value):
            calls.append('save'); return 3
    class Stopped:
        stopped = True
    executor = CloudExecutor(row, tmp_path, 'script-fixture', Reservations(row))
    identity = uuid.uuid5(uuid.UUID(ID), '1').hex
    path = tmp_path / 'output/codex-local-console' / identity / 'job.json'
    path.parent.mkdir(parents=True)
    original = '{broken recovery metadata' if corrupt else json.dumps({'id': identity, 'sync_status': 'conflict', 'sync_conflict': {'expected_revision': 1}})
    path.write_text(original, encoding='utf-8')
    def stream(*args):
        executor._owners[(ID, 1)] = Stopped()
        raise ChatCancelled()
        yield
    monkeypatch.setattr(executor, 'stream', stream)
    executor.execute()
    assert executor.task['state'] == 'cancelled'
    assert calls == []
    assert path.read_text(encoding='utf-8') == original

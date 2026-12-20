import ast
import datetime
import os
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]

def extracted(path, name, kind=ast.FunctionDef):
    tree = ast.parse((ROOT / path).read_text(encoding='utf-8-sig'))
    return next(node for node in ast.walk(tree) if isinstance(node, kind) and node.name == name)

def test_caption_lines_preserved_only_for_explicit_portrait_contract():
    node = extracted('services/remote_render_service.py', '_sanitize_subtitles_for_render')
    scope = {'re': re}
    exec(compile(ast.Module(body=[node], type_ignores=[]), '<sanitize>', 'exec'), scope)
    row = {'id':'r1', 'text':'첫째는  목선.\n좁은 골지 마감.', 'start':1.25, 'end':4.5, 'voice_id':'approved'}
    legacy = scope[node.name]([row])[0]
    portrait = scope[node.name]([row], preserve_line_breaks=True)[0]
    assert legacy['text'] == '첫째는 목선. 좁은 골지 마감.'
    assert portrait['text'] == '첫째는 목선.\n좁은 골지 마감.'
    assert portrait['start'] == row['start'] and portrait['end'] == row['end']
    assert row['text'].count('\n') == 1

def test_administrator_gcs_settings_are_loaded_in_memory(monkeypatch):
    from config import Config
    for key in ('GCS_BUCKET_NAME','GCS_PROJECT_ID','GCS_CLIENT_EMAIL','GCS_PRIVATE_KEY'):
        monkeypatch.setenv(key, '')
        monkeypatch.setattr(Config, key, '', raising=False)
    keys = {key:'test-value' for key in ('GCS_BUCKET_NAME','GCS_PROJECT_ID','GCS_CLIENT_EMAIL','GCS_PRIVATE_KEY')}
    loaded = Config.load_remote_keys(keys)
    assert set(keys).issubset(loaded)
    assert all(getattr(Config,key) == os.environ[key] == value for key,value in keys.items())

def test_portrait_worker_never_claims_legacy_queue():
    methods = [extracted('remote_drive_worker.py', name) for name in ('fetch_next_job','claim_job')]
    klass = ast.ClassDef(name='Worker', bases=[], keywords=[], body=methods, decorator_list=[])
    scope = {'datetime':datetime}
    exec(compile(ast.fix_missing_locations(ast.Module(body=[klass], type_ignores=[])), '<worker-routing>', 'exec'), scope)
    worker = scope['Worker']()
    worker.render_modes=('gcs_portrait_v1',)
    worker.max_concurrent_jobs=0
    worker.queue_url='queue'
    worker.worker_id='portrait-test'
    worker.is_submitted_job=lambda row: True
    requests=[]
    def request(method,url,**kwargs):
        requests.append((method,url,kwargs));return []
    worker._request=request
    worker.fetch_next_job()
    assert all(call[2]['params']['render_mode'] == 'in.(gcs_portrait_v1)' for call in requests)
    requests.clear()
    assert worker.claim_job({'id':'old','render_mode':'gcs_api'}) is None
    assert requests == []

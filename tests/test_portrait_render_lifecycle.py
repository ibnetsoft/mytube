import json,os
from pathlib import Path
from types import SimpleNamespace
import pytest
from worker.portrait_render_lifecycle import refresh_connection,ensure_renderer


def test_only_idle_portrait_configuration_adopts_an_atomic_new_connection_pair(tmp_path,monkeypatch):
 file=tmp_path/'.env';file.write_text('NEXT_PUBLIC_SUPABASE_URL=https://new.example.invalid\nSUPABASE_SERVICE_ROLE_KEY=fixture-new-key\n',encoding='utf-8')
 monkeypatch.setenv('AIR_WORKER_ENV_FILE',str(file));monkeypatch.setenv('NEXT_PUBLIC_SUPABASE_URL','https://old.example.invalid');monkeypatch.setenv('SUPABASE_SERVICE_ROLE_KEY','fixture-old-key')
 worker=SimpleNamespace(render_modes=('gcs_portrait_v1',),supabase_url='https://old.example.invalid',supabase_key='fixture-old-key')
 assert refresh_connection(worker) and worker.supabase_url=='https://new.example.invalid' and worker.supabase_key=='fixture-new-key'
 assert not refresh_connection(worker)
 normal=SimpleNamespace(render_modes=('gcs_api',),supabase_url='unchanged',supabase_key='unchanged')
 assert not refresh_connection(normal) and normal.supabase_url==normal.supabase_key=='unchanged'


def test_invalid_environment_never_partially_switches_a_portrait_worker(tmp_path,monkeypatch):
 file=tmp_path/'.env';file.write_text('NEXT_PUBLIC_SUPABASE_URL=https://new.example.invalid\n',encoding='utf-8');monkeypatch.setenv('AIR_WORKER_ENV_FILE',str(file))
 worker=SimpleNamespace(render_modes=('gcs_portrait_v1',),supabase_url='original',supabase_key='original')
 with pytest.raises(ValueError):refresh_connection(worker)
 assert worker.supabase_url==worker.supabase_key=='original'


def test_portrait_supervision_is_idempotent_and_never_claims_longform_or_kills_processes(tmp_path):
 (tmp_path/'worker').mkdir();(tmp_path/'worker/remote_render_source.py').write_text('# fixture');file=tmp_path/'.env';file.write_text('# fixture')
 calls=[]
 def spawn(command,**kwargs):calls.append((command,kwargs));return SimpleNamespace(pid=1234)
 assert ensure_renderer(tmp_path,file,alive=lambda *a:False,spawn=spawn)==1234
 assert ensure_renderer(tmp_path,file,alive=lambda *a:True,spawn=spawn)==1234
 assert len(calls)==1 and calls[0][1]['env']['REMOTE_RENDER_MODES']=='gcs_portrait_v1'
 assert calls[0][1]['env']['REMOTE_RENDER_MAX_CONCURRENT_JOBS']=='1'
 assert ensure_renderer(tmp_path,file,alive=lambda *a:False,spawn=spawn)==1234 and len(calls)==2

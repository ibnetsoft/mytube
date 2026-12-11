import hashlib
import json
import subprocess
import time
from datetime import datetime, timezone

import pytest

from worker.codex_local_chat import LocalChat
from worker.codex_local_chat import standalone_environment
from worker.codex_chat_result import verify_result, manifest_path

IDENTITY = '11111111-1111-4111-a111-111111111111'
PROJECT = '22222222-2222-4222-a222-222222222222'
REVISION = '33333333-3333-4333-a333-333333333333'
ASSET = '44444444-4444-4444-a444-444444444444'


class Pool:
    def submit(self, *args): self.call = args


def test_scene_request_reads_metadata_duration_and_excludes_script_estimates():
    class Store:
        basis='recording_bound'
        def request(self,method,table,*,params):
            assert method=='GET' and table=='std_project_scenes'
            assert 'duration_seconds:metadata->duration_seconds' in params['select']
            assert params['limit']=='1' and params['scene_number']=='eq.7'
            return [{'draft':{'revision':REVISION,'direction':'saved'},'duration_seconds':12.3,'timing_basis':self.basis}],1
    store=Store();context={'project_id':PROJECT,'scene_number':7};receipt={'draft_revision':REVISION,'direction':'saved'}
    assert LocalChat.verify_scene_request(context,receipt,store)['duration_seconds']==12.3
    store.basis='estimated_before_recording'
    assert LocalChat.verify_scene_request(context,receipt,store)['duration_seconds'] is None


def test_standalone_cli_keeps_configuration_without_desktop_turn_identity(monkeypatch):
    for key in ['CODEX_WINDOWS_REGISTERED_CORE','CODEX_APP_TOOLS_PIPE_PATH','CODEX_THREAD_ID','BROWSER_USE_ACCESS_PIPE_PATH']:
        monkeypatch.setenv(key,'borrowed-desktop-turn')
    monkeypatch.setenv('CODEX_HOME','configured-home')
    monkeypatch.setenv('SUPABASE_SERVICE_ROLE_KEY','local-test-credential')
    env=standalone_environment()
    assert env['CODEX_HOME']=='configured-home' and env['SUPABASE_SERVICE_ROLE_KEY']=='local-test-credential'
    assert not any(env.get(key) for key in ['CODEX_WINDOWS_REGISTERED_CORE','CODEX_APP_TOOLS_PIPE_PATH','CODEX_THREAD_ID','BROWSER_USE_ACCESS_PIPE_PATH'])


def test_failed_production_tool_without_result_can_retry_same_request(tmp_path,monkeypatch):
    chat=LocalChat(tmp_path,tmp_path,Pool());request(chat)
    monkeypatch.setattr(chat,'verify_scene_request',lambda *args:{})
    def stream(command,prompt):
        assert 'workspace-write' in command and 'sandbox_workspace_write.network_access=true' in command
        granted=[command[i+1] for i,value in enumerate(command) if value=='--add-dir']
        assert len(granted)==3 and str((tmp_path/'chat'/'results').resolve()) in granted
        assert str((tmp_path/'chat'/'source-cache').resolve()) in granted
        assert str((tmp_path/'chat').resolve()) not in granted
        yield {'type':'item.completed','item':{'type':'mcp_tool_call','status':'failed'}}
        yield {'type':'item.completed','item':{'type':'agent_message','text':'도구 실행 실패로 실제 파일을 만들지 못했습니다.'}}
    monkeypatch.setattr(chat,'stream',stream)
    fn,*args=chat.pool.call;fn(*args)
    task=chat.snapshot()['tasks'][IDENTITY]
    assert task['state']=='failed' and '실제 파일' in task['reply']
    assert chat.retry(IDENTITY,1)['tasks'][IDENTITY]['attempt']==2


def request(chat):
    return chat.send('손 동작 수정', mode='scene_edit', request_id=IDENTITY,
                     context={'project_id': PROJECT, 'project_title': 'Fixture', 'scene_number': 7},
                     receipt={'draft_revision': REVISION, 'direction': '수정 요청'})


def test_live_progress_and_reply_are_persisted_without_fake_media_completion(tmp_path, monkeypatch):
    pool = Pool()
    chat = LocalChat(tmp_path, tmp_path, pool)
    queued = request(chat)
    assert queued['tasks'][IDENTITY]['state'] == 'queued'
    monkeypatch.setattr(chat, 'verify_scene_request', lambda *args: {'video_asset_id': 'old', 'duration_seconds': 1})
    def stream(command, prompt):
        assert 'ai_chat_scene_result/v1' in prompt and IDENTITY in prompt
        yield {'type': 'thread.started', 'thread_id': '55555555-5555-4555-a555-555555555555'}
        yield {'type': 'item.started', 'item': {'type': 'command_execution', 'command': 'PRIVATE-COMMAND-SECRET'}}
        running = chat.snapshot()
        assert running['tasks'][IDENTITY]['state'] == 'working'
        assert 'PRIVATE-COMMAND-SECRET' not in json.dumps(running)
        assert '_baseline' not in running['tasks'][IDENTITY]
        yield {'type': 'item.completed', 'item': {'type': 'agent_message', 'text': '작업 응답'}}
    monkeypatch.setattr(chat, 'stream', stream)
    fn, *args = pool.call
    fn(*args)
    after = chat.snapshot()
    assert after['state'] == 'idle'
    assert after['tasks'][IDENTITY]['state'] == 'awaiting_result'
    assert after['tasks'][IDENTITY]['reply'] == '작업 응답'
    assert [event['state'] for event in after['tasks'][IDENTITY]['timeline']][:3] == ['queued', 'checking', 'working']
    restored = LocalChat(tmp_path, tmp_path, pool).snapshot()
    assert restored['tasks'][IDENTITY]['state'] == 'awaiting_result'
    chat.reset()
    assert chat.snapshot()['tasks'][IDENTITY]['reply'] == '작업 응답'


def test_restart_and_failure_keep_truthful_task_state(tmp_path, monkeypatch):
    chat = LocalChat(tmp_path, tmp_path, Pool())
    request(chat)
    interrupted = LocalChat(tmp_path, tmp_path, Pool()).snapshot()
    assert interrupted['tasks'][IDENTITY]['state'] == 'interrupted'
    monkeypatch.setattr(chat, 'verify_scene_request', lambda *args: (_ for _ in ()).throw(ValueError('버전 충돌')))
    fn, *args = chat.pool.call
    fn(*args)
    assert chat.snapshot()['tasks'][IDENTITY]['state'] == 'failed'
    assert chat.snapshot()['tasks'][IDENTITY]['detail'] == '버전 충돌'


@pytest.fixture
def result_fixture(tmp_path):
    import imageio_ffmpeg
    path = tmp_path / 'new-scene.mp4'
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i',
                    'color=c=blue:s=32x32:r=24', '-t', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(path)], check=True, timeout=15)
    sha = hashlib.sha256(path.read_bytes()).hexdigest()
    task = {'id': IDENTITY, 'created_at': time.time() - 5, 'context': {'project_id': PROJECT, 'scene_number': 7},
            'receipt': {'draft_revision': REVISION}, '_baseline': {'asset_id': 'old', 'duration_seconds': 1}}
    manifest = {'contract': 'ai_chat_scene_result/v1', 'request_id': IDENTITY, 'project_id': PROJECT, 'scene_number': 7,
                'direction_revision': REVISION, 'kind': 'video', 'asset_id': ASSET, 'sha256': sha, 'reviewed_sha256': sha,
                'local_path': str(path), 'review_notes': 'Fixture output review receipt'}
    class Store:
        pointer = ASSET
        request_id = IDENTITY
        attempt_id = None
        def request(self, method, table, params):
            assert method == 'GET' and params['project_id'] == 'eq.' + PROJECT
            assert params['scene_number'] == 'eq.7' and params['limit'] == '1'
            if table == 'std_project_scenes':
                return [{'video_asset_id': self.pointer, 'preview': {'asset_id': self.pointer, 'sha256': sha}}], None
            assert table == 'std_project_assets' and params['id'] == 'eq.' + ASSET
            return [{'id': ASSET, 'status': 'uploaded', 'created_at': datetime.now(timezone.utc).isoformat(),
                     'metadata': {'gcs_bucket':'fixture','gcs_path':'scene.mp4','sha256': sha, 'ai_chat_request_id': self.request_id, 'source_draft_revision': REVISION, 'ai_chat_attempt_id': self.attempt_id}}], None
    return task, manifest, Store(), tmp_path


def test_actual_video_decode_hash_and_scene_registration_are_required(result_fixture):
    task, manifest, store, workspace = result_fixture
    result = verify_result(task, manifest, workspace, store, remote_hash=lambda metadata,size:(manifest['sha256'],size))
    assert result['kind'] == 'video' and result['duration_seconds'] == 1
    assert result['asset_id'] == ASSET
    assert str(manifest_path(workspace, '../unsafe')).startswith(str(workspace))
    for change in ({'request_id': 'other'}, {'scene_number': 8}, {'sha256': 'a' * 64}, {'local_path': str(workspace)}, {'reviewed_sha256': ''}):
        with pytest.raises(ValueError): verify_result(task, {**manifest, **change}, workspace, store, remote_hash=lambda metadata,size:(manifest['sha256'],size))
    with pytest.raises(ValueError, match='웹 영상과 검증한 로컬'):
        verify_result(task, manifest, workspace, store, remote_hash=lambda metadata,size:('b'*64,size))
    store.pointer = 'different-scene-selection'
    with pytest.raises(ValueError, match='선택되어 있지'): verify_result(task, manifest, workspace, store, remote_hash=lambda metadata,size:(manifest['sha256'],size))
    store.pointer = ASSET
    store.request_id = 'other-request'
    with pytest.raises(ValueError, match='이번 수정 요청'): verify_result(task, manifest, workspace, store, remote_hash=lambda metadata,size:(manifest['sha256'],size))


def test_late_result_from_previous_attempt_is_excluded(result_fixture):
    task, manifest, store, workspace = result_fixture
    task.update(attempt=2,_artifact_attempt=2,_attempt_id='current-attempt')
    with pytest.raises(ValueError, match='연결이 일치하지'):
        verify_result(task,{**manifest,'attempt':1,'attempt_id':'old-attempt'},workspace,store)
    store.attempt_id='current-attempt'
    result=verify_result(task,{**manifest,'attempt':2,'attempt_id':'current-attempt'},workspace,store,
                         remote_hash=lambda metadata,size:(manifest['sha256'],size))
    assert result['asset_id']==ASSET


def test_separate_chat_output_root_is_limited_to_the_same_request(result_fixture):
    import shutil
    task,manifest,store,workspace=result_fixture
    output=workspace.parent/(workspace.name+'-console')
    target=output/'chat'/'execution'/IDENTITY/'1'/'result.mp4';target.parent.mkdir(parents=True)
    shutil.copyfile(manifest['local_path'],target)
    changed={**manifest,'local_path':str(target)}
    remote=lambda metadata,size:(manifest['sha256'],size)
    with pytest.raises(ValueError,match='로컬 영상'):
        verify_result(task,changed,workspace,store,remote_hash=remote)
    assert verify_result(task,changed,workspace,store,remote_hash=remote,output_root=output)['asset_id']==ASSET
    other=output/'chat'/'execution'/'other-request'/'result.mp4';other.parent.mkdir(parents=True)
    shutil.copyfile(target,other)
    with pytest.raises(ValueError,match='로컬 영상'):
        verify_result(task,{**changed,'local_path':str(other)},workspace,store,remote_hash=remote,output_root=output)


def test_result_keeps_private_paths_off_api_and_rejects_replaced_local_file(tmp_path):
    chat = LocalChat(tmp_path, tmp_path, Pool())
    request(chat)
    video = tmp_path / 'result.mp4'; video.write_bytes(b'fixture')
    chat.phase(IDENTITY, 'completed', 'verified', result={'kind': 'video', 'asset_id': ASSET,
               '_local_path': str(video), '_size': video.stat().st_size, '_mtime_ns': video.stat().st_mtime_ns})
    assert '_local_path' not in chat.snapshot()['tasks'][IDENTITY]['result']
    assert chat.media_path(IDENTITY) == video
    video.write_bytes(b'changed fixture')
    with pytest.raises(ValueError): chat.media_path(IDENTITY)
    assert chat.snapshot()['tasks'][IDENTITY]['state'] == 'result_failed'


def test_background_verification_promotes_only_the_bound_actual_result(result_fixture, monkeypatch):
    import worker.codex_chat_result as results
    task, manifest, store, workspace = result_fixture
    chat = LocalChat(workspace, workspace, Pool())
    request(chat)
    chat.phase(IDENTITY, 'awaiting_result', 'response received', _baseline=task['_baseline'])
    manifest.update(attempt=1,attempt_id=chat.data['tasks'][IDENTITY]['_attempt_id'])
    store.attempt_id=manifest['attempt_id']
    target = manifest_path(workspace, IDENTITY)
    target.parent.mkdir(parents=True)
    target.write_text(json.dumps(manifest), encoding='utf-8')
    original = results.verify_result
    monkeypatch.setattr(results, 'verify_result', lambda task, manifest, root, **kwargs: original(task, manifest, root, store, remote_hash=lambda metadata,size:(manifest['sha256'],size), **kwargs))
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        snapshot = chat.snapshot()
        if snapshot['tasks'][IDENTITY]['state'] == 'completed': break
        time.sleep(.02)
    assert snapshot['tasks'][IDENTITY]['state'] == 'completed'
    assert snapshot['tasks'][IDENTITY]['result']['asset_id'] == ASSET
    assert chat.media_path(IDENTITY).is_file()


@pytest.mark.skipif(__import__('os').name != 'nt', reason='Windows standalone sandbox execution')
def test_windows_cli_writes_only_attempt_scratch_and_explicit_outputs(tmp_path, monkeypatch):
    import io
    from pathlib import Path
    import worker.codex_local_chat as module
    captured={}
    class Input(io.StringIO):
        def close(self):captured['prompt']=self.getvalue();super().close()
    class Process:
        stdin=Input();stdout=io.StringIO('');stderr=io.StringIO('')
        def wait(self,timeout):return 0
    class Owner:
        name='test-owned-job'
        def start(self,command,**kwargs):captured.update(command=command,cwd=kwargs['cwd']);return Process()
        def close(self):pass
        def stop(self):return True
    monkeypatch.setattr(module,'OwnedExecution',Owner)
    monkeypatch.setenv('LOCALAPPDATA',str(tmp_path/'owned-local'))
    source=tmp_path/'admin-checkout';source.mkdir()
    output=tmp_path/'approved-output';output.mkdir()
    chat=LocalChat(tmp_path/'tenant',source,Pool())
    chat._execution.key=(IDENTITY,2)
    chat.data['tasks'][IDENTITY]={'mode':'chat','state':'working'}
    command=['codex','exec','--sandbox','workspace-write','--add-dir',str(output),'-C',str(source),'--json','-']
    assert list(chat.stream(command,'authorized task'))==[]
    actual=captured['command'];scratch=Path(actual[actual.index('-C')+1])
    assert scratch.is_relative_to(tmp_path/'owned-local')
    assert scratch.parts[-2:]==(IDENTITY,'2')
    assert captured['cwd']==str(scratch) and scratch.is_dir()
    assert actual[actual.index('--add-dir')+1]==str(output)
    assert '--skip-git-repo-check' in actual and '--sandbox' in actual
    assert command[command.index('-C')+1]==str(source)
    assert str(source) in captured['prompt']

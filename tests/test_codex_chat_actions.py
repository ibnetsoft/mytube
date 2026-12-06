import json
import os
import subprocess
import sys
import threading
import time

import pytest

from worker.codex_local_chat import LocalChat
from worker.codex_chat_process import OwnedExecution
from worker.codex_chat_result import manifest_path

IDENTITY='11111111-1111-4111-a111-111111111111'
CONTEXT={'project_id':'22222222-2222-4222-a222-222222222222','scene_number':7,'project_title':'Fixture'}
RECEIPT={'draft_revision':'33333333-3333-4333-a333-333333333333','direction':'saved direction'}


class Pool:
    def __init__(self): self.calls=[]
    def submit(self,*args): self.calls.append(args)


def create(tmp_path):
    pool=Pool();chat=LocalChat(tmp_path,tmp_path,pool)
    chat.send('원래 수정 요청',mode='scene_edit',context=CONTEXT,receipt=RECEIPT,request_id=IDENTITY)
    return chat,pool


def test_cancelled_queue_cannot_start_later_and_keeps_sources(tmp_path,monkeypatch):
    chat,pool=create(tmp_path);source=tmp_path/'keep.mp4';source.write_bytes(b'original')
    result=chat.cancel(IDENTITY,1)
    assert result['tasks'][IDENTITY]['state']=='cancelled' and result['state']=='idle'
    monkeypatch.setattr(chat,'verify_scene_request',lambda *args:pytest.fail('Cancelled queue started'))
    fn,*args=pool.calls[0];fn(*args)
    assert chat.snapshot()['tasks'][IDENTITY]['state']=='cancelled'
    assert source.read_bytes()==b'original'
    assert chat.snapshot()['tasks'][IDENTITY]['receipt']==RECEIPT
    assert chat.cancel(IDENTITY,1)['tasks'][IDENTITY]['state']=='cancelled'
    chat.send('다른 질문',request_id='other-chat')
    fn(*args)
    assert chat.data['state']=='queued' and chat._active_key==('other-chat',1)


def test_running_cancel_is_acknowledged_without_late_response(tmp_path,monkeypatch):
    chat,pool=create(tmp_path)
    monkeypatch.setattr(chat,'verify_scene_request',lambda *args:{})
    def stream(*args):
        assert chat.cancel(IDENTITY,1)['tasks'][IDENTITY]['state']=='cancelling'
        yield {'type':'item.completed','item':{'type':'agent_message','text':'must not appear'}}
    monkeypatch.setattr(chat,'stream',stream)
    fn,*args=pool.calls[0];fn(*args)
    result=chat.snapshot()
    assert result['tasks'][IDENTITY]['state']=='cancelled' and result['state']=='idle'
    assert not any(item.get('text')=='must not appear' for item in result['messages'])


def test_retry_preserves_request_and_is_idempotent_and_version_checked(tmp_path,monkeypatch):
    chat,pool=create(tmp_path)
    chat.data['state']='failed';chat.phase(IDENTITY,'failed','fixture failure')
    old_token=chat.data['tasks'][IDENTITY]['_attempt_id']
    retried=chat.retry(IDENTITY,1)
    assert retried['tasks'][IDENTITY]['attempt']==2
    assert chat.data['tasks'][IDENTITY]['_attempt_id']!=old_token
    assert len(pool.calls)==2 and len(chat.data['messages'])==1
    assert chat.retry(IDENTITY,1)['tasks'][IDENTITY]['attempt']==2 and len(pool.calls)==2
    with pytest.raises(ValueError): chat.cancel(IDENTITY,1)
    assert chat.data['tasks'][IDENTITY]['state']=='queued'
    assert chat.data['tasks'][IDENTITY]['context']==CONTEXT and chat.data['tasks'][IDENTITY]['receipt']==RECEIPT
    chat.phase(IDENTITY,'completed','late old completion',_expected_attempt=1)
    assert chat.data['tasks'][IDENTITY]['state']=='queued'
    def conflict(context,receipt):
        assert context==CONTEXT and receipt==RECEIPT
        raise ValueError('웹 지시 변경')
    monkeypatch.setattr(chat,'verify_scene_request',conflict)
    fn,*args=pool.calls[-1];fn(*args)
    assert chat.snapshot()['tasks'][IDENTITY]['state']=='failed'
    assert chat.snapshot()['tasks'][IDENTITY]['detail']=='웹 지시 변경'


def test_result_retry_reuses_artifact_without_duplicate_generation(tmp_path):
    chat,pool=create(tmp_path)
    chat.data['state']='idle';chat.phase(IDENTITY,'result_failed','temporary read failure')
    token=chat.data['tasks'][IDENTITY]['_attempt_id']
    retried=chat.retry(IDENTITY,1)
    assert retried['tasks'][IDENTITY]['attempt']==2
    assert retried['tasks'][IDENTITY]['state']=='awaiting_result'
    assert chat.data['tasks'][IDENTITY]['_attempt_id']==token
    assert chat.data['tasks'][IDENTITY]['_artifact_attempt']==1
    assert len(pool.calls)==1


def test_execution_failure_after_receipt_retries_verification_without_rendering(tmp_path):
    chat,pool=create(tmp_path);chat.data.update(state='failed',error='old execution failure');chat.phase(IDENTITY,'failed','execution timed out after delivery')
    task=chat.data['tasks'][IDENTITY];path=manifest_path(tmp_path,IDENTITY);path.parent.mkdir(parents=True)
    path.write_text(json.dumps({'contract':'ai_chat_scene_result/v1','request_id':IDENTITY,
        'project_id':CONTEXT['project_id'],'scene_number':CONTEXT['scene_number'],
        'direction_revision':RECEIPT['draft_revision'],'attempt_id':task['_attempt_id'],'attempt':1}))
    chat.refresh_results=lambda:None
    result=chat.retry(IDENTITY,1)
    assert result['tasks'][IDENTITY]['state']=='awaiting_result'
    assert result['tasks'][IDENTITY]['attempt']==2 and task['_artifact_attempt']==1
    assert result['state']=='idle' and result['error']==''
    assert len(pool.calls)==1


def test_known_stopped_owner_does_not_block_result_retry(tmp_path):
    chat,pool=create(tmp_path)
    class Owner:
        def stop(self): pytest.fail('Known stopped execution must not be stopped again')
    chat._owners[(IDENTITY,1)]=Owner()
    chat.data['tasks'][IDENTITY]['_execution_stopped']=True
    chat.data['state']='idle';chat.phase(IDENTITY,'result_failed','retry result')
    assert chat.retry(IDENTITY,1)['tasks'][IDENTITY]['state']=='awaiting_result'


def test_previous_run_cleanup_cannot_mark_new_retry_as_stopped(tmp_path,monkeypatch):
    chat,pool=create(tmp_path)
    class Owner:
        stopped=False
        def active_count(self): return 0
        def close(self): pass
        def stop(self): self.stopped=True;return True
    chat._owners[(IDENTITY,1)]=Owner()
    monkeypatch.setattr(chat,'verify_scene_request',lambda *args:{})
    monkeypatch.setattr(chat,'stream',lambda *args:(_ for _ in ()).throw(RuntimeError('fixture')))
    phase=chat.phase
    def update(identity,state,detail,**kwargs):
        phase(identity,state,detail,**kwargs)
        if state=='failed': chat._execution.key=None;chat.retry(identity,1)
    monkeypatch.setattr(chat,'phase',update)
    fn,*args=pool.calls[0];fn(*args)
    assert chat.data['tasks'][IDENTITY]['attempt']==2
    assert chat.data['tasks'][IDENTITY]['state']=='queued'
    assert not chat.data['tasks'][IDENTITY].get('_execution_stopped')


def test_cancel_failure_is_visible_and_cannot_claim_stopped(tmp_path):
    chat,_=create(tmp_path)
    class Owner:
        def stop(self): raise OSError('private error')
    chat._owners[(IDENTITY,1)]=Owner()
    result=chat.cancel(IDENTITY,1)
    assert result['tasks'][IDENTITY]['state']=='cancel_pending'
    assert 'private error' not in json.dumps(result)


def test_restart_recovers_read_only_verification_and_preserves_cancel_intent(tmp_path):
    chat,_=create(tmp_path)
    chat.data['state']='idle';chat.phase(IDENTITY,'reviewing','checking result',_checked_manifest=99)
    restored=LocalChat(tmp_path,tmp_path,Pool())
    assert restored.data['tasks'][IDENTITY]['state']=='awaiting_result'
    assert restored.data['tasks'][IDENTITY]['_checked_manifest'] is None
    chat.phase(IDENTITY,'cancelling','cancel requested')
    restored=LocalChat(tmp_path,tmp_path,Pool())
    assert restored.snapshot()['tasks'][IDENTITY]['state']=='cancel_pending'


@pytest.mark.skipif(os.name!='nt',reason='Windows persistent named process ownership')
def test_lost_process_handle_does_not_claim_safe_cancellation(tmp_path):
    owner=OwnedExecution();process=owner.start([sys.executable,'-c','import time;time.sleep(60)'],cwd=str(tmp_path))
    name=owner.name;owner.close()
    restored=OwnedExecution(name)
    try:
        assert not restored.handle and not restored.stop()
        assert process.poll() is None
        assert '종료를 확인할 수 없습니다' in restored.blocked_reason
    finally:
        restored.stop()
        if process.poll() is None: process.terminate();process.wait()


def test_cancel_inflight_verification_cannot_publish_completion(tmp_path,monkeypatch):
    import worker.codex_chat_result as results
    chat,pool=create(tmp_path);chat.data['state']='idle';chat.phase(IDENTITY,'awaiting_result','waiting')
    path=manifest_path(tmp_path,IDENTITY);path.parent.mkdir(parents=True);path.write_text('{}')
    entered=threading.Event();release=threading.Event()
    def verify(*args,**kwargs):
        entered.set();assert release.wait(3)
        return {'kind':'video','asset_id':'must-not-be-published'}
    monkeypatch.setattr(results,'verify_result',verify)
    chat.snapshot();assert entered.wait(3)
    assert chat.cancel(IDENTITY,1)['tasks'][IDENTITY]['state']=='cancelling'
    release.set();deadline=time.monotonic()+3
    while time.monotonic()<deadline and chat.snapshot()['tasks'][IDENTITY]['state']=='cancelling':time.sleep(.01)
    assert chat.snapshot()['tasks'][IDENTITY]['state']=='cancelled'
    assert 'result' not in chat.snapshot()['tasks'][IDENTITY]


@pytest.mark.skipif(os.name!='nt',reason='Windows process tree isolation')
def test_windows_cancel_stops_only_owned_parent_and_child(tmp_path):
    import ctypes as c
    from ctypes import wintypes as w
    k=c.WinDLL('kernel32');k.OpenProcess.argtypes=[w.DWORD,w.BOOL,w.DWORD];k.OpenProcess.restype=w.HANDLE
    k.GetExitCodeProcess.argtypes=[w.HANDLE,c.POINTER(w.DWORD)];k.CloseHandle.argtypes=[w.HANDLE]
    owner=OwnedExecution();unrelated=subprocess.Popen([sys.executable,'-c','import time;time.sleep(60)'],creationflags=subprocess.CREATE_NO_WINDOW)
    child_handle=None
    try:
        process=owner.start([sys.executable,'-u','-c',"import subprocess,sys,time; child=subprocess.Popen([sys.executable,'-c','import time;time.sleep(60)']);print(child.pid,flush=True);time.sleep(60)"],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,cwd=str(tmp_path))
        child_pid=int(process.stdout.readline().strip())
        child_handle=k.OpenProcess(0x1000,False,child_pid);assert child_handle
        assert owner.stop()
        code=w.DWORD();assert k.GetExitCodeProcess(child_handle,c.byref(code))
        assert code.value!=259 and process.poll() is not None
        assert unrelated.poll() is None
    finally:
        owner.stop();unrelated.terminate();unrelated.wait(timeout=5)
        if child_handle:k.CloseHandle(child_handle)

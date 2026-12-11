import json
import re
import sys
import threading
import time
import urllib.error
import urllib.request

import pytest

from worker.unified_server.scheduler import Admission, Ticket, tenant_key
from worker.unified_server.journal import Journal
from worker.unified_server.resources import acquire
from worker.unified_server.service import Server
from worker.unified_server.process import Child
from worker.unified_server.api import serve


def ticket(identity='first',owner='a@example.invalid',resource='script',project=None,attempt_id='attempt-a'):
    return Ticket(identity,owner,resource,project,attempt_id=attempt_id)


def test_parallel_users_bounded_and_ae_exclusive():
    pool=Admission(total=4)
    assert pool.reserve(ticket())
    assert pool.reserve(ticket('second','b@example.invalid'))
    assert not pool.reserve(ticket('third','c@example.invalid'))  # script resource cap 2
    assert not pool.reserve(ticket('fourth',resource='chat'))  # same owner
    assert pool.reserve(ticket('ae-a','d@example.invalid','ae'))
    assert not pool.reserve(ticket('ae-b','e@example.invalid','ae'))
    assert pool.reserve(ticket('chat','f@example.invalid','chat'))
    assert not pool.available()


def test_project_exclusion_case_normalized_owner_and_resume():
    pool=Admission()
    first=ticket(project='p')
    assert pool.reserve(first)
    assert not pool.reserve(ticket('two','A@EXAMPLE.INVALID','chat'))
    assert not pool.reserve(ticket('two','b@example.invalid','chat','p'))
    pool.release(ticket('first','wrong@example.invalid'))
    assert len(pool.active)==1
    pool.release(first)
    assert pool.reserve(ticket('two','b@example.invalid','chat','p'))


def test_journal_owner_attempt_fence_and_restart_does_not_repeat(tmp_path):
    log=Journal(tmp_path);one=ticket()
    assert log.begin(one,'command') and not log.begin(one,'command')
    for wrong in (ticket(owner='b@example.invalid'),ticket(attempt_id='another-attempt')):
        with pytest.raises(ValueError):log.event(wrong,'completed','wrong user')
        with pytest.raises(ValueError):log.begin(wrong,'wrong')
    with pytest.raises(ValueError):log.event(one,'running','wrong',tenant='bad')
    assert log.directory(one).is_relative_to(tmp_path/'tenants'/tenant_key(one.owner))
    log.event(one,'running','real process');log.recover()
    assert log.rows()[0]['state']=='recovery_required'
    log.close()


def test_two_real_child_processes_overlap_and_reject_foreign_outcome(tmp_path):
    log=Journal(tmp_path);children=[];start=time.monotonic()
    for i in range(2):
        t=ticket(str(i),f'{i}@example.invalid');log.begin(t,'technical fixture')
        directory=log.directory(t)
        result={'request_id':t.id,'attempt':1,'attempt_id':t.attempt_id,'tenant':tenant_key(t.owner),'state':'completed'}
        script="import time,json,pathlib;time.sleep(.5);pathlib.Path('outcome.json').write_text("+repr(json.dumps(result))+")"
        children.append(Child(t,directory,log,[sys.executable,'-c',script],directory,dict(__import__('os').environ),timeout=10))
    while any(c.poll() is None for c in children):time.sleep(.025)
    assert time.monotonic()-start<1.8
    for c in children:assert c.finish()['state']=='completed'
    t=ticket('foreign');log.begin(t,'technical fixture');directory=log.directory(t)
    c=Child(t,directory,log,[sys.executable,'-c',"pass"],directory,dict(__import__('os').environ),timeout=10)
    while c.poll() is None:time.sleep(.01)
    (directory/'outcome.json').write_text(json.dumps({**result,'request_id':t.id,'tenant':tenant_key('foreign@example.invalid')}))
    with pytest.raises(ValueError):c.finish()
    log.close()


def test_exclusive_os_resource_lock_and_cancel_wait(tmp_path):
    entered=threading.Event();done=threading.Event();waiting=threading.Event()
    def second():
        with acquire(tmp_path,'gpu',waiting=waiting.set):entered.set()
        done.set()
    with acquire(tmp_path,'gpu'):
        thread=threading.Thread(target=second);thread.start()
        assert waiting.wait(2) and not entered.is_set()
    assert done.wait(2);thread.join()
    with pytest.raises(InterruptedError):
        with acquire(tmp_path,'gpu',cancelled=lambda:True):pass


def test_local_dashboard_security_and_offline_never_claims(tmp_path):
    server=Server(tmp_path,tmp_path)
    server.tick();assert server.children=={} and server.last_contact==0
    http=serve(server,0);thread=threading.Thread(target=http.serve_forever);thread.start()
    root='http://127.0.0.1:'+str(http.server_address[1])
    try:
        page=urllib.request.urlopen(root).read().decode();token=re.search("const token='([^']+)'",page)[1]
        def request(path,headers=None,data=None):
            return urllib.request.urlopen(urllib.request.Request(root+path,headers=headers or {},data=data))
        with pytest.raises(urllib.error.HTTPError):request('/api/state')
        headers={'x-air-server-token':token}
        state=json.load(request('/api/state',headers));assert state['mode']=='offline'
        with pytest.raises(urllib.error.HTTPError):request('/api/state',{**headers,'Origin':'https://evil.invalid'})
        with pytest.raises(urllib.error.HTTPError):request('/api/drain',headers,b'{}')
        assert json.load(request('/api/drain',{**headers,'Origin':root},b'{}'))['draining']
        with pytest.raises(urllib.error.HTTPError):request('/api/shell',{**headers,'Origin':root},b'{}')
    finally:http.shutdown();http.server_close();thread.join();server.journal.close()


def test_uncertain_previous_engine_never_auto_restarts(tmp_path):
    from worker.unified_server.lanes import Lane
    directory=tmp_path/'engines'/'ae';directory.mkdir(parents=True)
    (directory/'state.json').write_text(json.dumps({'status':'working','job_id':'existing'}))
    lane=Lane('ae',tmp_path,tmp_path);lane.tick()
    assert lane.process is None and lane.snapshot()['status']=='recovery_required'


def test_foreign_claim_rejected_before_launch(tmp_path):
    server=Server(tmp_path,tmp_path)
    with pytest.raises(ValueError):server.start_record({'worker_id':'another','lease_token':'token'})
    assert not server.children and not server.journal.rows()
    server.journal.close()


def test_queued_scene_director_cannot_hold_the_slot_its_render_engine_needs():
    from worker.unified_server.job import director_needs_engine_slot
    assert director_needs_engine_slot('scene_edit')
    assert not director_needs_engine_slot('chat')
    assert not director_needs_engine_slot('scene_edit',fast_patch=True)
    assert not director_needs_engine_slot('scene_edit',queued_scene_tools=True)
    assert director_needs_engine_slot('scene_edit',queued_scene_tools=False)

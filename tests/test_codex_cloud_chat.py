import copy
import threading
import pytest
from datetime import datetime, timezone
from worker.codex_cloud_chat import CloudExecutor,public

ID='11111111-1111-4111-a111-111111111111'
prepare_context=CloudExecutor.prepare_question_context


@pytest.fixture(autouse=True)
def inline_question_context(monkeypatch):
    # Model/lease tests isolate the context subprocess; its lifecycle is tested below.
    monkeypatch.setattr(CloudExecutor,'prepare_question_context',lambda self:{'contract':'ai_chat_knowledge/v1'})


class Store:
    def __init__(self,record):self.record=record;self.publications=[];self.ok=True
    def request(self,method,table,**kwargs):
        if table=='rpc/std_ai_chat_publish':
            body=kwargs['body'];self.publications.append(copy.deepcopy(body))
            if self.ok:self.record.update(state=body['p_state'],runtime=body['p_runtime'],progress=body['p_progress'])
            return self.ok,None
        if table=='std_ai_chat_requests':return [self.record],1
        if table=='std_ai_chat_workers':return [],0
        raise AssertionError(table)


def record():return {'id':ID,'created_at':datetime.now(timezone.utc).isoformat(),'attempt':1,'attempt_id':'attempt-token','lease_token':'lease-token','mode':'chat','message':'이름만 답해 주세요.','owner_email':'fixture@example.invalid','context':None,'receipt':None,'runtime':{},'cancel_requested':False}


def test_selected_thai_language_reaches_prompt_without_rewriting_source(tmp_path):
    row=record();row['reply_locale']='th';store=Store(row);executor=CloudExecutor(row,tmp_path,'integrated-fixture',store)
    context={'project_id':'original','scene_number':85,'scene_text':'원래 대본','direction':'원래 지시'}
    before=copy.deepcopy(context)
    prompt=executor.request_prompt(row['message'],context,'chat')
    assert 'Reply in Thai.' in prompt and 'ขอแก้ไขฉาก' in prompt and 'สร้างบท' in prompt
    assert row['message'] in prompt and '원래 대본' in prompt and context==before
    assert 'Do not change the language or content of the actual script' in prompt
    executor.pool.shutdown()


def test_legacy_question_language_stays_korean(tmp_path):
    row=record();executor=CloudExecutor(row,tmp_path,'integrated-fixture',Store(row))
    assert 'Reply in Korean.' in executor.request_prompt(row['message'])
    executor.pool.shutdown()


def test_question_runs_codex_stream_and_publishes_only_public_progress(tmp_path,monkeypatch):
    row=record();store=Store(row);executor=CloudExecutor(row,tmp_path,'integrated-fixture',store)
    def stream(command,prompt):
        assert 'exec' in command and '--sandbox' in command and row['message'] in prompt
        yield {'type':'thread.started','thread_id':'22222222-2222-4222-a222-222222222222'}
        yield {'type':'item.completed','item':{'type':'agent_message','text':'Codex 연결 확인'}}
    monkeypatch.setattr(executor,'stream',stream)
    executor.execute()
    final=store.publications[-1]
    assert final['p_state']=='completed' and final['p_reply']=='Codex 연결 확인'
    assert final['p_runtime']['tasks'][ID]['_execution_stopped']
    assert '_execution_stopped' not in final['p_progress'] and final['p_lease']=='lease-token'
    assert not (executor.root/'chat'/'conversation.json').exists()


def test_cancelled_claim_never_runs_cli(tmp_path,monkeypatch):
    row=record();row['cancel_requested']=True;store=Store(row);executor=CloudExecutor(row,tmp_path,'integrated-fixture',store)
    monkeypatch.setattr(executor,'question',lambda:(_ for _ in ()).throw(AssertionError('Cancelled work ran')))
    executor.execute()
    assert store.publications[-1]['p_state']=='cancelled'


def test_question_pins_supported_model_for_fresh_and_resumed_attempts(tmp_path,monkeypatch):
    monkeypatch.delenv('AIR_CHAT_CODEX_MODEL',raising=False)
    for thread in (None,'22222222-2222-4222-a222-222222222222'):
        row=record();row['cli_thread_id']=thread
        executor=CloudExecutor(row,tmp_path,'integrated-fixture',Store(row))
        def stream(command,prompt):
            assert command[command.index('--model')+1]=='gpt-6-astra'
            assert command.count('--model')==1
            assert command[command.index('--sandbox')+1]=='workspace-write'
            assert command[command.index('--ask-for-approval')+1]=='never'
            if thread:
                assert command[command.index('resume')+1]==thread
                assert command.index('--model')>command.index('resume')
            else:assert 'resume' not in command
            yield {'type':'item.completed','item':{'type':'agent_message','text':'연결 확인'}}
        monkeypatch.setattr(executor,'stream',stream)
        executor.execute()
        assert executor.store.publications[-1]['p_state']=='completed'


def test_question_model_override_is_scoped_and_empty_override_uses_default(monkeypatch):
    from worker.chat_codex_model import question_model_arguments
    monkeypatch.setenv('AIR_CHAT_CODEX_MODEL','  gpt-6.1-terra  ')
    assert question_model_arguments('own-thread')==['resume','own-thread','--model','gpt-6.1-terra']
    monkeypatch.setenv('AIR_CHAT_CODEX_MODEL','  ')
    assert question_model_arguments()==['--model','gpt-6-astra']


def test_context_preparation_passes_only_owner_scoped_read_data_and_closes_helper(tmp_path,monkeypatch):
    import json
    row=record();row['receipt']={'motion_grant':'do-not-forward'}
    executor=CloudExecutor(row,tmp_path,'integrated-fixture',Store(row));key=(ID,1)
    class Owner:
        stopped=False;closed=False
        def stop(self):self.stopped=True;return True
        def close(self):self.closed=True
    owner=Owner();executor._owners[key]=owner;executor.task['_job_name']='helper'
    def stream(command,prompt):
        assert command[-1]=='worker.codex_chat_context'
        payload=json.loads(prompt)
        assert set(payload['record'])=={'id','owner_email','created_at','message','context'}
        assert 'do-not-forward' not in prompt
        yield {'type':'context.ready','bundle':{'contract':'ai_chat_knowledge/v1','history':[]}}
    monkeypatch.setattr(executor,'stream',stream)
    assert prepare_context(executor)['history']==[]
    assert owner.stopped and owner.closed and key not in executor._owners
    assert '_job_name' not in executor.task
    executor.pool.shutdown()


def test_cancel_stops_blocked_context_process_without_waiting_for_reads(tmp_path,monkeypatch):
    import json,sys,time
    from worker.codex_chat_process import ChatCancelled
    row=record();executor=CloudExecutor(row,tmp_path,'integrated-fixture',Store(row));key=(ID,1)
    executor._execution.key=key;executor._execution.event=executor._controls.setdefault(key,threading.Event())
    original=executor.stream
    def stream(command,prompt):
        helper=[sys.executable,'-u','-c','import time;print(\'{"type":"context.started"}\',flush=True);time.sleep(120)']
        for event in original(helper,''):
            executor._controls[key].set()
            yield event
    monkeypatch.setattr(executor,'stream',stream)
    started=time.monotonic()
    with pytest.raises(ChatCancelled):prepare_context(executor)
    assert time.monotonic()-started<5
    owner=executor._owners[key]
    assert owner.stopped and owner.active_count()==0
    executor.finish_cancel(ID,1)
    assert executor.task['state']=='cancelled' and executor.task['_execution_stopped']
    executor.pool.shutdown()


def test_web_receives_final_answer_without_interim_lookup_promise(tmp_path,monkeypatch):
    row=record();executor=CloudExecutor(row,tmp_path,'integrated-fixture',Store(row))
    def stream(*args,**kwargs):
        yield {'type':'item.completed','item':{'type':'agent_message','text':'확인하겠습니다.','phase':'commentary'}}
        yield {'type':'item.completed','item':{'type':'agent_message','text':'확인된 원문에 근거한 실제 답변입니다.','phase':'final_answer'}}
    monkeypatch.setattr(executor,'stream',stream);executor.execute()
    assert executor.store.publications[-1]['p_reply']=='확인된 원문에 근거한 실제 답변입니다.'


def test_lost_lease_stops_execution_and_cannot_publish_completion(tmp_path):
    from worker.codex_chat_process import ChatCancelled
    import pytest
    row=record();store=Store(row);store.ok=False;executor=CloudExecutor(row,tmp_path,'integrated-fixture',store)
    executor.save();assert executor.lost_lease
    with pytest.raises(ChatCancelled):executor.check_cancel()
    executor.pool.shutdown()


def test_private_nested_data_never_appears_in_progress():
    assert public({'_local':'private','result':{'_local_path':'secret','asset_id':'safe'},'list':[{'_token':'secret','state':'queued'}]})=={'result':{'asset_id':'safe'},'list':[{'state':'queued'}]}


def test_scene_retry_contract_uses_authoritative_database_attempt(tmp_path,monkeypatch):
    row=record();row.update(mode='scene_edit',attempt=2,retry_from='failed',
        context={'project_id':'project','scene_number':1},receipt={'draft_revision':'draft'},
        runtime={'tasks':{ID:{'id':ID,'attempt':1,'state':'failed','created_at':1,
            'message':'render','_attempt_id':'old-attempt','_artifact_attempt':1,'_execution_stopped':True}}})
    executor=CloudExecutor(row,tmp_path,'integrated-fixture',Store(row))
    executor.data['state']='idle'
    captured=[]
    monkeypatch.setattr(executor,'run',lambda *args:captured.append((executor.task['_attempt_id'],executor.task['_artifact_attempt'])))
    executor.retry(ID,1)
    executor._futures[(ID,2)].result()
    assert captured==[(row['attempt_id'],2)]
    assert executor.task['_attempt_id']!='old-attempt'
    executor.pool.shutdown()


def test_fresh_retry_does_not_reuse_old_stop_or_reply_evidence(tmp_path,monkeypatch):
    from worker.codex_chat_process import ChatCancelled
    row=record();row.update(attempt=2,retry_from='failed',runtime={'tasks':{ID:{'id':ID,'attempt':1,'state':'failed','created_at':1,
        '_execution_stopped':True,'_job_name':'old-owner','reply':'old response','_reply_attempt':1}}})
    store=Store(row);executor=CloudExecutor(row,tmp_path,'integrated-fixture',store)
    def stream(*args):
        assert '_execution_stopped' not in executor.task and '_job_name' not in executor.task
        raise ChatCancelled()
        yield
    monkeypatch.setattr(executor,'stream',stream);executor.execute()
    assert executor.task['state']=='cancelled'
    assert not any(p['p_reply']=='old response' for p in store.publications)


def test_unacknowledged_process_ownership_cannot_start_execution(tmp_path):
    from worker.codex_chat_process import ChatCancelled
    import pytest
    row=record();store=Store(row)
    def unavailable(*args,**kwargs):raise RuntimeError('Database disconnected')
    store.request=unavailable
    executor=CloudExecutor(row,tmp_path,'integrated-fixture',store)
    class PendingOwner:process=None
    executor._owners[(ID,1)]=PendingOwner();executor.task['_job_name']='new-process-ownership'
    executor.save()
    with pytest.raises(ChatCancelled):executor.check_cancel()
    executor.pool.shutdown()

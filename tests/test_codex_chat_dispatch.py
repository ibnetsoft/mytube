import copy
import json
import uuid
from types import SimpleNamespace

import pytest

from worker.codex_chat_dispatch import bind_scene_command, dispatch_prompt, plan_path
from worker.codex_local_chat import LocalChat

PROJECT='22222222-2222-4222-a222-222222222222'
REQUEST='11111111-1111-4111-a111-111111111111'


def fixture(tmp_path):
    row={'id':REQUEST,'attempt':2,'owner_email':'owner@example.invalid','lease_token':'leased',
         'message':'24씬을 영상클립으로 만들어서 적용해줘','mode':'chat',
         'context':{'project_id':PROJECT,'scene_number':27},'receipt':None}
    actual={'mode':'scene_edit','context':{'project_id':PROJECT,'scene_number':24},
            'receipt':{'project_id':PROJECT,'scene_number':24,'stage':'direction_saved','draft_revision':'saved'}}
    calls=[];checked=[]
    def request(method,table,**kw):
        calls.append((method,table,kw))
        if table=='std_projects':return [{'id':PROJECT,'status':'draft'}],1
        if table=='std_project_scenes':return [{'updated_at':'snapshot','draft':{'revision':'prior'}}],1
        if table=='rpc/std_scene_ae_history':return {'latest':[{'id':'base','scene_number':24}]},None
        if table=='rpc/std_ai_chat_bind_scene_command':return copy.deepcopy(actual),None
        if table=='std_ai_chat_requests':return [copy.deepcopy(actual)],1
        raise AssertionError(table)
    executor=SimpleNamespace(root=tmp_path,record=row,task={},worker_id='integrated-owner',
        store=SimpleNamespace(request=request),check_cancel=lambda:None,save=lambda:None,
        verify_scene_request=lambda *args:checked.append(args))
    plan={'contract':'ai_chat_scene_command/v1','request_id':REQUEST,'attempt':2,
          'project_id':PROJECT,'scene_number':24,'reason':'사용자가 24씬 제작과 적용을 지시했다.'}
    path=plan_path(executor);path.parent.mkdir(parents=True);path.write_text(json.dumps(plan),encoding='utf-8')
    return executor,path,plan,calls,checked


def test_message_target_overrides_editor_selection_and_runs_existing_verification(tmp_path):
    e,path,_,calls,checked=fixture(tmp_path)
    assert bind_scene_command(e,path)
    assert e.record['context']['scene_number']==24 and e.task['mode']=='scene_edit'
    body=next(kw['body'] for method,table,kw in calls if table=='rpc/std_ai_chat_bind_scene_command')
    assert body=={'p_id':REQUEST,'p_worker':'integrated-owner','p_lease':'leased','p_attempt':2,
                  'p_project':PROJECT,'p_scene':24,'p_scene_updated_at':'snapshot','p_base':'base','p_draft_revision':'prior'}
    assert checked[0][:2]==(e.record['context'],e.record['receipt'])


@pytest.mark.parametrize('key,value',[('request_id',str(uuid.uuid4())),('attempt',1),('scene_number',True),
                                    ('scene_number',0),('project_id','foreign/path'),('reason','')])
def test_invalid_or_stale_handoff_never_reads_or_writes_a_project(tmp_path,key,value):
    e,path,plan,calls,_=fixture(tmp_path);plan[key]=value;path.write_text(json.dumps(plan),encoding='utf-8')
    with pytest.raises(ValueError):bind_scene_command(e,path)
    assert not calls


def test_foreign_project_is_rejected_before_scene_access(tmp_path):
    e,path,_,calls,_=fixture(tmp_path)
    e.store.request=lambda *args,**kw:([],0)
    with pytest.raises(ValueError,match='소유권'):bind_scene_command(e,path)
    assert e.record['mode']=='chat'


def test_cancel_before_binding_leaves_no_saved_direction(tmp_path):
    e,path,_,calls,_=fixture(tmp_path)
    def stop():raise RuntimeError('cancelled')
    e.check_cancel=stop
    with pytest.raises(RuntimeError,match='cancelled'):bind_scene_command(e,path)
    assert not calls


def test_database_readback_mismatch_never_starts_scene_work(tmp_path):
    e,path,_,calls,_=fixture(tmp_path);original=e.store.request
    def request(method,table,**kw):
        if table=='std_ai_chat_requests':return [{'mode':'chat'}],1
        return original(method,table,**kw)
    e.store.request=request
    with pytest.raises(ValueError,match='저장 결과'):bind_scene_command(e,path)
    assert e.record['mode']=='chat'


def test_general_chat_removes_blanket_execution_ban_and_button_requirement(tmp_path):
    e,path,_,_,_=fixture(tmp_path)
    prompt=dispatch_prompt(e,path)
    assert '메시지에 명시한 프로젝트·씬이 우선' in prompt
    assert '씬이 생략된 경우에만 선택 씬' in prompt
    for context in [None,{'project_id':PROJECT,'scene_number':27}]:
        text=LocalChat.request_prompt(e.record['message'],context)
        assert '이번 전송은 질문 모드다' not in text
        assert '저장·렌더·파일 변경을 실행하지 마라' not in text


def test_cloud_chat_continues_bound_command_in_same_request(tmp_path,monkeypatch):
    from worker.codex_cloud_chat import CloudExecutor
    from test_codex_cloud_chat import Store,record
    row=record();store=Store(row);e=CloudExecutor(row,tmp_path,'integrated-fixture',store)
    def stream(*args):
        path=plan_path(e);path.write_text('{}',encoding='utf-8')
        yield {'type':'item.completed','item':{'type':'agent_message','text':'실행을 인계합니다.'}}
    def bind(executor,path):
        executor.record.update(mode='scene_edit',context={'project_id':PROJECT,'scene_number':24},receipt={'draft_revision':'r'})
        executor.task.update(mode='scene_edit',context=executor.record['context'],receipt=executor.record['receipt'])
        return True
    runs=[]
    def run(*args):
        runs.append(args)
        assert not e._running
        e.phase(row['id'],'completed','실제 작업 결과 검증 완료')
    monkeypatch.setattr(e,'prepare_question_context',lambda:{'contract':'ai_chat_knowledge/v1'})
    monkeypatch.setattr(e,'stream',stream)
    monkeypatch.setattr('worker.codex_chat_dispatch.bind_scene_command',bind)
    monkeypatch.setattr(e,'run',run)
    e.execute()
    assert len(runs)==1 and runs[0][1]['scene_number']==24
    assert runs[0][4]==row['id'] and runs[0][5]==row['attempt']
    assert not any(p['p_state']=='completed' and p['p_reply']=='실행을 인계합니다.' for p in store.publications)

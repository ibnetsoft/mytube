import copy
import json
from pathlib import Path
import pytest
from worker.chat_desktop_sync import authorize,synchronize,private_root,visible_excerpt,ALLOWED,HistoryReader

OWNER='owner@example.invalid';THREAD='authorized-air-thread'


class Reader:
    root=None;calls=[];turns=[];fail=False
    def __init__(self,root):self.root=Path(root)
    def __enter__(self):return self
    def __exit__(self,*args):pass
    def call(self,method,params):
        assert method in ALLOWED
        self.calls.append((method,copy.deepcopy(params)))
        assert params['threadId']==THREAD
        if self.fail:raise RuntimeError('offline')
        if method=='thread/read':return {'thread':{'id':THREAD,'cwd':str(self.root)}}
        return {'data':copy.deepcopy(self.turns)}


@pytest.fixture(autouse=True)
def reset():
    Reader.calls=[];Reader.turns=[];Reader.fail=False


def turn(identity,status='completed',start=10,text='에어스튜디오 씬 수정은 자연어로 처리합니다.'):
    return {'id':identity,'status':status,'startedAt':start,'completedAt':start+1,'items':[
        {'type':'userMessage','content':[{'type':'text','text':'에어스튜디오 채팅 기능 바꿔줘'}]},
        {'type':'agentMessage','phase':'final_answer','text':text},
        {'type':'commandExecution','aggregatedOutput':'SECRET TOOL OUTPUT'},
        {'type':'reasoning','text':'PRIVATE REASONING'}]}


def bind(root):
    Reader.turns=[turn('consent',status='inProgress')]
    authorize(root,OWNER,THREAD,'consent',Reader)


def test_new_completed_turns_are_automatically_added_without_manual_export(tmp_path):
    bind(tmp_path);Reader.turns=[turn('consent'),turn('future',start=20,text='에어스튜디오 음향 지침을 적용했습니다.')]
    first=synchronize(tmp_path,OWNER,Reader)
    assert [t['turn_id'] for t in first['turns']]==['consent','future']
    Reader.turns=[turn('later',start=30,text='대사 간격은 약 0.17초입니다.')]
    second=synchronize(tmp_path,OWNER,Reader)
    assert len(second['turns'])==3
    assert 'SECRET TOOL OUTPUT' not in json.dumps(second) and 'PRIVATE REASONING' not in json.dumps(second)
    assert not any(method in ('thread/list','thread/resume','turn/start') for method,_ in Reader.calls)


def test_incomplete_and_preconsent_turns_are_not_shared(tmp_path):
    bind(tmp_path);Reader.turns=[turn('old',start=9),turn('active',status='inProgress',start=20),turn('failed',status='failed',start=30)]
    assert not synchronize(tmp_path,OWNER,Reader)['turns']


def test_owner_and_workspace_are_checked_before_history_read(tmp_path):
    bind(tmp_path);Reader.calls=[]
    assert not synchronize(tmp_path,'other@example.invalid',Reader)['enabled'] and not Reader.calls
    binding=private_root(tmp_path,OWNER)/'desktop-binding.json';data=json.loads(binding.read_text())
    data['workspace']=str(tmp_path/'another-project');binding.write_text(json.dumps(data))
    assert not synchronize(tmp_path,OWNER,Reader)['enabled'] and not Reader.calls


def test_private_offtopic_reasoning_and_commentary_are_excluded():
    assert not visible_excerpt({'type':'agentMessage','phase':'commentary','text':'에어스튜디오 확인 중'})
    assert not visible_excerpt({'type':'userMessage','content':[{'type':'text','text':'에어스튜디오 말고 개인 질문을 할게요.'}]})
    assert not visible_excerpt({'type':'agentMessage','phase':'final_answer','text':'오늘의 개인 일정입니다.'})
    assert not visible_excerpt({'type':'reasoning','text':'씬 private'})
    assert not visible_excerpt({'type':'userMessage','content':[{'type':'text','text':'# AGENTS.md instructions\n<environment_context>private</environment_context>'}]})


def test_history_outage_preserves_last_confirmed_copy(tmp_path):
    bind(tmp_path);Reader.turns=[turn('ok')];synchronize(tmp_path,OWNER,Reader)
    Reader.fail=True;result=synchronize(tmp_path,OWNER,Reader)
    assert result['stale'] and result['turns'][0]['turn_id']=='ok' and result['warning']


def test_file_mentions_share_only_actual_request_and_redact_contacts():
    result=visible_excerpt({'type':'userMessage','content':[{'type':'text','text':'## Files mentioned\nprivate.png\n## My request:\n에어스튜디오 채팅창에 안내를 추가해줘.\n\n연락처 someone@example.invalid'}]})
    assert 'private.png' not in result['text'] and 'someone@example.invalid' not in result['text']


def test_client_cannot_start_or_resume_any_chat():
    client=HistoryReader('.')
    with pytest.raises(ValueError):client.call('turn/start',{})


def test_related_verification_paragraph_survives_without_copying_personal_asides():
    item={'type':'agentMessage','phase':'final_answer','text':'에어스튜디오 자동 공유를 적용했습니다.\n\n운영 반영을 완료했고 실제 웹 원문 조회와 59개 검사를 통과했습니다.\n\n오늘 저녁은 파스타를 먹을 예정입니다.'}
    result=visible_excerpt(item)
    assert '59개 검사' in result['text'] and '운영 반영' in result['text']
    assert '파스타' not in result['text']
    assert not visible_excerpt({'type':'agentMessage','phase':'final_answer','text':'59개 검사를 통과했습니다.'})

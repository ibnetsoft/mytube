import copy
import json
from worker.codex_chat_knowledge import collect_context,knowledge_prompt,memory_path,save_shared_notes,terms
from worker.codex_local_chat import LocalChat

OWNER='owner@example.invalid'
ROW={'id':'request','owner_email':OWNER,'message':'파천무혼 몰라?','created_at':'2026-12-11T12:41:22Z','context':None}


class Store:
    def __init__(self):
        self.calls=[]
        self.projects=[{'id':'pacheon','title':'파천무혼 2화','status':'review_requested','owner':OWNER,
            'script':'서진이 도겸을 구하고 무혼석의 힘을 깨닫는다.','main_character':{'name':'서진'},'supporting_characters':[{'name':'도겸'}]},
            {'id':'other','title':'전혀 다른 작품','status':'claimed','owner':OWNER,'script':'다른 원문'},
            {'id':'secret','title':'파천무혼 다른 계정','owner':'stranger@example.invalid','script':'PRIVATE SOURCE'}]
        self.history=[{'seq':1,'role':'user','text':'파천무혼 이야기 해 줘','request_id':'previous'},
                      {'seq':2,'role':'assistant','text':'앞선 답변은 원문으로 다시 검증해야 한다.','request_id':'previous'}]

    def request(self,method,table,*,params):
        assert method=='GET'
        self.calls.append((table,copy.deepcopy(params)))
        if table=='std_ai_chat_messages':
            assert params['owner_email']=='eq.'+OWNER and params['created_at']=='lt.'+ROW['created_at']
            return list(reversed(self.history)),None
        if table=='std_projects':
            assert params['employee_email']=='eq.'+OWNER
            rows=[p for p in self.projects if p['owner']==OWNER]
            if 'id' in params:rows=[p for p in rows if params['id']=='eq.'+p['id']]
            if 'title' in params:rows=[p for p in rows if params['title'][7:-1] in p['title']]
            return [{k:v for k,v in p.items() if k!='owner'} for p in rows],None
        if table=='std_project_scenes':return [{'scene_number':2,'scene_text':'해당 씬 원문'}],None
        raise AssertionError(table)


def test_unselected_question_gets_actual_named_project_and_previous_messages(tmp_path):
    store=Store();bundle=collect_context(store,ROW,tmp_path)
    assert bundle['application_scope']=='air_studio'
    assert [p['id'] for p in bundle['projects']]==['pacheon']
    assert '서진' in bundle['projects'][0]['script'] and '도겸' in bundle['projects'][0]['supporting_characters']
    assert [m['seq'] for m in bundle['history']]==[1,2]
    assert 'PRIVATE SOURCE' not in json.dumps(bundle,ensure_ascii=False)
    for table,params in store.calls:
        assert int(params['limit'])<=40
        if table=='std_projects':assert params['select']!='*' and 'project_payload,' not in params['select']


def test_explicit_name_overrides_unrelated_editor_and_scene_is_bounded(tmp_path):
    row={**ROW,'message':'파천무혼 2씬 내용 알려줘','context':{'project_id':'other','scene_number':99}}
    store=Store();bundle=collect_context(store,row,tmp_path)
    assert bundle['projects'][0]['id']=='pacheon'
    assert any(t=='std_project_scenes' and p['project_id']=='eq.pacheon' and p['scene_number']=='eq.2' for t,p in store.calls)


def test_fresh_cli_followup_uses_web_history(tmp_path):
    bundle=collect_context(Store(),{**ROW,'message':'그 주인공 이름은?'},tmp_path)
    assert bundle['projects'][0]['id']=='pacheon'
    assert '서진' in knowledge_prompt(bundle)


def test_other_owner_context_never_yields_details(tmp_path):
    bundle=collect_context(Store(),{**ROW,'message':'상태 질문','context':{'project_id':'secret'}},tmp_path)
    assert not bundle['projects'] and 'PRIVATE SOURCE' not in json.dumps(bundle)


def test_owner_and_application_scoped_desktop_export(tmp_path):
    save_shared_notes(tmp_path,OWNER,['에어스튜디오 렌더까지 허용'],'air-studio-thread')
    bundle=collect_context(Store(),ROW,tmp_path)
    assert bundle['desktop_notes']['notes']==['에어스튜디오 렌더까지 허용']
    path=memory_path(tmp_path,OWNER);memory=json.loads(path.read_text(encoding='utf-8'))
    memory['owner_email']='stranger@example.invalid';path.write_text(json.dumps(memory),encoding='utf-8')
    assert not collect_context(Store(),ROW,tmp_path)['desktop_notes']
    memory['owner_email']=OWNER;memory['application_scope']='another_project';path.write_text(json.dumps(memory),encoding='utf-8')
    assert not collect_context(Store(),ROW,tmp_path)['desktop_notes']


def test_unrelated_local_files_and_personal_chats_are_never_scanned(tmp_path):
    (tmp_path/'.env').write_text('SECRET_TOKEN=private',encoding='utf-8')
    (tmp_path/'personal-chat.json').write_text('PERSONAL CHAT',encoding='utf-8')
    prompt=knowledge_prompt(collect_context(Store(),ROW,tmp_path))
    assert 'SECRET_TOKEN' not in prompt and 'PERSONAL CHAT' not in prompt


def test_failed_lookup_is_a_warning_and_does_not_erase_other_evidence(tmp_path):
    store=Store();request=store.request
    def broken(method,table,**kwargs):
        if table=='std_ai_chat_messages':raise RuntimeError('credential must not leak')
        return request(method,table,**kwargs)
    store.request=broken;bundle=collect_context(store,ROW,tmp_path)
    assert bundle['warnings'] and '서진' in knowledge_prompt(bundle)
    assert 'credential must not leak' not in knowledge_prompt(bundle)


def test_large_sources_are_explicitly_truncated(tmp_path):
    store=Store();store.projects[0]['script']='원문'*20000
    bundle=collect_context(store,ROW,tmp_path)
    assert len(bundle['projects'][0]['script'])<12500 and '이하 생략' in bundle['projects'][0]['script']


def test_no_editor_still_receives_common_execution_and_target_rules():
    prompt=LocalChat.request_prompt('파천무혼 몰라?')
    assert '[현재 웹 선택 정보]' in prompt and 'null' in prompt
    assert '질문에는 답하고 실행 지시는' in prompt


def test_korean_particles_and_episode_ordinals_do_not_break_title_search():
    assert '파천무혼' in terms('파천무혼이 어떤 작품이야? 2화 85씬')
    assert '2화' not in terms('파천무혼 2화')


def test_operational_guides_and_local_changes_require_the_owner_binding(tmp_path,monkeypatch):
    from worker import chat_desktop_sync
    docs=tmp_path/'docs';docs.mkdir();(docs/'SCENE_SOUND_DIRECTING_GUIDE.md').write_text('# 음향 지침\nOWNER OPERATING GUIDANCE',encoding='utf-8')
    row={**ROW,'message':'음향 지침'}
    blocked=collect_context(Store(),row,tmp_path)
    assert not blocked['document_catalog'] and not blocked['repository_changes']
    monkeypatch.setattr(chat_desktop_sync,'synchronize',lambda *args:{'enabled':True,'turns':[]})
    allowed=collect_context(Store(),row,tmp_path)
    assert any('OWNER OPERATING GUIDANCE' in s['text'] for s in allowed['guidance'])

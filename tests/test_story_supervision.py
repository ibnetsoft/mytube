import copy,json,uuid
from pathlib import Path
import pytest
from worker import story_animation_guidance as guidance
from worker import story_supervision_worker as worker
from worker import local_media_supervisor as media

@pytest.mark.parametrize('answer',[True, False])
def test_renew_retries_interruption_but_never_refusal(answer):
    from unittest.mock import Mock
    store,stop=Mock(),Mock()
    stop.is_set.return_value=stop.wait.return_value=False
    body={'p_id':'job','p_lease':'lease'}
    error=worker.StoreUnavailable()
    error.__cause__=worker.requests.Timeout()
    store.request.side_effect=[error,(answer,None)]
    assert worker.renew_supervision(store,body,stop) is answer
    assert store.request.call_count==2
    assert all(call.args==('POST','rpc/std_story_supervision_renew') and call.kwargs['body']==body and call.kwargs['timeout']==(4,6) for call in store.request.call_args_list)
    stop.wait.assert_called_once_with(1)

@pytest.mark.parametrize('status,attempts',[(403,1),(503,5)])
def test_renew_fails_closed(status,attempts):
    from unittest.mock import Mock
    store,stop=Mock(),Mock()
    stop.is_set.return_value=stop.wait.return_value=False
    error=worker.StoreUnavailable()
    error.__cause__=worker.requests.HTTPError(response=Mock(status_code=status))
    store.request.side_effect=error
    with pytest.raises(worker.StoreUnavailable):
        worker.renew_supervision(store,{'p_id':'job'},stop)
    assert store.request.call_count==attempts

def test_renew_stops_during_backoff():
    from unittest.mock import Mock
    store,stop=Mock(),Mock()
    stop.is_set.return_value=False
    stop.wait.return_value=True
    error=worker.StoreUnavailable()
    error.__cause__=worker.requests.ConnectionError()
    store.request.side_effect=error
    assert not worker.renew_supervision(store,{'p_id':'job'},stop)
    assert store.request.call_count==1

def test_prior_artwork_is_job_scoped_and_byte_exact(tmp_path,monkeypatch):
    job=tmp_path/'job'
    job.mkdir()
    monkeypatch.setenv('CODEX_HOME',str(tmp_path))
    thread=str(uuid.uuid4())
    for name in (thread,str(uuid.uuid4())):
        root=tmp_path/'generated_images'/name
        root.mkdir(parents=True)
        (root/'source.png').write_bytes(name.encode())
        (job/(name+'.png')).write_bytes(name.encode())
    (job/'preview.png').write_bytes(b'edited')
    (job/'codex-events.jsonl').write_text(json.dumps(dict(type='thread.started',thread_id=thread))+'\n{"type":"thread.started"',encoding='utf8')
    candidate,=worker.prior_artwork(job)
    assert candidate['native_thread_id']==thread
    assert Path(candidate['path']).name==thread+'.png'

def test_profile_duration_and_roster():
    value={'characters':[{'name':'Fixture','gender':'unknown','role':'fixture','character_design':'distinct test design'}],
           'scenes':[{'target_duration_seconds':30},{'target_duration_seconds':30}]}
    guidance.validate(value,{'script_style':guidance.STYLE,'duration_minutes':1})
    value['scenes'][0]['target_duration_seconds']=31
    with pytest.raises(ValueError):guidance.validate(value,{'script_style':guidance.STYLE,'duration_minutes':1})

def test_new_role_is_serialized():
    supervisor=media.Supervisor()
    assert supervisor.choose(['story_supervision'])=='story_supervision'
    assert media.role_command('story_supervision')[-2:]==[str(media.ROOT/'worker/story_supervision_worker.py'),'--once']

def test_native_provenance_and_alpha_are_required(tmp_path,monkeypatch):
    from PIL import Image
    from worker import codex_chat_images
    calls=[]
    def provenance(thread,checksum):
        calls.append(checksum)
        if thread!='native-fixture':raise ValueError('missing actual native event')
        return {'native_event_id':'technical-fixture-only'}
    monkeypatch.setattr(codex_chat_images,'verify_native_generation',provenance)
    image=tmp_path/'pose.png';Image.new('RGBA',(64,64),(1,2,3,255)).save(image)
    asset={'id':str(uuid.uuid4()),'path':str(image),'role':'pose','review_notes':'Technical fixture only','native_thread_id':'native-fixture'}
    value={'quality_notes':[],'assets':[asset]}
    with pytest.raises(ValueError,match='배경 픽셀'):worker.validate_local(value,{'kind':'artwork'},tmp_path,'native-fixture')
    assert calls
    asset['native_thread_id']='invented'
    with pytest.raises(ValueError,match='native event'):worker.validate_local(value,{'kind':'artwork'},tmp_path,None)
    outside=tmp_path.parent/'outside.png';asset['path']=str(outside)
    with pytest.raises(ValueError,match='범위'):worker.validate_local(value,{'kind':'artwork'},tmp_path,None)

def test_cancellation_stops_only_owned_audio():
    import time
    from worker.story_audio_review import cancellable_request
    from worker.codex_chat_process import ChatCancelled
    class Owner:
        stopped=False
        def stop(self):self.stopped=True;return True
    owner=Owner()
    def cancel():raise ChatCancelled()
    with pytest.raises(ChatCancelled):cancellable_request(lambda:time.sleep(.1),cancel,owner)
    assert owner.stopped

@pytest.mark.parametrize('error,confirmed',[(2,True),(5,False)])
def test_recovery_distinguishes_absent_windows_job_from_access_denied(tmp_path,monkeypatch,error,confirmed):
    from types import SimpleNamespace
    class Store:
        saved=None
        def request(self,method,table,**kw):
            if method=='GET':return [{'id':'c11758b7-8c4c-40e2-918b-36a94af9c424','lease_token':'fixture','process_name':'owned-fixture'}],1
            self.saved=kw['body'];return True,None
    class Owner:
        handle=None
        c=SimpleNamespace(get_last_error=lambda:error)
        def __init__(self,**kw):pass
        def stop(self):return False
        def close(self):pass
    monkeypatch.setattr(worker,'OwnedExecution',Owner)
    monkeypatch.setattr(worker,'os',SimpleNamespace(name='nt',getenv=lambda key: None))
    store=Store();worker.recover(store,tmp_path,'fixture-worker')
    assert store.saved['p_stopped'] is confirmed


def test_music_opt_out_preserves_effects():
    payload={'settings':{'script':{'notes':'효과음 사용. 배경음악 없음. 음악 프롬프트 없음.'}}}
    result=worker.validate_local({'music':{'prompt':'ignored'},'sfx':[{'id':'wind'}],'quality_notes':[]},
                                {'kind':'sound','input':payload},None,None)
    assert result['music'] is None and result['sfx']==[{'id':'wind'}]


def test_reuse_in_progress_directory(tmp_path,monkeypatch):
    import os
    from types import SimpleNamespace
    job='c11758b7-8c4c-40e2-918b-36a94af9c424'
    monkeypatch.setenv('LOCALAPPDATA',str(tmp_path/'local'))
    monkeypatch.setattr(worker,'os',SimpleNamespace(name='nt',getenv=os.getenv,environ=os.environ))
    isolated=worker.task_directory(tmp_path,job)
    assert isolated==tmp_path/'local/AIRStudio/AIRWorker/state/story-execution'/job
    old=tmp_path/'output/story-supervision'/job
    old.mkdir(parents=True)
    (old/'input.json').write_text('{}')
    assert worker.task_directory(tmp_path,job)==old


def test_sound_cue_window_uses_selected_recording_even_without_speech():
    from worker.story_supervision_sound import cue_window
    source=dict(scenes=[dict(scene_number=n) for n in [1,2,3]],
                subtitles=[dict(scene_number=1,text='테스트',start_num=1,end_num=2,id='a')],
                recordings=[dict(metadata=dict(scene_timing_starts=[0,6,13],duration_seconds=20))])
    cue=dict(scene_number=2,anchor='scene_start',subtitle_index=None,offset_seconds=2.25)
    assert cue_window(cue,source)==(8.25,13,dict(anchor='scene_start',offset_seconds=2.25))
    assert cue_window(dict(cue,scene_number=3),source)[:2]==(15.25,20)
    assert cue_window(dict(scene_number=1,subtitle_index=0,offset_seconds=2),source)[:2]==(3,6)
    for invalid in [dict(cue,offset_seconds=7),dict(cue,subtitle_index=0),dict(cue,anchor=None),
                    dict(cue,offset_seconds=float('nan')),dict(cue,scene_number=0)]:
        with pytest.raises(ValueError):cue_window(invalid,source)
    with pytest.raises(ValueError):cue_window(cue,dict(source,recordings=[]))


def test_match_reviewed_bytes_once_per_job_keep_pose_bindings(tmp_path,monkeypatch):
    path=tmp_path/'patch.png'
    path.write_bytes(b'technical fixture')
    calls=[]
    def upload(p,job,mime,fresh):
        calls.append(p)
        return {'sha256':worker.sha(p),'gcs_path':'test'}
    monkeypatch.setattr(worker,'upload',upload)
    assets=[dict(path=str(path),sha256=worker.sha(path),id=str(uuid.uuid4()),
                 role='mouth_closed',pose_asset_id=str(uuid.uuid4()),review_notes='fixture') for _ in range(2)]
    job={'input':{'project_id':'test'}}
    data=dict(assets=assets,draft={},quality_notes=[])
    result=worker.artwork_result(data,job,lambda:None)
    assert calls==[path]
    assert [a['metadata']['pose_asset_id'] for a in result['assets']]==[a['pose_asset_id'] for a in assets]
    path.write_bytes(b'changed')
    with pytest.raises(ValueError):worker.artwork_result(data,job,lambda:None)
    assert calls==[path]


def test_pose_boundary_check_distinguishes_thread_from_cut_cloth():
    from PIL import Image
    alpha=Image.new('L',(64,200),0)
    alpha.paste(255,(63,50,64,52))
    alpha.paste(25,(0,0,1,200))
    assert worker.pose_edge_risks(alpha)=={}
    alpha.paste(255,(0,10,1,32))
    alpha.paste(255,(63,110,64,141))
    assert worker.pose_edge_risks(alpha)=={'left':22,'right':31}

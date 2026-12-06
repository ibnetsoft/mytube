import copy
import pytest
from worker.codex_chat_versions import comparison, select_version, cached_video

BEFORE='11111111-1111-4111-a111-111111111111'
AFTER='22222222-2222-4222-a222-222222222222'
PROJECT='33333333-3333-4333-a333-333333333333'
REQUEST='44444444-4444-4444-a444-444444444444'


class Store:
    def __init__(self):
        self.row={'id':'scene','updated_at':'2026-12-06T01:00:00Z','metadata':{
            'video_asset_id':AFTER,'video_url':'after-url','director_visual_preview':{'asset_id':AFTER,'sha256':'b'*64},
            'scene_ae_draft':{'revision':'user-edit','direction':'keep this'},'audio':{'approved':True},
            'clock':[1,2,3],'scene_video_version_history':[{'previous':'keep'}]}}
        self.assets={BEFORE:{'id':BEFORE,'status':'uploaded','metadata':{'sha256':'a'*64,'gcs_bucket':'fixture','gcs_path':'before.mp4'}},
                     AFTER:{'id':AFTER,'status':'uploaded','metadata':{'sha256':'b'*64,'gcs_bucket':'fixture','gcs_path':'after.mp4',
                                'ai_chat_request_id':REQUEST,'source_prior_sha256':'a'*64}}}
        self.conflict=False;self.writes=[]
    def request(self,method,table,*,params,body=None,prefer=None):
        assert params['project_id']=='eq.'+PROJECT
        if table=='std_project_assets':
            assert params['scene_number']=='eq.7' and params['asset_type']=='eq.video' and params['limit']=='1'
            row=self.assets.get(params['id'][3:]);return ([copy.deepcopy(row)] if row else []),1
        assert table=='std_project_scenes'
        if method=='GET':
            assert params['scene_number']=='eq.7' and params['limit']=='1'
            return [copy.deepcopy(self.row)],1
        assert method=='PATCH' and params['updated_at']=='eq.'+self.row['updated_at']
        assert params['metadata->>video_asset_id']=='eq.'+self.row['metadata']['video_asset_id']
        if self.conflict: return [],0
        self.writes.append(copy.deepcopy(body));self.row.update(copy.deepcopy(body));return [self.row],1


@pytest.fixture
def fixture():
    return Store(),{'id':REQUEST,'state':'completed','result':{'asset_id':AFTER,'sha256':'b'*64},
                    'context':{'project_id':PROJECT,'scene_number':7},'_baseline':{'asset_id':BEFORE,'sha256':'a'*64}}


def test_restore_and_reapply_only_media_with_readback_and_preserved_history(fixture):
    store,task=fixture;original=copy.deepcopy(store.row['metadata'])
    initial=comparison(store,task);assert initial['selected']=='after' and initial['can_restore']
    restored=select_version(store,task,'before',initial['revision'])
    assert restored['selected']=='before' and restored['can_reapply'] and not restored['can_restore']
    for key in ['scene_ae_draft','audio','clock']: assert store.row['metadata'][key]==original[key]
    assert len(store.row['metadata']['scene_video_version_history'])==2
    assert len(store.assets)==2 and store.assets[AFTER]['status']=='uploaded'
    assert select_version(store,task,'before',initial['revision'])['selected']=='before'
    assert len(store.writes)==1  # Lost response / duplicate click cannot duplicate a write.
    reapplied=select_version(store,task,'after',restored['revision'])
    assert reapplied['selected']=='after' and len(store.writes)==2


def test_stale_comparison_and_concurrent_write_do_not_overwrite_web_edits(fixture):
    store,task=fixture;before=copy.deepcopy(store.row)
    with pytest.raises(ValueError,match='비교 후 씬이 변경'):select_version(store,task,'before','old-revision')
    store.conflict=True
    with pytest.raises(ValueError,match='다른 편집이 먼저'):select_version(store,task,'before',store.row['updated_at'])
    assert store.row==before and not store.writes


def test_other_selected_video_and_unrelated_source_cannot_be_replaced(fixture):
    store,task=fixture
    store.row['metadata']['video_asset_id']='other'
    assert comparison(store,task)['selected']=='other'
    with pytest.raises(ValueError,match='다른 작업'):select_version(store,task,'before',store.row['updated_at'])
    store.row['metadata']['video_asset_id']=BEFORE
    store.row['metadata']['director_visual_preview']={'asset_id':BEFORE,'sha256':'a'*64}
    assert not comparison(store,task)['can_reapply']
    with pytest.raises(ValueError,match='이 요청에서 되돌린'):select_version(store,task,'after',store.row['updated_at'])
    assert not store.writes


def test_inconsistent_preview_cannot_claim_or_replace_selected_media(fixture):
    store,task=fixture
    store.row['metadata']['director_visual_preview']['sha256']='c'*64
    assert comparison(store,task)['selected']=='other'
    with pytest.raises(ValueError,match='다른 작업'):select_version(store,task,'before',store.row['updated_at'])
    assert not store.writes


def test_missing_or_changed_source_and_result_are_not_comparable(fixture):
    store,task=fixture
    task['_baseline']['sha256']='c'*64
    with pytest.raises(ValueError,match='수정 전 영상'):comparison(store,task)
    task['_baseline']['sha256']='a'*64
    store.assets[AFTER]['metadata']['ai_chat_request_id']='other'
    with pytest.raises(ValueError,match='요청의 연결'):comparison(store,task)
    store.assets[AFTER]['metadata']['ai_chat_request_id']=REQUEST
    task['_baseline']['asset_id']=None
    with pytest.raises(ValueError,match='기록되지 않은'):comparison(store,task)


def test_before_download_checks_actual_bytes_and_reuses_only_matching_cache(fixture,tmp_path,monkeypatch):
    import hashlib
    import requests
    import worker.gcs_media_storage as storage
    store,task=fixture;content=b'actual fixture bytes';sha=hashlib.sha256(content).hexdigest()
    store.assets[BEFORE]['metadata']['sha256']=sha;store.assets[AFTER]['metadata']['source_prior_sha256']=sha;task['_baseline']['sha256']=sha
    class Credentials:token='fixture-token'
    monkeypatch.setattr(storage,'_gcs_credentials',lambda:(Credentials(),None))
    calls=[]
    class Response:
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def raise_for_status(self):pass
        def iter_content(self,*args):yield content
    monkeypatch.setattr(requests,'get',lambda *a,**k:(calls.append(a) or Response()))
    path=cached_video(store,task,tmp_path)
    assert path.read_bytes()==content
    assert cached_video(store,task,tmp_path)==path and len(calls)==1
    path.write_bytes(b'changed')
    assert cached_video(store,task,tmp_path).read_bytes()==content and len(calls)==2
    content=b'wrong remote bytes';path.unlink()
    with pytest.raises(ValueError,match='실제 파일 SHA'):cached_video(store,task,tmp_path)
    assert not path.exists()


def test_local_selection_rejects_old_attempt_and_active_work_then_persists(fixture,tmp_path,monkeypatch):
    from worker.codex_local_chat import LocalChat
    import worker.script_worker_store as persistence
    import imageio_ffmpeg
    store,task=fixture
    class Pool:
        def submit(self,*args):pass
    chat=LocalChat(tmp_path,tmp_path,Pool());chat.data['tasks'][REQUEST]={**task,'attempt':2,'created_at':1,'updated_at':2}
    monkeypatch.setattr(chat,'version_media_path',lambda *args:tmp_path/'verified.mp4')
    monkeypatch.setattr(imageio_ffmpeg,'count_frames_and_secs',lambda path:(24,1))
    monkeypatch.setattr(persistence,'ScriptStore',lambda:store)
    with pytest.raises(ValueError,match='회차가 바뀌'):chat.select_version(REQUEST,1,'before',store.row['updated_at'])
    chat.data['state']='running'
    with pytest.raises(ValueError,match='진행 중인 작업'):chat.select_version(REQUEST,2,'before',store.row['updated_at'])
    assert not store.writes
    chat.data['state']='idle'
    result=chat.select_version(REQUEST,2,'before',store.row['updated_at'])
    assert result['selected']=='before'
    restored=LocalChat(tmp_path,tmp_path,Pool()).snapshot()['tasks'][REQUEST]
    assert restored['state']=='completed' and restored['video_selection']['selected']=='before'
    assert restored['timeline'][-1]['detail']=='이전 영상 복원 확인'

import copy
import hashlib
import json
from pathlib import Path

import cv2
import numpy as np
import pytest
from PIL import Image, ImageDraw

from worker.scene_mouth_patch import digest,load,preview,render,Compositor,NAMES
from worker.scene_local_finish import prepare
from worker.scene_repair_prepare import stage


@pytest.fixture
def recipe(tmp_path):
    """Small synthetic fixture; never represented as production visual review."""
    import imageio_ffmpeg,subprocess
    raw=tmp_path/'source.mp4'
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),'-y','-v','error','-f','lavfi','-i','color=c=pink:s=64x48:r=24','-frames:v','12','-an','-c:v','libx264',str(raw)],check=True)
    Image.new('RGB',(64,48),'pink').save(tmp_path/'art.png')
    Image.new('RGB',(64,48),'pink').save(tmp_path/'clean.png')
    mask=Image.new('L',(64,48));ImageDraw.Draw(mask).ellipse((19,18,29,26),fill=255);mask.save(tmp_path/'mask.png')
    tracks=[{'frame':i,'matrix':[[1,0,0],[0,1,0]],'median_error':0} for i in range(12)]
    (tmp_path/'tracks.json').write_text(json.dumps(tracks))
    weights=[[1,0,0,0,0,0,0]]+[[0,.5,.5,0,0,0,0]]*9+[[1,0,0,0,0,0,0]]*3
    (tmp_path/'visemes.json').write_text(json.dumps([{'id':'M1','weights':weights,'recording_master_sha256':'a'*64}]))
    def entry(n):return {'file':str(tmp_path/n),'sha256':digest(tmp_path/n)}
    value={'contract':'scene_mouth_patch/v1','video':entry('source.mp4'),'artwork':entry('art.png'),
        'clean_plate':entry('clean.png'),'mask':entry('mask.png'),'tracking':entry('tracks.json'),'visemes':entry('visemes.json'),
        'mouth_id':'M1','recording_sha256':'a'*64,'clock':{'frames':12,'fps':24,'width':64,'height':48},
        'crop':[17,16,32,30],'contours':{k:[[20,21],[24,19],[28,21],[26,25],[22,25]] for k in NAMES},
        'preserve_tail_frames':2,'source_review':{'artwork_sha256':digest(tmp_path/'art.png'),'notes':'Synthetic fixture, not production review.'}}
    path=tmp_path/'plan.json';path.write_text(json.dumps(value));return path,value


def test_real_decode_fixed_clock_preservation_and_cached_reuse(recipe):
    path,value=recipe;before=preview(path);plan,tracks,weights,_=load(path)
    engine=Compositor(plan,tracks,weights);frame=np.full((48,64,3),175,dtype=np.uint8)
    changed,region=engine.frame(frame,3);alpha=np.zeros(frame.shape[:2]);x,y,x2,y2=region['bounds'];alpha[y:y2,x:x2]=region['alpha']
    assert np.array_equal(changed[alpha==0],frame[alpha==0])
    assert np.array_equal(engine.frame(frame,10)[0],frame)
    first=render(path,before['preview_sha256']);c=cv2.VideoCapture(first['file']);n=0
    while c.read()[0]:n+=1
    assert n==12 and c.get(cv2.CAP_PROP_FPS)==24;c.release()
    stamp=Path(first['file']).stat().st_mtime_ns
    second=render(path,before['preview_sha256'])
    assert second['reused'] and second['sha256']==first['sha256'] and Path(first['file']).stat().st_mtime_ns==stamp


def test_preview_invalidated_after_geometry_or_source_change(recipe):
    path,value=recipe;pre=preview(path);value['contours']['A'][0][0]+=1;path.write_text(json.dumps(value))
    with pytest.raises(ValueError,match='preview'):render(path,pre['preview_sha256'])
    Path(value['artwork']['file']).write_bytes(b'changed')
    with pytest.raises(ValueError,match='Changed input'):load(path)


def test_uncertain_tracks_and_large_background_mask_rejected(recipe):
    path,value=recipe;p=Path(value['tracking']['file']);tracks=json.loads(p.read_text());tracks[4]['median_error']=5;p.write_text(json.dumps(tracks));value['tracking']['sha256']=digest(p);path.write_text(json.dumps(value))
    with pytest.raises(ValueError,match='tracking'):load(path)
    tracks[4]['median_error']=0;p.write_text(json.dumps(tracks));value['tracking']['sha256']=digest(p)
    Image.new('L',(64,48),255).save(value['mask']['file']);value['mask']['sha256']=digest(value['mask']['file']);path.write_text(json.dumps(value))
    plan,tracks,weights,_=load(path)
    with pytest.raises(ValueError,match='scenery'):Compositor(plan,tracks,weights)


def test_handoff_bound_to_baseline_clock_review_and_attempt_folder(recipe):
    path,value=recipe;pre=preview(path);result=render(path,pre['preview_sha256']);directory=path.parent
    record={'id':'request','attempt':1,'attempt_id':'attempt','lease_token':'private','owner_email':'fixture@example.invalid','context':{'project_id':'project','scene_number':4},'receipt':{'draft_revision':'revision'}}
    baseline={'asset_id':'old','sha256':value['video']['sha256'],'preview':{'source_image_sha256':'source-image'}}
    handoff={'contract':'scene_local_finish/v1','project_id':'project','scene_number':4,'direction_revision':'revision','source_prior_asset_id':'old','source_prior_sha256':baseline['sha256'],'source_image_sha256':'source-image','clock':result['clock'],'render_plan':str(path),'render_receipt':str(directory/'mouth-patch-result.json'),'reviewed_sha256':result['sha256'],'review_notes':'Fixture output observation only.'}
    file=directory/'scene-local-finish-plan.json';file.write_text(json.dumps(handoff))
    frozen,receipt=prepare(directory,record,baseline)
    assert json.loads(frozen.read_text())['request']['lease_token']=='private'
    handoff['source_prior_sha256']='wrong';file.write_text(json.dumps(handoff))
    with pytest.raises(ValueError,match='binding changed'):prepare(directory,record,baseline)
    handoff['source_prior_sha256']=baseline['sha256'];handoff['reviewed_sha256']='wrong';file.write_text(json.dumps(handoff))
    with pytest.raises(ValueError,match='actual local output'):prepare(directory,record,baseline)
    handoff['render_receipt']=str(directory.parent/'other-attempt.json');file.write_text(json.dumps(handoff))
    with pytest.raises(ValueError,match='outside this attempt'):prepare(directory,record,baseline)


def test_prepare_context_reads_only_three_known_scenes_and_preserves_edits(tmp_path):
    task={'context':{'project_id':'p','scene_number':4},'receipt':{'draft_revision':'r'},'_baseline':{'asset_id':'a','sha256':'s'}}
    class Store:
        def request(self,method,table,params):
            assert method=='GET' and table=='std_project_scenes'
            assert params['project_id']=='eq.p' and params['scene_number']=='in.(3,4,5)' and params['limit']=='3'
            assert 'payload' not in params['select']
            return [{'scene_number':4,'metadata':{'scene_ae_draft':{'revision':self.revision},'video_asset_id':'a','director_visual_preview':{'sha256':'s'}}}],1
    store=Store();store.revision='r';assert stage(store,task,tmp_path).is_file()
    store.revision='new-edit'
    with pytest.raises(ValueError,match='지시가 변경'):stage(store,task,tmp_path)


def test_valid_shared_cache_avoids_download_and_credentials(tmp_path,monkeypatch):
    from worker.scene_repair_prepare import cache_sources
    from worker import gcs_media_storage
    cache=tmp_path/'shared';cache.mkdir();data=b'cached scene fixture';sha=hashlib.sha256(data).hexdigest();(cache/(sha+'.mp4')).write_bytes(data)
    context={'cache_root':str(cache),'scenes':[{'number':4,'video_asset_id':'asset','preview':{'sha256':sha,'gcs_bucket':'bucket','gcs_path':'object'}}]}
    p=tmp_path/'context.json';p.write_text(json.dumps(context))
    monkeypatch.setattr(gcs_media_storage,'_gcs_credentials',lambda:(_ for _ in ()).throw(AssertionError('Unnecessary credential/network call')))
    result=cache_sources(p);assert result[0]['reused'] and result[0]['sha256']==sha


def test_worker_finisher_writes_bound_manifest_after_owned_registration(recipe,monkeypatch):
    from worker.codex_cloud_chat import CloudExecutor as BaseExecutor
    from worker.unified_server.repair import RepairMixin
    class CloudExecutor(RepairMixin,BaseExecutor):pass
    from worker.codex_chat_result import manifest_path
    from datetime import datetime,timezone
    import threading
    path,value=recipe;pre=preview(path);result=render(path,pre['preview_sha256']);directory=path.parent
    row={'id':'request','created_at':datetime.now(timezone.utc).isoformat(),'attempt':1,'attempt_id':'attempt','lease_token':'lease','owner_email':'fixture@example.invalid','mode':'scene_edit','message':'fixture','context':{'project_id':'project','scene_number':4},'receipt':{'draft_revision':'revision'}}
    class Store:
        def request(self,*a,**k):return True,None
    ex=CloudExecutor(row,directory,'integrated-fixture',Store());ex.task['_baseline']={'asset_id':'old','sha256':value['video']['sha256'],'preview':{'source_image_sha256':'image'}}
    ex._execution.key=('request',1);ex._execution.event=threading.Event()
    (directory/'auth-web/lib').mkdir(parents=True);(directory/'auth-web/lib/stdAiChatServer.ts').touch()
    handoff={'contract':'scene_local_finish/v1','project_id':'project','scene_number':4,'direction_revision':'revision','source_prior_asset_id':'old','source_prior_sha256':value['video']['sha256'],'source_image_sha256':'image','clock':result['clock'],'render_plan':str(path),'render_receipt':str(directory/'mouth-patch-result.json'),'reviewed_sha256':result['sha256'],'review_notes':'Fixture reviewed locally, browser not verified.'}
    (directory/'scene-local-finish-plan.json').write_text(json.dumps(handoff))
    def stream(command,cwd):
        assert Path(command[1]).name=='flow_scene_register.cjs' and cwd==directory
        receipt=Path(command[3]);r=json.loads(receipt.read_text());r['registration']={'asset_id':'new','db_readback_verified':True};receipt.write_text(json.dumps(r));yield {}
    monkeypatch.setattr(ex,'stream_in_directory',stream)
    assert ex.finish_local_patch(directory)
    m=json.loads(manifest_path(ex.root,'request').read_text());assert m['attempt_id']=='attempt' and m['asset_id']=='new' and m['sha256']==result['sha256'] and not m['authenticated_playback_verified']
    ex.pool.shutdown()


def test_recipe_reuse_requires_exact_source_voice_story_and_unchanged_files(recipe,tmp_path):
    from worker.scene_repair_prepare import scene_fingerprint
    path,value=recipe;scene={'scene_number':4,'scene_text':'words','metadata':{'scene_ae_draft':{'revision':'r'},'video_asset_id':'asset','director_visual_preview':{'sha256':value['video']['sha256']},'approved_voice':'voice-one'}}
    task={'context':{'project_id':'p','scene_number':4},'receipt':{'draft_revision':'r'},'_baseline':{'asset_id':'asset','sha256':value['video']['sha256']}}
    class Store:
        def request(self,*a,**k):return [scene],1
    registry=tmp_path/'registry';(registry/'p').mkdir(parents=True)
    (registry/'p/4.json').write_text(json.dumps({'project_id':'p','scene_number':4,'video_sha256':value['video']['sha256'],'scene_fingerprint':scene_fingerprint(scene),'plan_file':str(path)}))
    get=lambda:json.loads(stage(Store(),task,tmp_path/'context',recipes_root=registry).read_text(encoding='utf-8'))
    assert get().get('matching_mouth_recipe')
    scene['metadata']['approved_voice']='voice-two';assert not get().get('matching_mouth_recipe')
    scene['metadata']['approved_voice']='voice-one';Path(value['mask']['file']).write_bytes(b'changed');assert not get().get('matching_mouth_recipe')


def test_shared_runtime_is_not_reported_ready_from_host_imports_alone(tmp_path):
    import sys
    runtime=tmp_path/'.runtime/scene-repair';runtime.mkdir(parents=True);requirements=tmp_path/'requirements-scene-repair.txt';requirements.write_text('fixture version')
    descriptor={'python':sys.executable,'requirements_sha256':digest(requirements),'versions':{'fixture':'only'}}
    (runtime/'runtime.json').write_text(json.dumps(descriptor))
    scene={'scene_number':4,'metadata':{'scene_ae_draft':{'revision':'r'}}}
    class Store:
        def request(self,*a,**k):return [scene],1
    task={'context':{'project_id':'p','scene_number':4},'receipt':{'draft_revision':'r'},'_baseline':{}}
    get=lambda:json.loads(stage(Store(),task,tmp_path/'context',runtime_root=runtime).read_text(encoding='utf-8'))
    assert get()['runtime_ready']
    requirements.write_text('new version');assert not get()['runtime_ready']


def test_image_only_scene_does_not_fail_local_preparation_or_claim_video(tmp_path):
    class Store:
        def request(self,*a,**k):return [{'scene_number':3,'metadata':None},{'scene_number':4,'metadata':{'scene_ae_draft':{'revision':'r'},'director_visual_preview':None}}],2
    task={'context':{'project_id':'p','scene_number':4},'receipt':{'draft_revision':'r'},'_baseline':{}}
    context=json.loads(stage(Store(),task,tmp_path).read_text(encoding='utf-8'))
    assert context['source_asset_id'] is None and context['source_sha256'] is None and not context.get('matching_mouth_recipe')

"""Isolated AIR Worker contract/recovery tests. Never use operational state."""
import concurrent.futures,json,os,sys,threading,zipfile,hashlib
from pathlib import Path
from unittest.mock import Mock
import pytest
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'worker'))
import air_motion_native as native

@pytest.fixture
def store(tmp_path,monkeypatch):
 monkeypatch.setattr(native,'runtime_errors',lambda:[])
 for k,v in {'AIRWORKER_HOME':tmp_path/'home','AIR_WORKER_LOG_DIR':tmp_path/'logs','AIR_WORKER_TEMP_DIR':tmp_path/'temp','AIR_WORKER_OUTPUT_DIR':tmp_path/'output','AIR_WORKER_SCRATCH_DIR':tmp_path/'scratch','AIR_MOTION_ISOLATED_TEST':'1','AIRWORKER_CENTRAL_SERVER_URL':'http://127.0.0.1:9','AIR_MOTION_TEST_INPUT_ROOT':tmp_path}.items():monkeypatch.setenv(k,str(v))
 import worker_config,job_store
 monkeypatch.setattr(job_store,'JOB_DB_PATH',tmp_path/'jobs.db');monkeypatch.setattr(job_store,'_local',threading.local());job_store.init_db();return job_store

def payload():return {'contract':'air_motion_job/v1','renderer':native.RENDERER,'project_id':'owned-project','plan_sha256':'a'*64,'bundle_sha256':'b'*64,'bundle':{'local_path':'local-input.zip'},'qualification':'technical_fixture'}

def archive(tmp_path,payload_value,manifest=None,entries=None):
 file=tmp_path/'input.zip'
 with zipfile.ZipFile(file,'w')as z:
  z.writestr('motion-input.json',json.dumps({'contract':'air_motion_bundle/v1',**(manifest or {})}))
  for name,bytes in(entries or {}).items():z.writestr(name,bytes)
 payload_value['bundle']={'local_path':str(file)};payload_value['bundle_sha256']=native.digest(file);return file

def test_disabled_against_production_server(monkeypatch):
 monkeypatch.setenv('AIR_MOTION_ISOLATED_TEST','1');monkeypatch.setenv('AIRWORKER_CENTRAL_SERVER_URL','https://production.invalid');assert not native.enabled();assert native.capabilities()=={}

def test_capabilities_and_distinct_job_type(store):
 assert native.capabilities()['air_motion']['renderer']==native.RENDERER
 with pytest.raises(ValueError):native.payload({'job_type':'wuxia_scene_ae','payload':payload()})

def test_repeated_submit_is_one_job_and_leaves_no_open_transaction(store):
 p=payload();a=native.submit(p);assert native.submit(p)==a;assert len(store.list_jobs())==1;assert store.claim_next_job([native.JOB_TYPE],123)['job_id']==a;assert store.claim_next_job([native.JOB_TYPE],456)is None

def test_duplicate_claim_is_atomic_across_threads(store):
 native.submit(payload())
 with concurrent.futures.ThreadPoolExecutor(max_workers=6)as pool:rows=list(pool.map(lambda i:store.claim_next_job([native.JOB_TYPE],i),range(6)))
 assert sum(bool(r)for r in rows)==1

def test_old_worker_cannot_claim_native_type(store):
 native.submit(payload());assert store.claim_next_job(['render_video'],123)is None

def test_credential_free_child_environment(store,monkeypatch):
 for name in ['AIRWORKER_TOKEN','SUPABASE_SERVICE_ROLE_KEY','OPENAI_API_KEY','GOOGLE_APPLICATION_CREDENTIALS']:monkeypatch.setenv(name,'must-not-reach-node')
 env=native.isolated_environment();assert all('must-not-reach-node'!=v for v in env.values());assert env['NODE_ENV']=='test'
 if os.name=='nt':assert any(k.upper()=='SYSTEMROOT'for k in env)

def test_bundle_sha_and_scope_failure_never_launch_renderer(store,tmp_path,monkeypatch):
 p=payload();archive(tmp_path,p);p['bundle_sha256']='f'*64;launch=Mock(side_effect=AssertionError('must not launch'));monkeypatch.setattr(native.subprocess,'Popen',launch)
 with pytest.raises(ValueError,match='SHA'):native.unpack(p,tmp_path/'work')
 launch.assert_not_called();p['bundle']['local_path']=str(tmp_path.parent/'forbidden.zip')
 with pytest.raises(native.PermissionDenied):native.unpack(p,tmp_path/'work')

def test_zip_traversal_and_hidden_credentials_are_rejected(store,tmp_path):
 p=payload();archive(tmp_path,p,entries={'../escape.txt':b'bad'});d=tmp_path/'work';d.mkdir()
 with pytest.raises(ValueError,match='Unsafe'):native.unpack(p,d)
 archive(tmp_path,p,manifest={'worker_token':'never pass'})
 with pytest.raises(native.PermissionDenied,match='Credentials'):native.unpack(p,d)
 assert not(tmp_path/'escape.txt').exists()

def test_source_hash_mismatch_does_not_try_cpu_or_chrome(store,tmp_path,monkeypatch):
 p=payload();manifest={'plan':{'projectId':p['project_id'],'planHash':p['plan_sha256']},'assets':[{'id':'art','file':'art.png','sha256':'f'*64}],'audio':{'file':'audio.mp3','sha256':'e'*64},'pcm':{'file':'audio.f32le','sha256':'d'*64}};archive(tmp_path,p,manifest,{'art.png':b'changed','audio.mp3':b'voice'});launch=Mock(side_effect=AssertionError('must not launch'));monkeypatch.setattr(native.subprocess,'Popen',launch)
 with pytest.raises(ValueError,match='asset SHA'):native.execute({'job_type':native.JOB_TYPE,'payload':p},tmp_path/'job',lambda *a:None,lambda:None)
 launch.assert_not_called()

def test_disk_exhaustion_is_explicit_before_extraction(store,tmp_path,monkeypatch):
 p=payload();archive(tmp_path,p);d=tmp_path/'work';d.mkdir();monkeypatch.setattr(native.shutil,'disk_usage',lambda _:type('D',(),{'free':0})())
 with pytest.raises(OSError,match='disk'):native.unpack(p,d)

def test_restart_never_promotes_a_nonempty_partial_to_completed(store,tmp_path):
 id=native.submit(payload(),max_retries=2);store.claim_next_job([native.JOB_TYPE],123);store.transition(id,store.PREPARING);store.transition(id,store.RENDERING);file=tmp_path/'partial.mp4';file.write_bytes(b'broken');store.transition(id,store.UPLOADING,output_path=str(file));result=store.mark_abandoned_and_recover(store.get_job(id));assert result['status']==store.QUEUED;assert result['retry_count']==1

def test_native_cancel_does_not_kill_other_workers(store,monkeypatch):
 # Execute the actual Manager branch without constructing/starting the Manager.
 import manager
 id=native.submit(payload());store.claim_next_job([native.JOB_TYPE],123);store.transition(id,store.PREPARING);store.transition(id,store.RENDERING);kill=Mock(side_effect=AssertionError('must not kill manager/browser'));fake=type('M',(),{'_kill_process_tree':kill})();result=manager.WorkerManager._cancel_job(fake,id);assert result['result']=='native_cooperative_cancel_requested';kill.assert_not_called()

def test_existing_face_export_reuses_reviewed_pngs_without_generation(tmp_path):
 from PIL import Image
 from air_motion_preparation import export_existing
 source={'id':'art','sha256':'a'*64,'width':32,'height':32};voice=tmp_path/'saved.mp3';voice.write_bytes(b'existing-unit-recording');paths=[]
 for i in range(2):
  p=tmp_path/f'eye-{i}.png';image=Image.new('RGBA',(32,32));image.putpixel((i+5,5),(0,0,0,255));image.save(p);paths.append(str(p))
 shas=[native.digest(p)for p in paths];request={'project_id':'project','scene':{'number':1,'cut_id':'cut','start':0,'end':1},'source':source,'face_motion':{'input':{'version':1,'fps':24,'source_sha256':source['sha256'],'cues':[{'mode':'editor_eye_blink','ranges':[{'start_frame':4,'end_frame':8}]}]},'receipt':{'version':1,'cues':[{'source_sha256':source['sha256'],'patches':shas,'render_review':{'passed':True}}]},'voice_file':str(voice),'voice_sha256':native.digest(voice),'patch_files':paths}}
 r=export_existing(request);assert r['state']=='prepared'and len(r['files'])==2;assert r['record']['metadata']['output_approval']is False;request['face_motion']['patch_files']=paths[:1];r=export_existing(request);assert r['state']=='preparation_required'and r['missing'][0]['sha256']==shas[1]
 request['face_motion']['receipt']['cues'][0]['render_review']['passed']=False
 with pytest.raises(ValueError,match='receipt'):export_existing(request)

def test_expired_central_lease_stops_before_assets_or_renderer(store,monkeypatch):
 id=store.create_from_remote_claim('remote-native',native.JOB_TYPE,payload(),100,'expired-lease','instance',0);job=store.get_job(id);report=Mock();launch=Mock(side_effect=AssertionError('must not launch'));monkeypatch.setattr(native.subprocess,'Popen',launch);native.process_job(job,Mock(),state=Mock(),report=report,renew=lambda *a:(None,None));result=store.get_job(id);assert result['status']=='FAILED'and result['error_code']=='AIR_MOTION_PERMISSION_DENIED';launch.assert_not_called();assert report.call_args.kwargs['success']is False

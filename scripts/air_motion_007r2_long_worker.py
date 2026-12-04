"""One 15-minute local job through existing AIR Worker; no operational queue."""
from pathlib import Path
import os,sys,json,hashlib,zipfile,time,shutil
ROOT=Path(__file__).resolve().parents[1];out=Path(sys.argv[1]).resolve();home=out/'worker-home'
if not out.is_relative_to(ROOT/'output'):raise ValueError('Dedicated checkout output scope required')
os.environ.update(AIRWORKER_PROJECT_ROOT=str(ROOT),AIRWORKER_HOME=str(home),AIR_WORKER_SCRATCH_DIR=str(home/'scratch'),AIR_WORKER_LOG_DIR=str(home/'logs'),AIR_WORKER_TEMP_DIR=str(home/'temp'),AIR_WORKER_OUTPUT_DIR=str(home/'output'),AIR_MOTION_ISOLATED_TEST='1',AIRWORKER_CENTRAL_SERVER_URL='http://127.0.0.1:9',AIR_MOTION_TEST_INPUT_ROOT=str(out),AIR_MOTION_FFPROBE='C:/Projects/에어스튜디오/LongformGenerator/_dev/vendor/ffprobe/ffprobe.exe',PYTHONUTF8='1')
sys.path.insert(0,str(ROOT/'worker'));import air_motion_native as native,job_store,render_worker,upload_adapter
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
p=json.loads((out/'plan-long.json').read_text(encoding='utf-8'));files=json.loads((out/'asset-map.json').read_text(encoding='utf-8'));archive=out/'input-long.zip'
if not archive.exists():
 records=[{'id':a['id'],'sha256':a['sha256'],'file':'assets/'+a['id']+Path(files[a['id']]).suffix}for a in p['assets']]
 m={'contract':'air_motion_bundle/v1','qualification':'technical_fixture','plan':p,'assets':records,'audio':{'file':'audio/existing.mp3','sha256':p['audio']['sha256']},'pcm':{'file':'audio/existing.f32le','sha256':p['audio']['pcm']['sha256']}}
 with zipfile.ZipFile(archive,'x',compression=zipfile.ZIP_DEFLATED)as z:
  z.writestr('motion-input.json',json.dumps(m));z.write(out/'existing-m6-recording.mp3',m['audio']['file'])
  for record in records:z.write(files[record['id']],record['file'])
payload={'contract':'air_motion_job/v1','renderer':'air_worker_canvas_ffmpeg','project_id':p['projectId'],'plan_sha256':p['planHash'],'bundle_sha256':sha(archive),'bundle':{'local_path':str(archive)},'qualification':'technical_fixture'}
job_id=native.submit(payload);start=time.monotonic();job=job_store.claim_next_job(['render_air_motion'],os.getpid());assert job and job['job_id']==job_id
print('Claimed isolated long job',job_id,flush=True);render_worker.process_one_job(job,upload_adapter.LocalCopyUploadAdapter(out/'delivered'));result=job_store.get_job(job_id)
(out/'job-result.json').write_text(json.dumps(result,indent=2),encoding='utf-8');print('Long worker result',result['status'],time.monotonic()-start,result.get('error_message'),flush=True)
assert result['status']=='COMPLETED';shutil.copy2(result['output_path'],out/'motion007r2-long-900s.mp4')

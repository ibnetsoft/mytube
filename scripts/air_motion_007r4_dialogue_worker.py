"""Render one verified saved-dialogue excerpt through the existing isolated Worker."""
from pathlib import Path
import hashlib
import json
import os
import shutil
import sys
import zipfile

ROOT=Path(__file__).resolve().parents[1]
OUT=Path(sys.argv[1]).resolve()
if not OUT.is_relative_to(ROOT/'output'): raise ValueError('Dedicated local output required')
home=OUT/'worker-home'
os.environ.update(AIRWORKER_PROJECT_ROOT=str(ROOT),AIRWORKER_HOME=str(home),
    AIR_WORKER_SCRATCH_DIR=str(home/'scratch'),AIR_WORKER_TEMP_DIR=str(home/'temp'),
    AIR_WORKER_OUTPUT_DIR=str(home/'output'),AIR_WORKER_LOG_DIR=str(home/'logs'),
    AIRWORKER_CENTRAL_SERVER_URL='http://127.0.0.1:9',AIR_MOTION_ISOLATED_TEST='1',AIR_MOTION_TEST_INPUT_ROOT=str(OUT),
    AIR_MOTION_FFPROBE='C:/Projects/에어스튜디오/LongformGenerator/_dev/vendor/ffprobe/ffprobe.exe')
sys.path.insert(0,str(ROOT/'worker'))
import air_motion_native as native
import job_store
import render_worker
import upload_adapter

plan=json.loads((OUT/'plan.json').read_text(encoding='utf-8'))
files=json.loads((OUT/'asset-map.json').read_text(encoding='utf-8'))
archive=OUT/'dialogue-bundle.zip'
entries=[{'id':a['id'],'sha256':a['sha256'],'file':'assets/'+a['id']+'.png'}for a in plan['assets']]
manifest={'contract':'air_motion_bundle/v1','qualification':'technical_fixture','plan':plan,'assets':entries,
          'audio':{'file':'audio/dialogue.wav','sha256':plan['audio']['sha256']},
          'pcm':{'file':'audio/dialogue.f32le','sha256':plan['audio']['pcm']['sha256']}}
with zipfile.ZipFile(archive,'x',compression=zipfile.ZIP_DEFLATED)as z:
    z.writestr('motion-input.json',json.dumps(manifest))
    for a in entries:z.write(files[a['id']],a['file'])
    z.write(OUT/'assets/dialogue.wav',manifest['audio']['file'])
    z.write(OUT/'assets/dialogue.f32le',manifest['pcm']['file'])
identity=native.submit({'contract':'air_motion_job/v1','renderer':'air_worker_canvas_ffmpeg','project_id':plan['projectId'],
    'plan_sha256':plan['planHash'],'bundle_sha256':native.digest(archive),'bundle':{'local_path':str(archive)},'qualification':'technical_fixture'})
job=job_store.claim_next_job(['render_air_motion'],os.getpid())
assert job and job['job_id']==identity
render_worker.process_one_job(job,upload_adapter.LocalCopyUploadAdapter(OUT/'delivered'))
result=job_store.get_job(identity)
(OUT/'job-result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
assert result['status']=='COMPLETED',result.get('error_message')
shutil.copy2(result['output_path'],OUT/'scene8-saved-dialogue-native-24fps.mp4')
print('PASS actual Worker MP4:',result['payload']['native_result']['frame_count'],'frames; dialogue quality approval separate')

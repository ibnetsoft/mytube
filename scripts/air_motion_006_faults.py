"""Actual job-scoped fault injection. No operational services or external assets."""
import os,sys,json,time,threading,zipfile,hashlib,subprocess,base64
from pathlib import Path
root=Path.cwd();out=root/'output/air-motion-006-20261204';home=out/'fault-home'
os.environ.update(AIRWORKER_PROJECT_ROOT=str(root),AIRWORKER_HOME=str(home),AIR_WORKER_SCRATCH_DIR=str(home/'scratch'),AIR_WORKER_LOG_DIR=str(home/'logs'),AIR_WORKER_TEMP_DIR=str(home/'temp'),AIR_WORKER_OUTPUT_DIR=str(home/'output'),AIR_MOTION_ISOLATED_TEST='1',AIRWORKER_CENTRAL_SERVER_URL='http://127.0.0.1:9',AIR_MOTION_TEST_INPUT_ROOT=str(out),AIR_MOTION_FFPROBE='C:/Projects/에어스튜디오/LongformGenerator/_dev/vendor/ffprobe/ffprobe.exe',PYTHONUTF8='1')
sys.path.insert(0,str(root/'worker'));import job_store,render_worker,air_motion_native as native,upload_adapter,worker_config
results={};delivery=out/'fault-delivered'
def case(name):
 p=json.loads((out/'job-a.json').read_text(encoding='utf-8'));archive=out/('input-fault-'+name+'.zip')
 with zipfile.ZipFile(p['bundle']['local_path'])as src,zipfile.ZipFile(archive,'a'if archive.exists()else 'x')as dst:
  for f in src.infolist():
   if f.filename not in dst.namelist():dst.writestr(f,src.read(f.filename))
  dst.comment=name.encode()
 p['bundle']={'local_path':str(archive)};p['bundle_sha256']=native.digest(archive);id=native.submit(p,max_retries=3);identity=hashlib.sha256(json.dumps([id,p['project_id'],p['plan_sha256']],separators=(',',':')).encode()).hexdigest();return id,home/'temp/air-motion'/identity

def run(id,adapter=None):
 current=job_store.get_job(id)
 if current['status']=='COMPLETED':return current
 job=job_store.claim_next_job([native.JOB_TYPE],os.getpid());assert job and job['job_id']==id;render_worker.process_one_job(job,adapter or upload_adapter.LocalCopyUploadAdapter(delivery));return job_store.get_job(id)

def kill_owned(pid,needle):
 # Read this exact PID and verify the job-specific command line before killing.
 command=f"Get-CimInstance Win32_Process -Filter 'ProcessId = {int(pid)}' | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"
 row=json.loads(subprocess.check_output(['powershell','-NoProfile','-Command',command],creationflags=subprocess.CREATE_NO_WINDOW,encoding='utf-8'))
 assert row and needle.lower()in row['CommandLine'].lower(),row
 subprocess.run(['powershell','-NoProfile','-Command',f'Stop-Process -Id {int(pid)} -ErrorAction Stop'],check=True,capture_output=True,creationflags=subprocess.CREATE_NO_WINDOW)

def watcher(directory,kind,worker=None):
 def watch():
  deadline=time.monotonic()+120
  while time.monotonic()<deadline:
   log=directory/'render.log';events=[]
   if log.exists():
    for line in log.read_text(encoding='utf-8').splitlines():
     try:events.append(json.loads(line))
     except ValueError:pass
   if any(e.get('frame',0)>=25 for e in events):
    if kind=='worker':worker.kill();return
    if kind=='cancel':(worker_config.CANCEL_FLAG_DIR/f'{worker}.cancel').touch();return
    if kind=='ffmpeg':kill_owned(next(e['ffmpegPid']for e in reversed(events)if e.get('ffmpegPid')),str(directory/'output.mp4.partial.mp4'));return
    if kind=='chrome':kill_owned(next(e['chromiumPid']for e in reversed(events)if e.get('chromiumPid')),'air-motion-chrome-');return
   time.sleep(.1)
  raise AssertionError('Fault trigger deadline exceeded')
 thread=threading.Thread(target=watch);thread.start();return thread

# Real NVENC initialization rejection -> automatic libx264 retry in same job.
id,d=case('nvenc-init');os.environ['AIR_MOTION_TEST_NVENC_DEVICE']='99999';r=run(id);os.environ.pop('AIR_MOTION_TEST_NVENC_DEVICE');assert r['status']=='COMPLETED',r;receipt=r['payload']['native_result'];assert receipt['encoder']=='libx264'and len(receipt['encoder_attempts'])==2;results['nvenc_init_fallback']={'passed':True,'receipt':receipt};print('PASS NVENC init -> automatic CPU fallback',flush=True)

# Verified output survives failed upload and actual job-store restart recovery.
id,d=case('upload-restart')
class BrokenUpload:
 def upload(self,*a):raise ConnectionError('Expected isolated upload disconnect')
if job_store.get_job(id)['status']=='COMPLETED':
 r=job_store.get_job(id);results['upload_failure_restart_reuse']={'passed':True,'metrics':json.loads((d/'worker-metrics.json').read_text()),'receipt':r['payload']['native_result']};assert results['upload_failure_restart_reuse']['metrics']['reused_verified_output']
else:
 r=run(id,BrokenUpload());assert r['status']=='QUEUED';before=(d/'output.mp4').stat().st_mtime_ns;render_stamp=(d/'render-result.json').stat().st_mtime_ns
 job=job_store.claim_next_job([native.JOB_TYPE],111);job_store.transition(id,job_store.PREPARING);job_store.transition(id,job_store.RENDERING);job_store.transition(id,job_store.UPLOADING);job_store.mark_abandoned_and_recover(job_store.get_job(id));r=run(id);assert r['status']=='COMPLETED'and(d/'output.mp4').stat().st_mtime_ns==before and(d/'render-result.json').stat().st_mtime_ns==render_stamp;results['upload_failure_restart_reuse']={'passed':True,'metrics':json.loads((d/'worker-metrics.json').read_text()),'receipt':r['payload']['native_result']};print('PASS upload failure/restart reused verified MP4',flush=True)

# A real FFmpeg process crash after frames -> automatic CPU fallback.
id,d=case('ffmpeg-crash');t=watcher(d,'ffmpeg')if job_store.get_job(id)['status']!='COMPLETED'else None;r=run(id);t.join()if t else None;assert r['status']=='COMPLETED',r;assert r['payload']['native_result']['encoder']=='libx264';results['mid_encode_fallback']={'passed':True,'receipt':r['payload']['native_result']};print('PASS mid-encode crash -> automatic CPU fallback',flush=True)

# A Chrome crash is retried as a render, never misclassified as GPU fallback.
id,d=case('chrome-crash-v2');t=watcher(d,'chrome');r=run(id);t.join();assert r['status']=='QUEUED',r;failure=json.loads((d/'render-result.json').read_text());assert len(failure['attempts'])==1;assert not Path(str(d/'output.mp4')+'.partial.mp4').exists();r=run(id);assert r['status']=='COMPLETED';results['chromium_crash_recovery']={'passed':True,'failure':failure['error'],'attempts':failure['attempts']};print('PASS Chrome crash cleanup/retry; no CPU masking',flush=True)

# Actual Worker process death: Windows Job Object closes the owned process tree.
id,d=case('worker-crash');child=subprocess.Popen([sys.executable,'-X','utf8',str(root/'scripts/air_motion_006_one.py'),id,str(delivery)],env=os.environ.copy(),creationflags=subprocess.CREATE_NO_WINDOW);t=watcher(d,'worker',child);child.wait();t.join();assert job_store.get_job(id)['status']=='RENDERING';job_store.mark_abandoned_and_recover(job_store.get_job(id));r=run(id);assert r['status']=='COMPLETED';results['actual_worker_restart']={'passed':True,'killed_worker_return_code':child.returncode};print('PASS real Worker death -> owned group cleanup/restart',flush=True)

id,d=case('cancel');t=watcher(d,'cancel',id);r=run(id);t.join();assert r['status']=='CANCELED'and not Path(str(d/'output.mp4')+'.partial.mp4').exists();assert not r.get('output_path');results['actual_user_cancel']={'passed':True,'status':r['status']};print('PASS actual cancel; no completed/partial result',flush=True)
(out/'fault-evidence.json').write_text(json.dumps(results,indent=2),encoding='utf-8')

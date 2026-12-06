"""Native adapter INSIDE the existing render_worker; no new Worker service."""
from pathlib import Path
import contextlib,hashlib,json,os,re,shutil,subprocess,threading,time,zipfile
from urllib.parse import urlparse
from ae_media_utils import ffmpeg

JOB_TYPE='render_air_motion'
RENDERER='air_worker_canvas_ffmpeg'
ROOT=Path(__file__).resolve().parents[1]
FEATURES=['still-camera','psd-raster-mask-camera-depth','source-state-schedule','prepared-ambient-png','prepared-mouth','prepared-blink','prepared-expression','psd-source-bound-layers','prepared-region-mesh','technical-fixture-only']
COMPILERS=['air-motion-core/0.1.0','air-motion-core/0.2.0','air-motion-core/0.3.0']

class Cancelled(RuntimeError):pass
class PermissionDenied(ValueError):pass
def digest(file):
    with Path(file).open('rb')as stream:return hashlib.file_digest(stream,'sha256').hexdigest()

def enabled():
    url=os.getenv('AIRWORKER_CENTRAL_SERVER_URL','http://127.0.0.1')
    isolated=os.getenv('AIR_MOTION_ISOLATED_TEST')=='1'and urlparse(url).hostname in ('127.0.0.1','localhost','::1')
    central=os.getenv('AIR_MOTION_CENTRAL_ENABLED')=='1' and urlparse(url).scheme=='https' and urlparse(os.getenv('AIRWORKER_STORAGE_ORIGIN','')).scheme=='https'
    return isolated or central

def runtime_errors():
    import importlib.util
    errors=[]
    from motion_runtime import load_runtime
    try: bundled = load_runtime()
    except (OSError, ValueError, KeyError) as exc: return ['bundled runtime integrity: ' + str(exc)]
    for package in ('numpy','scipy','PIL','imageio_ffmpeg'):
        if importlib.util.find_spec(package)is None:errors.append(package)
    if not bundled:
        try:
            if not Path(ffmpeg()).is_file():errors.append('FFmpeg')
        except ImportError:errors.append('FFmpeg')
    if not(bundled or shutil.which('node')):errors.append('Node runtime')
    if not(ROOT/'auth-web/node_modules/typescript').is_dir():errors.append('existing Core runtime dependencies')
    if not bundled and not(Path(os.getenv('ProgramFiles','C:/Program Files'))/'Google/Chrome/Application/chrome.exe').is_file():errors.append('Headless Chrome')
    if not(bundled or os.getenv('AIR_MOTION_FFPROBE')and Path(os.environ['AIR_MOTION_FFPROBE']).is_file()or shutil.which('ffprobe')):errors.append('ffprobe')
    return errors

def capabilities():return {'air_motion':{'contract':'air_motion_plan:v1','renderer':RENDERER,'compilers':COMPILERS,'features':FEATURES,'transports':['supabase-scoped/v1','supabase-private-assets/v1']}}if enabled()and not runtime_errors()else {}

def submit(payload_value,priority=100,max_retries=3):
    import job_store,sqlite3,uuid
    payload({'job_type':JOB_TYPE,'payload':payload_value})
    identity=json.dumps([payload_value['project_id'],payload_value['plan_sha256'],payload_value['bundle_sha256']],separators=(',',':'))
    job_id=str(uuid.uuid5(uuid.NAMESPACE_URL,'air-motion:'+identity))
    try:return job_store.submit_job(JOB_TYPE,payload_value,priority,'local_api',max_retries,job_id)
    except sqlite3.IntegrityError:
        job_store._conn().rollback()
        current=job_store.get_job(job_id)
        if current and all(current['payload'].get(k)==v for k,v in payload_value.items()):return job_id
        raise ValueError('Native idempotency identity conflict')

def save(file,value):
    file=Path(file);temporary=file.with_suffix('.tmp');temporary.write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf-8');temporary.replace(file)

@contextlib.contextmanager
def exclusive(directory):
    directory.mkdir(parents=True,exist_ok=True)
    with(directory/'execution.lock').open('a+b')as stream:
        stream.seek(0);stream.write(b'0');stream.flush();stream.seek(0)
        if os.name=='nt':
            import msvcrt
            msvcrt.locking(stream.fileno(),msvcrt.LK_NBLCK,1)
        else:
            import fcntl
            fcntl.flock(stream.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
        try:yield
        finally:
            if os.name=='nt':stream.seek(0);msvcrt.locking(stream.fileno(),msvcrt.LK_UNLCK,1)

def payload(job):
    p=job.get('payload',{});p=p.get('metadata',{}).get('air_motion',p)
    if not enabled():raise PermissionDenied('Native renderer is not explicitly enabled')
    errors=runtime_errors()
    if errors:raise ValueError('preparation_required: '+', '.join(errors))
    if job.get('job_type')!=JOB_TYPE or p.get('contract')!='air_motion_job/v1'or p.get('renderer')!=RENDERER or not p.get('project_id')or any(not re.fullmatch('[a-f0-9]{64}',str(p.get(k,'')))for k in ('plan_sha256','bundle_sha256')):raise ValueError('Invalid native job identity')
    if p.get('qualification')not in ('technical_fixture','reviewed_sources'):raise ValueError('Missing asset qualification')
    storage=p.get('bundle',{}).get('storage_path')
    if storage:
        if p['qualification']!='reviewed_sources' or p['bundle'].get('storage_bucket') not in ('content-assets','std-project-assets') or not re.fullmatch(r'[a-zA-Z0-9_-]+',p['project_id']) or storage!=f"std-projects/{p['project_id']}/air-motion/inputs/{p['plan_sha256']}/{p['bundle_sha256']}.zip":raise PermissionDenied('Invalid scoped native bundle')
    elif not(os.getenv('AIR_MOTION_ISOLATED_TEST')=='1' and urlparse(os.getenv('AIRWORKER_CENTRAL_SERVER_URL','http://127.0.0.1')).hostname in ('127.0.0.1','localhost','::1')):
        raise PermissionDenied('Central native jobs require a scoped storage package')
    return p

def unpack(job_input,directory,metrics=None,*,job=None,cancel=lambda:None):
    metrics=metrics if metrics is not None else {};began=time.monotonic()
    bundle=job_input['bundle']
    if sum(bool(bundle.get(k))for k in ('local_path','drive_file_id','storage_path'))!=1:raise ValueError('Exactly one scoped input package is required')
    if bundle.get('storage_path'):
        from air_motion_transport import download_bundle
        source=download_bundle(job,job_input,directory/'download',cancel)
    elif bundle.get('local_path'):
        allowed=Path(os.environ['AIR_MOTION_TEST_INPUT_ROOT']).resolve();source=Path(bundle['local_path']).resolve()
        if not source.is_relative_to(allowed):raise PermissionDenied('Local package is outside the isolated input root')
    else:
        from drive_adapter import download_input_package,DRIVE_FOLDER_ID
        if not os.getenv('AIR_MOTION_ISOLATED_DRIVE_FOLDER_ID')or os.environ['AIR_MOTION_ISOLATED_DRIVE_FOLDER_ID']!=DRIVE_FOLDER_ID:raise PermissionDenied('A separately configured isolated Drive folder is required; no production-folder fallback')
        source=download_input_package(bundle['drive_file_id'],directory/'download')
    metrics['asset_download_seconds']=time.monotonic()-began if not bundle.get('local_path')else 0
    sha_started=time.monotonic()
    if source.stat().st_size>500*1024**2 or digest(source)!=job_input['bundle_sha256']:raise ValueError('Bundle SHA/size mismatch')
    metrics['bundle_sha_seconds']=time.monotonic()-sha_started;extract_started=time.monotonic()
    dest=directory/'input';dest.mkdir(exist_ok=True)
    with zipfile.ZipFile(source)as archive:
        infos=archive.infolist()
        if len(infos)>4096 or sum(f.file_size for f in infos)>1024**3:raise ValueError('Input archive exceeds resource budget')
        if any(f.filename=='motion-input.json'and f.file_size>8*1024**2 for f in infos):raise ValueError('Native manifest exceeds the 8 MiB profile; export a compact frozen handoff')
        if shutil.disk_usage(directory).free<sum(f.file_size for f in infos)+64*1024**2:raise OSError('Insufficient disk space for native assets')
        seen=set()
        for f in infos:
            target=(dest/f.filename).resolve()
            if not target.is_relative_to(dest.resolve())or target==dest.resolve()or '\\'in f.filename or ':'in f.filename or f.filename.casefold()in seen or any(part.endswith((' ','.'))or part.split('.')[0].upper()in ('CON','PRN','AUX','NUL',*[f'COM{i}'for i in range(1,10)],*[f'LPT{i}'for i in range(1,10)])for part in Path(f.filename).parts)or ((f.external_attr>>16)&0o170000)==0o120000 or f.is_dir():raise ValueError('Unsafe/duplicate archive member')
            seen.add(f.filename.casefold())
        archive.extractall(dest)
    metrics['asset_extract_seconds']=time.monotonic()-extract_started
    manifest=dest/'motion-input.json';m=json.loads(manifest.read_text(encoding='utf-8'))
    if m.get('contract')!='air_motion_bundle/v1':raise ValueError('Unsupported native input bundle contract')
    def no_secrets(v):
        if isinstance(v,dict):
            if any(re.search(r'(^|_)(token|secret|password|authorization|api_key|service_role)($|_)',k,re.I)for k in v):raise PermissionDenied('Credentials are forbidden in render input')
            for x in v.values():no_secrets(x)
        elif isinstance(v,list):
            for x in v:no_secrets(x)
    no_secrets(m)
    return manifest,m

def isolated_environment():
    # Node/Chromium receive no Worker, DB, BYOK or service-role credentials.
    allow={k.upper()for k in ('PATH','SystemRoot','WINDIR','TEMP','TMP','LOCALAPPDATA','APPDATA','USERPROFILE','ProgramFiles','ProgramFiles(x86)','PATHEXT','PYTHONIOENCODING','PYTHONUTF8')}
    return {**{k:v for k,v in os.environ.items()if k.upper()in allow},'NODE_ENV':'test','NEXT_TELEMETRY_DISABLED':'1',**({'AIR_MOTION_CHROMIUM_GPU':os.environ['AIR_MOTION_CHROMIUM_GPU']}if enabled()and os.environ.get('AIR_MOTION_CHROMIUM_GPU')else{})}

def execute(job,directory,stage,cancel,*,test_nvenc_device=None):
    from motion_runtime import verified_runtime
    began=time.monotonic()
    with verified_runtime()as runtime:
        output,receipt,metrics=_execute(job,directory,stage,cancel,test_nvenc_device=test_nvenc_device)
        metrics['runtime_validation_seconds']=runtime.get('verification_seconds',0)if runtime else 0
        metrics['runtime_write_delete_pinned']=bool(runtime and os.name=='nt')
        metrics['total_before_upload_seconds']=time.monotonic()-began
        save(Path(directory)/'worker-metrics.json',metrics)
        return output,receipt,metrics


def _execute(job,directory,stage,cancel,*,test_nvenc_device=None):
    p=payload(job);directory=Path(directory);start=time.monotonic();metrics={}
    with exclusive(directory):
        cancel();stage('asset_preparation',2);t=time.monotonic();manifest,m=unpack(p,directory,metrics,job=job,cancel=cancel);metrics['asset_prepare_seconds']=time.monotonic()-t
        plan=m.get('plan');base=manifest.parent
        if plan and(plan.get('projectId')!=p['project_id']or plan.get('planHash')!=p['plan_sha256']):raise ValueError('Package/project/Plan SHA mismatch')
        files=m.get('assets',[]);expected_files={'motion-input.json',m['audio']['file'],m['pcm']['file'],*(f['file']for f in files)}
        if any(x.relative_to(base).as_posix()not in expected_files for x in base.rglob('*')if x.is_file()):raise ValueError('Undeclared file in input package')
        sha_started=time.monotonic()
        for f in [*files,m['audio']]:
            cancel();file=(base/f['file']).resolve()
            if not file.is_relative_to(base.resolve())or digest(file)!=f['sha256']:raise ValueError('Source asset SHA mismatch')
        metrics['source_sha_seconds']=time.monotonic()-sha_started
        pcm=(base/m['pcm']['file']).resolve()
        if not pcm.is_relative_to(base.resolve()):raise ValueError('PCM path escaped job')
        expected_pcm=(plan or {}).get('audio',{}).get('pcm')or m.get('compile',{}).get('pcm',{})
        samples=expected_pcm.get('sampleCount')
        if type(samples)is not int or not 0<samples<=128*1024**2//4:raise ValueError('PCM exceeds the bounded native job profile')
        if not pcm.exists():
            pcm.parent.mkdir(parents=True,exist_ok=True)
            subprocess.run([ffmpeg(),'-v','error','-i',str(base/m['audio']['file']),'-ac','1','-ar','48000','-af',f'atrim=end_sample={samples+1}','-f','f32le',str(pcm)],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        if pcm.stat().st_size!=samples*4:raise ValueError('Original recording decoded length differs from the frozen PCM; never truncate speech')
        if pcm.stat().st_size>128*1024**2:raise ValueError('PCM exceeds the 128 MiB native job profile')
        if digest(pcm)!=m['pcm']['sha256']:raise ValueError('PCM SHA mismatch')
        if p['bundle'].get('storage_path') and pcm.exists():
            # A supplied/cached PCM cannot substitute a different original voice.
            check=directory/'original-decoded-check.f32le'
            try:
                subprocess.run([ffmpeg(),'-v','error','-i',str(base/m['audio']['file']),'-ac','1','-ar','48000','-af',f'atrim=end_sample={samples+1}','-f','f32le',str(check)],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
                if check.stat().st_size!=samples*4 or digest(check)!=expected_pcm.get('sha256'):raise ValueError('Original recording/PCM SHA mismatch')
            finally:check.unlink(missing_ok=True)
        receipt_file=directory/'receipt.json';output=directory/'output.mp4';compiled=directory/'compiled-plan.json';result_file=directory/'render-result.json'
        stage('plan_validation',8);args={'manifest':str(manifest),'projectId':p['project_id'],'qualification':p['qualification'],'serverAdmitted':job.get('source')=='central_server','planHash':p['plan_sha256'],'output':str(output),'compiledPlan':str(compiled),'cancelFile':str(directory/'cancel.flag')}
        from motion_runtime import executable
        node=executable('node') or shutil.which('node')
        if not node:raise ValueError('preparation_required: existing Node runtime is required')
        cached=None
        if receipt_file.exists()and output.exists():
            # A checkpoint needs canonical validation before reuse. Fresh jobs
            # instead validate AND render in one Node invocation; the Node boundary
            # checks manifest/recording identity before launching the encoder.
            validation_config=directory/'validate.json';validation_result=directory/'validate-result.json';save(validation_config,{**args,'validateOnly':True});t=time.monotonic()
            checked=subprocess.run([node,str(ROOT/'scripts/air_motion_worker.cjs'),str(validation_config),str(validation_result)],cwd=ROOT,env=isolated_environment(),capture_output=True,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0),timeout=60)
            if checked.returncode:raise ValueError('Plan validation failed: '+(validation_result.read_text(encoding='utf-8')if validation_result.exists()else 'Node initialization failed'))
            metrics['plan_validation_wall_seconds']=time.monotonic()-t;plan=json.loads(compiled.read_text(encoding='utf-8'))
            if digest(pcm)!=plan['audio']['pcm']['sha256']or pcm.stat().st_size!=plan['audio']['pcm']['sampleCount']*4 or m['audio']['sha256']!=plan['audio']['sha256']:raise ValueError('PCM/original recording identity differs from canonical Plan')
            cached=json.loads(receipt_file.read_text(encoding='utf-8'))
            if cached.get('contract')!='air_motion_output/v1'or cached.get('renderer')!=RENDERER or cached.get('renderer_version')!='air-motion-worker/0.1.0'or cached.get('project_id')!=p['project_id']or cached.get('pcm_sha256')!=plan['audio']['pcm']['sha256']or cached.get('plan_sha256')!=p['plan_sha256']or cached.get('mp4_sha256')!=digest(output)or cached.get('decode',{}).get('passed')is not True:raise ValueError('Completed checkpoint integrity mismatch')
        if not cached:
            if plan and shutil.disk_usage(directory).free<plan['ledger']['frameCount']/24*2*1024**2+128*1024**2:raise OSError('Insufficient disk space for native MP4')
            # Remove only this job's unfinished native output on restart.
            for file in [output,Path(str(output)+'.partial.mp4')]:file.unlink(missing_ok=True)
            stage('plan_validation',8)
            if test_nvenc_device is not None:args['testNvencDevice']=test_nvenc_device
            config=directory/'runner.json';save(config,args);t=time.monotonic()
            node=executable('node') or shutil.which('node')
            if not node:raise ValueError('preparation_required: existing Node runtime is required')
            with(directory/'render.log').open('a',encoding='utf-8')as log:
                child=subprocess.Popen([node,str(ROOT/'scripts/air_motion_worker.cjs'),str(config),str(result_file)],cwd=ROOT,env=isolated_environment(),stdout=log,stderr=log,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
                # Existing Node owns only its Chromium/FFmpeg; cancellation is
                # a cooperative flag, never a global taskkill/browser kill.
                error=None;cancel_started=None
                reader=(directory/'render.log').open('r',encoding='utf-8');reader.seek(0,2)
                from air_motion_process import owned_process
                with owned_process(child):
                    while child.poll()is None:
                        try:
                            cancel()
                            if error is None:
                                for line in reader.readlines():
                                    try:event=json.loads(line)
                                    except ValueError:continue
                                    if event.get('event')=='progress':stage(event.get('phase','frame_composition_encoding'),10+int(event.get('frame',0)/max(1,event.get('total',1))*72))
                        except Exception as e:
                            error=e;(directory/'cancel.flag').touch()
                            cancel_started=cancel_started or time.monotonic()
                        if cancel_started and time.monotonic()-cancel_started>10:child.kill()
                        time.sleep(.1)
                reader.close()
                if error:raise error
                result=json.loads(result_file.read_text(encoding='utf-8'))
                if child.returncode:
                    error_type=ValueError if result.get('error_code')in ('AIR_MOTION_PLAN_INVALID','AIR_MOTION_ASSET_INVALID','AIR_MOTION_PREPARATION_REQUIRED')else RuntimeError
                    error=error_type(json.dumps(result,ensure_ascii=False)[:5000]);error.native_code=result.get('error_code');raise error
            metrics['render_seconds']=time.monotonic()-t;plan=json.loads(compiled.read_text(encoding='utf-8'))
            metrics['node_plan_validation_seconds']=result.get('planValidationMs',0)/1000
            metrics['separate_validation_process']=False
            if digest(pcm)!=plan['audio']['pcm']['sha256']or pcm.stat().st_size!=plan['audio']['pcm']['sampleCount']*4 or m['audio']['sha256']!=plan['audio']['sha256']:raise ValueError('PCM/original recording identity differs from canonical Plan')
            stage('video_verification',86);t=time.monotonic()
            from air_motion_output import verify
            decoded=verify(output,plan,pcm,cancel);metrics['verification_seconds']=time.monotonic()-t
            cached={'contract':'air_motion_output/v1','project_id':p['project_id'],'job_identity':job.get('remote_job_id')or job['job_id'],'cuts':[{'scene_id':c['sceneId'],'cut_id':c['cutId'],'start':c['start'],'end':c['end']}for c in plan['cuts']],'source_assets':[{'id':a['id'],'sha256':a['sha256']}for a in plan['assets']],'plan_sha256':plan['planHash'],'pcm_sha256':plan['audio']['pcm']['sha256'],'renderer':RENDERER,'renderer_version':'air-motion-worker/0.1.0','compiler':plan['compiler'],'encoder':result['encoder'],'encoder_attempts':result['attempts'],'frame_count':decoded['frame_count'],'fps':'24/1','video_duration':decoded['video_duration'],'audio_presentation_duration':decoded['audio_presentation_duration'],'mp4_sha256':digest(output),'decode':{k:v for k,v in decoded.items()if k!='ffprobe'},'effects':{'state':'pending_actual_review'},'quality_review':{'state':'pending_actual_review','ae_receipt_used_as_output_approval':False},'render_metrics':result['stats']}
            cached['render_metrics']={k:result['stats'][k]for k in ['totalFps','totalMs','canvasMs','readbackMs','bridgeMs','chromiumReadyMs','nodeRssPeak','maxPendingFrames','producerPeak','compositionStats','graphics']}
            cached['render_metrics'].update({k:result['stats'][k]for k in ['preflightMs','assetValidationMs','coreBundleMs','chromiumLaunchReadyMs','rendererPreparationMs','frameLoopMs','encoderLifetimeMs','encoderDrainMs','outputFinalizeMs','canvasContextAttributes','graphicsProbeScope','resources','ownedWorkingSetPeak']if k in result['stats']})
            save(directory/'ffprobe.json',decoded['ffprobe']);save(receipt_file,cached)
        cancel();metrics['reused_verified_output']=bool(cached and 'render_seconds'not in metrics);metrics['total_before_upload_seconds']=time.monotonic()-start;metrics['disk_bytes']=sum(f.stat().st_size for f in directory.rglob('*')if f.is_file());save(directory/'worker-metrics.json',metrics)
        return output,cached,metrics

def process_job(job,adapter,*,state,report,renew,progress=lambda *a:None):
    import job_store
    from worker_config import TEMP_DIR,CANCEL_FLAG_DIR,WORKER_INSTANCE_ID
    from logging_setup import get_job_logger
    log=get_job_logger(job['job_id']);job_id=job['job_id']
    try:p=payload(job)
    except Exception as e:
        if job_store.get_job(job_id)['status'] not in job_store.TERMINAL_STATUSES:
            code='AIR_MOTION_PERMISSION_DENIED' if isinstance(e,PermissionDenied) else 'AIR_MOTION_PLAN_INVALID'
            job_store.transition(job_id,job_store.FAILED,reason='Native claim validation failed',error_code=code,error_message=str(e)[:2000])
            report(job_store.get_job(job_id),log,success=False,error_code=code,error_message=str(e)[:2000])
        state('idle',None,0,last_error='Native claim validation failed')
        return
    identity=hashlib.sha256(json.dumps([job.get('remote_job_id')or job_id,p['project_id'],p['plan_sha256']],separators=(',',':')).encode()).hexdigest();directory=TEMP_DIR/'air-motion'/identity
    if job['status']==job_store.COMPLETED:report(job,log,success=True,output_ref=job['output_path']);return
    thread,stop=renew(job,log)
    directory.mkdir(parents=True,exist_ok=True);phase_state={'last':None}
    def cancel():
        current=job_store.get_job(job_id)
        if(CANCEL_FLAG_DIR/f'{job_id}.cancel').exists()or current['status']==job_store.CANCELED:raise Cancelled('User cancelled native render')
        if job.get('source')=='central_server'and(float(current.get('lease_expires_at')or 0)<=time.time()or job.get('_native_lease_lost',threading.Event()).is_set()):raise PermissionDenied('Native render lease lost/expired')
    def stage(name,percent):
        cancel()
        if name=='frame_composition_encoding'and job_store.get_job(job_id)['status']==job_store.PREPARING:job_store.transition(job_id,job_store.RENDERING,reason='native frame composition and encoding')
        job_store.update_progress(job_id,percent,name);current=job_store.get_job(job_id)
        state({'PREPARING':'preparing','RENDERING':'rendering','UPLOADING':'uploading'}.get(current['status'],'idle'),current,percent,job_id);progress(job,log,current['status'],percent,name)
        if phase_state['last']!=name:
            with(directory/'phase-events.jsonl').open('a',encoding='utf-8')as events:events.write(json.dumps({'at':time.time(),'phase':name,'progress':percent})+'\n')
            phase_state['last']=name
    try:
        job_store.transition(job_id,job_store.PREPARING,reason='native asset/Plan preparation');stage('asset_preparation',1)
        test_device=os.getenv('AIR_MOTION_TEST_NVENC_DEVICE')if os.getenv('AIR_MOTION_ISOLATED_TEST')=='1' and urlparse(os.getenv('AIRWORKER_CENTRAL_SERVER_URL','')).hostname in ('127.0.0.1','localhost','::1') else None
        output,receipt,metrics=execute(job,directory,stage,cancel,test_nvenc_device=int(test_device)if test_device else None)
        if job_store.get_job(job_id)['status']==job_store.PREPARING:job_store.transition(job_id,job_store.RENDERING,reason='verified native checkpoint reused')
        stage('upload',94);job_store.transition(job_id,job_store.UPLOADING,reason='verified native MP4 only')
        progress(job,log,'UPLOADING',94,'Uploading verified native MP4')
        if p['bundle'].get('storage_path'):
            from air_motion_transport import CentralMotionUploadAdapter
            adapter=CentralMotionUploadAdapter(job,cancel)
        elif p['bundle'].get('drive_file_id'):
            from upload_adapter import GoogleDriveUploadAdapter
            adapter=GoogleDriveUploadAdapter()
        t=time.monotonic();stable_job={**job,'job_id':identity};delivered=adapter.upload(output,stable_job);cancel();metrics['upload_seconds']=time.monotonic()-t
        updated={**job['payload'],'native_result':receipt};job_store.update_job_payload(job_id,updated);save(directory/'worker-metrics.json',metrics)
        job_store.transition(job_id,job_store.COMPLETED,reason='native output verified and delivered',output_path=delivered);report(job_store.get_job(job_id),log,success=True,output_ref=delivered);state('idle',None,0,last_success_at=time.time())
    except Cancelled as e:
        if job_store.get_job(job_id)['status']not in job_store.TERMINAL_STATUSES:job_store.transition(job_id,job_store.CANCELED,reason=str(e),error_code='AIR_MOTION_CANCELLED',error_message=str(e))
        report(job_store.get_job(job_id),log,success=False,error_code='AIR_MOTION_CANCELLED',error_message=str(e))
        state('idle',None,0,last_error='AIR_MOTION_CANCELLED')
    except Exception as e:
        current=job_store.get_job(job_id)
        if current['status']not in job_store.TERMINAL_STATUSES:
            code=getattr(e,'native_code',None)or('AIR_MOTION_PERMISSION_DENIED'if isinstance(e,PermissionDenied)else 'AIR_MOTION_VERIFICATION_FAILED'if phase_state['last']=='video_verification'else 'AIR_MOTION_DISK_SPACE'if isinstance(e,OSError)and('disk space'in str(e).lower()or getattr(e,'errno',None)==28)else 'AIR_MOTION_PREPARATION_REQUIRED'if 'preparation_required'in str(e)else 'AIR_MOTION_ASSET_INVALID'if isinstance(e,ValueError)and re.search('SHA|PCM|source|recording|PNG',str(e),re.I)else 'AIR_MOTION_PLAN_INVALID'if isinstance(e,ValueError)else 'AIR_MOTION_EXECUTION_FAILED');job_store.transition(job_id,job_store.FAILED,reason=str(e),error_code=code,error_message=str(e)[:5000]);report(job_store.get_job(job_id),log,success=False,error_code=code,error_message=str(e)[:2000])
            if not isinstance(e,ValueError)and current['source']!='central_server'and current['retry_count']<current['max_retries']:job_store.transition(job_id,job_store.QUEUED,reason='existing local retry budget; verified checkpoint retained')
        state('idle',None,0,last_error=str(e)[:2000])
    finally:
        if stop:stop.set()
        Path(str(directory/'output.mp4')+'.partial.mp4').unlink(missing_ok=True)
        (directory/'cancel.flag').unlink(missing_ok=True);(CANCEL_FLAG_DIR/f'{job_id}.cancel').unlink(missing_ok=True)

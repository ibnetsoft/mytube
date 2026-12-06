"""Exercise the installed existing Worker Manager and local queue, never central DB.

The host Python is a QA controller only; child PATH contains Windows system tools,
and every actual render uses the installed frozen Python/Node/Chromium/FFmpeg.
"""
from pathlib import Path
import argparse, hashlib, json, os, shutil, socket, subprocess, sys, time, urllib.request, urllib.error, zipfile
import win32crypt
from air_worker_isolated_scope import validate_scope

ROOT=Path(__file__).resolve().parents[1]

def digest(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()

def save(p,data):
    p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--install',required=True);ap.add_argument('--output',required=True)
    ap.add_argument('--mode',choices=['nvenc','cpu','lifecycle','roles','benchmark','profile'],required=True)
    ap.add_argument('--source',action='store_true');ap.add_argument('--ffprobe');ap.add_argument('--registration-file')
    ap.add_argument('--input-10');ap.add_argument('--input-60');args=ap.parse_args()
    if args.source and (args.mode!='benchmark' or not args.ffprobe):raise ValueError('Source mode requires benchmark and explicit ffprobe')
    install=Path(args.install).resolve();out=Path(args.output).resolve()
    validate_scope(install,ROOT,args.registration_file)
    if not out.is_relative_to(ROOT/'output')and not(args.registration_file and out.is_relative_to(install.parent/'evidence')):raise ValueError('Owned evidence directory required')
    marker=json.loads((install/'isolated-package.json').read_text(encoding='utf-8'))
    assert marker['distribution_allowed']is False
    out.mkdir(parents=True,exist_ok=False);home=install/'isolated-data';exe=install/'AIRWorker.exe'
    env={k:v for k,v in os.environ.items()if not any(p in k.upper()for p in ['TOKEN','SECRET','API_KEY','PASSWORD','SUPABASE','DATABASE_URL','PYTHONPATH','PYTHONHOME'])}
    if not args.source:env['PATH']=str(Path(os.environ['SystemRoot'])/'System32')
    else:env['AIR_MOTION_FFPROBE']=str(Path(args.ffprobe).resolve())
    env['PYTHONUTF8']='1'
    command=[sys.executable,'-X','utf8',str(install/'worker/air_worker_entry.py')] if args.source else [str(exe)]
    if args.mode=='cpu':env['AIR_MOTION_TEST_NVENC_DEVICE']='99999'
    else:env.pop('AIR_MOTION_TEST_NVENC_DEVICE',None)
    if args.mode=='roles':
        roles=('manager','render_worker','ae_highlight_worker','ae_mouth_worker','comfy_scene_video_worker','premiere_final_worker','remote_drive_worker','hermes_worker','local_api');checks=[]
        for role in roles:
            check=subprocess.run([str(exe),'--role',role,'--crash-now'],cwd=install,env=env,capture_output=True,timeout=90,creationflags=subprocess.CREATE_NO_WINDOW)
            log=check.stdout+b'\n'+check.stderr;(out/(role+'.log')).write_bytes(log)
            passed=check.returncode==1 and b'Traceback'not in log and b'Failed to execute script'not in log
            checks.append({'role':role,'exit_code':check.returncode,'passed_import_dispatch':passed})
        result={'checks':checks,'passed':all(x['passed_import_dispatch']for x in checks),'scope':'Existing --crash-now imports/dispatch only; no AE, paid generation or remote role main execution','distribution_allowed':False}
        save(out/'qa-result.json',result)
        if not result['passed']:raise AssertionError('An existing frozen role failed its import/dispatch check')
        return
    result={'mode':args.mode,'distribution_allowed':False,'host_runtime_path_removed':not args.source,'source_python':args.source,'jobs':[],'worker_starts':[]}
    token=None;process=None;submitted_bodies={};submitted_at={};benchmark_started=time.monotonic()
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
    base=f"http://127.0.0.1:{marker['local_api_port']}"
    def call(route,data=None,auth=True):
        request=urllib.request.Request(base+route,data=json.dumps(data).encode()if data is not None else None,headers={'Content-Type':'application/json',**({'Authorization':'Bearer '+token}if auth and token else {})})
        with opener.open(request,timeout=30)as r:return json.load(r)
    def current(jid):return call('/jobs/'+jid)
    def start():
        nonlocal token,process
        for port in (marker['local_api_port'],marker['dashboard_port']):
            with socket.socket()as s:s.bind(('127.0.0.1',port))
        log=(out/f'manager-{time.time_ns()}.log').open('wb')
        launch=time.monotonic()
        process=subprocess.Popen([*command,'--role','manager','--profile','full'],cwd=install,env=env,stdout=log,stderr=subprocess.STDOUT,creationflags=subprocess.CREATE_NO_WINDOW);log.close()
        end=time.monotonic()+90
        while time.monotonic()<end:
            if process.poll()is not None:raise RuntimeError('Installed Manager exited '+str(process.returncode))
            try:
                health=call('/health',auth=False)
                p=home/'state/local_api_token.dpapi'
                if p.exists():
                    token=win32crypt.CryptUnprotectData(p.read_bytes(),None,None,None,0)[1].decode();result['health']=health;break
            except (OSError,ValueError):pass
            time.sleep(.3)
        else:raise TimeoutError('Isolated Local API did not start')
        try:call('/status',auth=False)
        except urllib.error.HTTPError as e:assert e.code==401
        else:raise AssertionError('Unauthenticated status was accepted')
        try:
            opener.open(urllib.request.Request(base+'/status',headers={'Authorization':'Bearer invalid-fixture-token'}),timeout=10)
        except urllib.error.HTTPError as e:assert e.code==401
        else:raise AssertionError('Invalid token was accepted')
        result['auth_negative']={'missing':401,'invalid':401}
        end=time.monotonic()+30
        while time.monotonic()<end:
            status=call('/status');roles=status.get('processes',{})
            if status.get('manager_alive')and roles.get('render_worker',{}).get('pid')and roles.get('local_api',{}).get('pid'):break
            time.sleep(.25)
        else:raise TimeoutError('Manager role status did not become ready')
        result['worker_starts'].append({'launch_to_roles_ready_seconds':time.monotonic()-launch,'runtime_extraction':'not applicable: onedir/source, no self-extracting archive'})
        save(out/f'status-{time.time_ns()}.json',status)
    def stop():
        nonlocal process
        if process and process.poll()is None:
            try:call('/shutdown',{})
            except (OSError,ValueError):
                # If the Local API failed to start, retain Manager's existing
                # owned file IPC shutdown instead of leaving a process running.
                import uuid
                identity=str(uuid.uuid4());folder=home/'ipc/commands'
                command={'command_id':identity,'command':'shutdown_all','params':{},'submitted_at':time.time()}
                tmp=folder/(identity+'.json.tmp');tmp.write_text(json.dumps(command),encoding='utf-8');tmp.rename(folder/(identity+'.json'))
                result['shutdown_transport']='owned-file-ipc-after-api-error'
            process.wait(timeout=100)
            assert process.returncode==0,process.returncode
            result['manager_graceful_exit']=True
        process=None
    def submit(source,label):
        target=home/'inputs'/f'{label}.zip';target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(source,target)
        with zipfile.ZipFile(target,'a')as z:
            z.comment=('008A '+label+' '+str(time.time_ns())).encode();plan=json.loads(z.read('motion-input.json'))['plan']
        payload={'contract':'air_motion_job/v1','renderer':'air_worker_canvas_ffmpeg','project_id':plan['projectId'],'plan_sha256':plan['planHash'],'bundle_sha256':digest(target),'bundle':{'local_path':str(target)},'qualification':'technical_fixture'}
        body={'job_type':'render_air_motion','payload':payload}
        began=time.monotonic();jid=call('/jobs/submit',body)['job_id'];submitted_at[jid]=began
        submitted_bodies[jid]=body
        if args.mode in ('benchmark','profile'):return jid,plan
        assert call('/jobs/submit',body)['job_id']==jid
        # Wrong identity must be rejected before touching a job/asset.
        wrong={**payload,'contract':'incorrect'}
        try:call('/jobs/submit',{'job_type':'render_air_motion','payload':wrong})
        except urllib.error.HTTPError as e:assert e.code==409
        else:raise AssertionError('Invalid native contract accepted')
        return jid,plan
    def directory(jid):
        job=current(jid);p=job['payload']
        identity=hashlib.sha256(json.dumps([job.get('remote_job_id')or jid,p['project_id'],p['plan_sha256']],separators=(',',':')).encode()).hexdigest()
        return home/'temp/air-motion'/identity
    def wait_frames(jid):
        end=time.monotonic()+180
        while time.monotonic()<end:
            job=current(jid)
            if job['status']in('FAILED','COMPLETED','CANCELED'):raise RuntimeError('No running frame point: '+str(job))
            log=directory(jid)/'render.log'
            if log.exists():
                events=[json.loads(line)for line in log.read_text(encoding='utf-8').splitlines()if line.startswith('{')]
                if any(e.get('frame',0)>=25 for e in events):return job
            time.sleep(.2)
        raise TimeoutError('Actual frame 25 not reached')
    def complete(jid,plan,label):
        end=time.monotonic()+600
        while time.monotonic()<end:
            job=current(jid)
            if job['status']=='COMPLETED':break
            if job['status']in('FAILED','CANCELED'):raise RuntimeError('Job failed '+str(job))
            time.sleep(.5)
        else:raise TimeoutError('Native completion timed out')
        observed=time.monotonic();receipt=job['payload']['native_result'];assert receipt['decode']['passed']and receipt['decode']['frame_count']==plan['ledger']['frameCount']
        assert receipt['decode']['sync_offset_samples']==0
        output=Path(job['output_path']);assert output.resolve().is_relative_to(home)
        target=out/(label+'.mp4');shutil.copy2(output,target);assert digest(target)==receipt['mp4_sha256']
        assert call('/jobs/submit',submitted_bodies[jid])['job_id']==jid
        repeated=current(jid)
        assert repeated['status']=='COMPLETED'and repeated['completed_at']==job['completed_at']
        assert sum(t['to_status']=='COMPLETED'for t in repeated['transitions'])==1
        assert not list(directory(jid).glob('*.partial.mp4'))
        result['completed_resubmit_idempotent']=True
        save(out/(label+'-job.json'),job)
        metrics=directory(jid)/'worker-metrics.json'
        if metrics.exists():shutil.copy2(metrics,out/(label+'-metrics.json'))
        rendered=directory(jid)/'render-result.json'
        if rendered.exists():shutil.copy2(rendered,out/(label+'-render-result.json'))
        result['jobs'].append({'job_id':jid,'label':label,'output':str(target),'sha256':digest(target),'receipt':receipt,'submit_to_observed_complete_seconds':observed-submitted_at[jid],'server_job_seconds':job['completed_at']-job['created_at'],'profile':'cold'if not result['jobs'] else'warm'})
        save(out/'progress.json',result)
        return job
    settings=home/'config/worker_settings.json';settings.parent.mkdir(parents=True,exist_ok=True)
    if not settings.exists():settings.write_text('{"test_preservation_sentinel":"008A-no-credentials"}',encoding='utf-8')
    before=digest(settings)
    try:
        start()
        ten=Path(args.input_10).resolve()if args.input_10 else ROOT/'output/air-motion-006-20261204/input-a.zip'
        sixty=Path(args.input_60).resolve()if args.input_60 else ROOT/'output/air-motion-006-20261204/input-b.zip'
        if args.mode in ('benchmark','profile'):
            samples=[(ten,'profile-10s')]if args.mode=='profile'else[(ten,'cold-10s'),(ten,'warm-10s'),(sixty,'warm-60s'),(ten,'sequence-10s-1'),(ten,'sequence-10s-2')]
            for source,label in samples:
                jid,plan=submit(source,label);complete(jid,plan,label)
        elif args.mode in ('nvenc','cpu'):
            for source,label in [(ten,'native-10s')]+([(sixty,'native-60s')]if args.mode=='nvenc'else []):
                jid,plan=submit(source,args.mode+'-'+label);complete(jid,plan,label)
        else:
            jid,plan=submit(sixty,'cancel');wait_frames(jid);answer=call('/jobs/'+jid+'/cancel',{});save(out/'cancel-response.json',answer)
            end=time.monotonic()+90
            while time.monotonic()<end and current(jid)['status']!='CANCELED':time.sleep(.25)
            job=current(jid);assert job['status']=='CANCELED'and not job.get('output_path')
            end=time.monotonic()+30
            while time.monotonic()<end and (list(directory(jid).glob('*.partial.mp4'))or(directory(jid)/'output.mp4').exists()):time.sleep(.2)
            assert not list(directory(jid).glob('*.partial.mp4'))and not(directory(jid)/'output.mp4').exists()
            save(out/'cancel-job.json',job);result['actual_frame_cancellation']=True
            # Crash only this owned render role after actual frames, using its recorded
            # PID. Manager's existing bounded restart/recovery must produce one receipt.
            jid,plan=submit(ten,'owned-render-crash');job=wait_frames(jid)
            pid=job['worker_pid'];status=call('/status');save(out/'before-crash-status.json',status)
            import ctypes
            from ctypes import wintypes
            kernel=ctypes.WinDLL('kernel32',use_last_error=True)
            kernel.OpenProcess.argtypes=[wintypes.DWORD,wintypes.BOOL,wintypes.DWORD];kernel.OpenProcess.restype=wintypes.HANDLE
            kernel.QueryFullProcessImageNameW.argtypes=[wintypes.HANDLE,wintypes.DWORD,wintypes.LPWSTR,ctypes.POINTER(wintypes.DWORD)]
            kernel.TerminateProcess.argtypes=[wintypes.HANDLE,wintypes.UINT]
            kernel.CloseHandle.argtypes=[wintypes.HANDLE]
            h=kernel.OpenProcess(1|0x1000,False,pid)
            if not h:raise OSError('Cannot open the owned render PID')
            try:
                name=ctypes.create_unicode_buffer(32768);size=wintypes.DWORD(len(name))
                if not kernel.QueryFullProcessImageNameW(h,0,name,ctypes.byref(size)):raise OSError('Cannot verify owned render executable')
                if Path(name.value).resolve()!=exe.resolve()or pid==process.pid:raise ValueError('Refusing to crash an unowned PID')
                if not kernel.TerminateProcess(h,71):raise OSError('Owned crash injection failed')
            finally:kernel.CloseHandle(h)
            job=complete(jid,plan,'recovered-10s')
            assert any(t['to_status']=='ABANDONED'for t in job['transitions']),job['transitions']
            result['actual_worker_crash_recovery']=True
        stop();start();stop();result['manager_restart']=True
        assert digest(settings)==before;result['settings_preserved']=True
        result['passed']=True
        result['controller_total_seconds']=time.monotonic()-benchmark_started
    except Exception as e:
        result['passed']=False;result['error']=repr(e);raise
    finally:
        try:stop()
        finally:save(out/'qa-result.json',result)

if __name__=='__main__':main()

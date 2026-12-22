"""Source-only portrait renderer lifecycle; legacy/longform processes are excluded."""
import ctypes,json,os,subprocess,sys,threading
from datetime import datetime,timezone
from pathlib import Path


def refresh_connection(worker):
    if tuple(worker.render_modes)!=('gcs_portrait_v1',):return False
    file=os.environ.get('AIR_WORKER_ENV_FILE')
    if not file:return False
    file=Path(file);stamp=file.stat().st_mtime_ns
    if getattr(worker,'_portrait_env_stamp',None)==stamp:return False
    from dotenv import dotenv_values
    values=dotenv_values(file);url=str(values.get('NEXT_PUBLIC_SUPABASE_URL') or '').rstrip('/');key=values.get('SUPABASE_SERVICE_ROLE_KEY')
    if not url.startswith('https://') or not key:raise ValueError('Portrait renderer connection pair is incomplete')
    worker.supabase_url=url;worker.supabase_key=key;worker._portrait_env_stamp=stamp
    os.environ.update(NEXT_PUBLIC_SUPABASE_URL=url,SUPABASE_SERVICE_ROLE_KEY=key)
    return True


def process_matches(pid,started_at):
    if os.name!='nt':
        try:os.kill(int(pid),0);return True
        except (OSError,ValueError):return False
    from ctypes import wintypes
    kernel=ctypes.windll.kernel32
    kernel.OpenProcess.argtypes=[wintypes.DWORD,wintypes.BOOL,wintypes.DWORD]
    kernel.OpenProcess.restype=wintypes.HANDLE
    kernel.GetExitCodeProcess.argtypes=[wintypes.HANDLE,ctypes.POINTER(wintypes.DWORD)]
    kernel.GetProcessTimes.argtypes=[wintypes.HANDLE,ctypes.POINTER(wintypes.FILETIME),ctypes.POINTER(wintypes.FILETIME),ctypes.POINTER(wintypes.FILETIME),ctypes.POINTER(wintypes.FILETIME)]
    kernel.CloseHandle.argtypes=[wintypes.HANDLE]
    handle=kernel.OpenProcess(0x1000,False,int(pid))
    if not handle:return False
    try:
        creation=wintypes.FILETIME();exit_time=wintypes.FILETIME();system=wintypes.FILETIME();user=wintypes.FILETIME();code=wintypes.DWORD()
        if not kernel.GetExitCodeProcess(handle,ctypes.byref(code)) or code.value!=259:return False
        if not kernel.GetProcessTimes(handle,ctypes.byref(creation),ctypes.byref(exit_time),ctypes.byref(system),ctypes.byref(user)):return False
        seconds=((creation.dwHighDateTime<<32)+creation.dwLowDateTime)/10000000-11644473600
        expected=datetime.fromisoformat(started_at.replace('Z','+00:00')).timestamp()
        return abs(seconds-expected)<10
    finally:kernel.CloseHandle(handle)


def ensure_renderer(root,env_file,*,alive=process_matches,spawn=subprocess.Popen):
    root=Path(root).resolve();env_file=Path(env_file).resolve();home=root/'output/portrait-render-worker';home.mkdir(parents=True,exist_ok=True)
    if not env_file.is_file() or not (root/'worker/remote_render_source.py').is_file():raise ValueError('Portrait source runtime is unavailable')
    record=home/'process.json'
    with (home/'launch.lock').open('a+b') as lock:
        if os.name=='nt':
            import msvcrt
            lock.seek(0,2)
            if not lock.tell():lock.write(b'0');lock.flush()
            lock.seek(0)
            try:msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
            except OSError:return None
        try:
            if record.is_file():
                old=json.loads(record.read_text(encoding='utf-8-sig'))
                if Path(old.get('source_root','')).resolve()==root and old.get('modes')=='gcs_portrait_v1' and alive(old['pid'],old['started_at']):return old['pid']
            started=datetime.now(timezone.utc).isoformat()
            env={**os.environ,'AIR_WORKER_ENV_FILE':str(env_file),'AIRWORKER_PROJECT_ROOT':str(root),'REMOTE_RENDER_MODES':'gcs_portrait_v1','REMOTE_RENDER_WORKER_ID':'portrait-source-'+datetime.now().strftime('%Y%m%d-%H%M%S'),'REMOTE_RENDER_POLL_INTERVAL':'5','REMOTE_RENDER_MAX_CONCURRENT_JOBS':'1'}
            with (home/'stdout.log').open('ab') as out,(home/'stderr.log').open('ab') as err:
                process=spawn([sys.executable,'-u','worker/remote_render_source.py'],cwd=str(root),env=env,stdout=out,stderr=err,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
            value={'pid':process.pid,'modes':'gcs_portrait_v1','source_root':str(root),'started_at':started,'connection_reload':'portrait_idle_environment/v1'}
            temp=record.with_suffix('.tmp');temp.write_text(json.dumps(value),encoding='utf-8');temp.replace(record)
            return process.pid
        finally:
            if os.name=='nt':lock.seek(0);msvcrt.locking(lock.fileno(),msvcrt.LK_UNLCK,1)


def supervise(root,env_file,stop):
    while not stop.is_set():
        try:ensure_renderer(root,env_file)
        except (OSError,ValueError,KeyError):pass  # Bounded next poll; never terminate another process.
        stop.wait(15)

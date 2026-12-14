"""Supervise existing AE-submission and native AIR Motion consumers."""
import json
import os
import subprocess
import sys
import time
from pathlib import Path


def _script_host_gone(pid):
    """Return the OS boot timestamp only after checking the former local poller."""
    if os.name != 'nt' or type(pid) is not int or not 0 < pid <= 0xffffffff:
        return None
    # The process list and the listener check are local. No command lines are logged.
    probe = (
        "$ErrorActionPreference='Stop'; "
        "$boot=(Get-CimInstance Win32_OperatingSystem).LastBootUpTime; "
        "$running=Get-CimInstance Win32_Process -Filter "
        f"\"ProcessId = {pid} OR Name='python.exe' OR Name='pythonw.exe'\"; "
        f"if($running | Where-Object {{$_.ProcessId -eq {pid} -or "
        "$_.CommandLine -match 'script_host[.]py|codex_local_console[.]py'}){exit 2}; "
        "if([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() "
        "| Where-Object {$_.Port -eq 3003}){exit 3}; "
        "([DateTimeOffset]$boot).ToUnixTimeSeconds()"
    )
    try:
        shell=Path(os.environ['SystemRoot'])/'System32/WindowsPowerShell/v1.0/powershell.exe'
        return int(subprocess.check_output([str(shell),'-NoProfile','-NonInteractive','-Command',probe],
                   timeout=12,stderr=subprocess.DEVNULL,creationflags=subprocess.CREATE_NO_WINDOW))
    except (KeyError,OSError,ValueError,subprocess.SubprocessError):
        return None


def _archive_interrupted_translation(home):
    """A previous-boot poll cannot still be running. Never infer job completion."""
    path=home/'state.json'
    try:
        raw=path.read_bytes()
        state=json.loads(raw)
        if set(state) != {'status','pid','signal','detail'} or state['status'] != 'working':
            return False
        if state['detail'] != '대본·번역·준비 서비스 실행 중: worker.codex_subtitle_translation.process_one':
            return False
        signal=state['signal']
        if type(signal) not in (int,float) or not 0 < signal < time.time()-300:
            return False
        boot=_script_host_gone(state['pid'])
        if not boot or not signal+120 < boot <= time.time() or path.read_bytes()!=raw:
            return False
        # Keep the interrupted state for diagnosis. The normal queue still owns
        # claim, lease and retry decisions. Do not edit any translation job here.
        archive=home/f"translation-preboot-{int(signal)}-{state['pid']}.json"
        if archive.exists():
            return False
        path.rename(archive)
        return True
    except (OSError,ValueError,TypeError,KeyError):
        return False


class Lane:
    def __init__(self,kind,home,workspace):
        if kind not in ('ae','air_motion','script_services'):raise ValueError('Unknown engine lane')
        self.kind,self.home,self.workspace=kind,Path(home)/'engines'/kind,Path(workspace)
        self.home.mkdir(parents=True,exist_ok=True);self.process=None;self.log=None;self.failures=0;self.next_start=0;self.draining=False;self.uncertain=False;self.resume_requested=False
        # A previous worker may own an Adobe project or an in-flight upload.
        previous=self.snapshot()
        if previous.get('status') in ('working','waiting_resource','preparing','rendering','uploading'):self.uncertain=True
        if self.uncertain and kind=='script_services' and _archive_interrupted_translation(self.home):
            self.uncertain=False
        if not self.uncertain:(self.home/'stop').unlink(missing_ok=True)

    def tick(self):
        if self.process and self.process.poll() is None:return
        if self.process:
            if self.snapshot().get('status') in ('working','waiting_resource','preparing','rendering','uploading'):self.uncertain=True
            self.log.close()
            if not self.draining:self.failures+=1;self.next_start=time.monotonic()+min(300,15*2**min(self.failures,4))
            self.process=None
        if self.draining and self.resume_requested:
            self.draining=False;self.resume_requested=False;(self.home/'stop').unlink(missing_ok=True);self.next_start=0
        if self.draining or self.uncertain or self.failures>=3 or time.monotonic()<self.next_start:return
        env={**os.environ,'AIR_UNIFIED_NO_CHAT':'1','AIR_UNIFIED_RESOURCES':str(self.home.parents[1]/'resources')}
        command=[sys.executable,'-X','utf8','-u','-m','worker.unified_server.lane',self.kind,'--home',str(self.home),'--workspace',str(self.workspace)]
        if self.kind=='script_services':
            # Run the existing script services with their own operational
            # package/guidance. They do not claim the unified chat queue again.
            command=[sys.executable,'-X','utf8','-u',str(Path(__file__).with_name('script_host.py')),'--home',str(self.home),'--workspace',str(self.workspace)]
        self.log=(self.home/'engine.log').open('ab')
        self.process=subprocess.Popen(command,cwd=str(self.workspace if self.kind=='script_services' else Path(__file__).resolve().parents[2]),env=env,stdin=subprocess.DEVNULL,stdout=self.log,stderr=self.log,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))

    def stop(self):self.draining=True;(self.home/'stop').touch()

    def resume(self):self.resume_requested=True

    def alive(self):return bool(self.process and self.process.poll() is None)

    def snapshot(self):
        path=self.home/'state.json';state={}
        try:state=json.loads(path.read_text(encoding='utf-8'))
        except (OSError,ValueError):pass
        return {'kind':self.kind,'pid':self.process.pid if self.alive() else None,'failures':self.failures,
            'restart_backoff':max(0,int(self.next_start-time.monotonic())),
            'status':'recovery_required' if self.uncertain else 'blocked' if self.failures>=3 else state.get('status','starting' if self.alive() else 'stopped'),
            'detail':state.get('detail'),'job_id':state.get('job_id'),'progress':state.get('progress'),'signal':state.get('signal')}

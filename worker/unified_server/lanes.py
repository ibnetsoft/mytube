"""Supervise existing AE-submission and native AIR Motion consumers."""
import json
import os
import subprocess
import sys
import time
from pathlib import Path


class Lane:
    def __init__(self,kind,home,workspace):
        if kind not in ('ae','air_motion','script_services'):raise ValueError('Unknown engine lane')
        self.kind,self.home,self.workspace=kind,Path(home)/'engines'/kind,Path(workspace)
        self.home.mkdir(parents=True,exist_ok=True);self.process=None;self.log=None;self.failures=0;self.next_start=0;self.draining=False;self.uncertain=False;self.resume_requested=False
        # A previous worker may own an Adobe project or an in-flight upload.
        previous=self.snapshot()
        if previous.get('status') in ('working','waiting_resource','preparing','rendering','uploading'):self.uncertain=True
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

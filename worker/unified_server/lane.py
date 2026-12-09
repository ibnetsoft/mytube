"""Existing engines, separate processes; no replacement with a fake renderer."""
import argparse
from contextlib import ExitStack
import importlib.util
import json
import os
import sys
import threading
import time
from pathlib import Path
from .resources import acquire


def main():
    p=argparse.ArgumentParser();p.add_argument('kind',choices=['ae','air_motion']);p.add_argument('--home',type=Path,required=True);p.add_argument('--workspace',type=Path,required=True);a=p.parse_args()
    root=Path(__file__).resolve().parents[2];sys.path.insert(0,str(root/'worker'))
    a.home.mkdir(parents=True,exist_ok=True);stop=threading.Event();lock=threading.Lock()
    def state(status,detail=None,**fields):
        with lock:
            temporary=a.home/'state.tmp';temporary.write_text(json.dumps({'status':status,'detail':detail,'signal':time.time(),'pid':os.getpid(),**fields},ensure_ascii=False),encoding='utf-8');temporary.replace(a.home/'state.json')
    def watch(callback):
        while not stop.wait(.5):
            if (a.home/'stop').exists():callback();return
    resource=os.environ['AIR_UNIFIED_RESOURCES']
    if a.kind=='ae':
        # Preserve the operational AE source/release pin and submitted queue.
        file=a.workspace/'worker/local_media_supervisor.py'
        spec=importlib.util.spec_from_file_location('air_operational_ae_supervisor',file);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        class Guarded(module.Supervisor):
            def execute(self,role):
                with ExitStack() as stack:
                    for r in ('ae','gpu'):stack.enter_context(acquire(resource,r,lambda:self.stop.is_set(),lambda:state('waiting_resource','공유 AE/렌더 자원 대기')))
                    state('working','승인된 '+role+' 작업 실행')
                    try:return super().execute(role)
                    finally:state('idle','승인된 제출 작업 대기')
        # The old supervisor has drained before this lane is enabled. Its
        # retained stop flag is cleared only after checking its singleton lock.
        with module.singleton():pass
        (module.HOME/'stop').unlink(missing_ok=True)
        manager=Guarded();threading.Thread(target=watch,args=(manager.stop.set,),daemon=True).start()
        def mirror():
            last=None
            while not stop.wait(1):
                current=manager.state;signal=(current.get('status'),current.get('active'),tuple(current.get('pending_roles') or []),current.get('queue_error'))
                if signal!=last:
                    state(current.get('status','idle'),current.get('active') or current.get('queue_error') or '승인된 AE 제출 큐 대기',job_id=current.get('active'),pending=current.get('pending_roles') or []);last=signal
        threading.Thread(target=mirror,daemon=True).start()
        state('idle','승인된 AE 제출 큐 대기')
        http=module.serve_status(3004)
        try:manager.run()
        finally:stop.set();http.shutdown();state('stopped','현재 작업 정리 후 종료')
    else:
        from worker import render_worker as native
        import air_motion_native as engine
        JOB_TYPE=engine.JOB_TYPE
        if not engine.capabilities().get('air_motion'):raise RuntimeError('AIR Motion deployment gate/runtime requirements are not satisfied')
        native.SUPPORTED_JOB_TYPES=[JOB_TYPE]  # This lane can never claim an AE/legacy render.
        original_state=native.write_state;last_state=[None]
        def native_state(status,current_job,percent,job_id=None,**extra):
            original_state(status,current_job,percent,job_id,**extra)
            binding=(status,job_id,percent,extra.get('last_error'))
            if binding!=last_state[0]:
                state(status,extra.get('last_error') or 'AIR Motion '+status,job_id=job_id,progress=percent);last_state[0]=binding
        native.write_state=native_state
        original=engine.execute
        def execute(job,directory,stage,cancel,**kwargs):
            if job.get('job_type')!=JOB_TYPE:raise ValueError('Foreign renderer job type')
            # process_job starts lease renewal before entering execute. Waiting
            # for AE must not consume a claimed job's lease without renewal.
            def cancelled():cancel();return False
            with acquire(resource,'gpu',cancelled,lambda:state('waiting_resource','AIR Motion 렌더 자원 대기',job_id=job['job_id'])):
                state('working','AIR Motion 원본 검증·네이티브 출력',job_id=job['job_id'])
                def progress(name,percent):
                    stage(name,percent);state('working',name,job_id=job['job_id'],progress=percent)
                try:return original(job,directory,progress,cancel,**kwargs)
                finally:state('working','AIR Motion 출력 단계 종료 · 검증/등록 결과 확인 중',job_id=job['job_id'])
        engine.execute=execute
        def shutdown():
            from shutdown_flag import request_shutdown
            native._shutdown_requested=True
            request_shutdown('render_worker')
        threading.Thread(target=watch,args=(shutdown,),daemon=True).start();state('idle','AIR Motion 전용 큐 대기')
        try:native.run_forever()
        finally:stop.set();state('stopped','현재 작업 정리 후 종료')

if __name__=='__main__':main()

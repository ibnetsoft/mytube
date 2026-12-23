"""Isolated per-request execution host for existing owner-fenced consumers."""
import json
import os
import sys
import threading
import time
import uuid
from pathlib import Path
from worker.codex_cloud_chat import CloudExecutor, public
from .scheduler import tenant_key
from .repair import RepairMixin


def director_needs_engine_slot(mode,fast_patch=False,queued_scene_tools=False):
    # Queued engines own the lock; their waiting director must leave it free.
    return mode=='scene_edit' and not fast_patch and not queued_scene_tools


def main(file):
    payload=json.loads(Path(file).read_text(encoding='utf-8'));record=payload['record'];directory=Path(payload['directory']).resolve()
    if Path(file).resolve().parent!=directory:raise ValueError('Invalid per-attempt directory')
    from worker.shopping_runtime_bridge import route
    if route(file,payload):return
    stop=threading.Event()
    def watch():
        while not stop.wait(.25):
            if (directory/'stop').exists():stop.set()
    threading.Thread(target=watch,daemon=True).start()
    # Separate all transient runtime/receipts by owner/request/attempt. Do not
    # resume a different request's thread, even if the browser chat is shared.
    record['cli_thread_id']=None
    runtime=record.setdefault('runtime',{});runtime['_console_root']=str(directory.parents[1])
    if runtime.get('thread_id') and not runtime.get('tasks',{}).get(record['id']):runtime['thread_id']=None

    class Executor(RepairMixin,CloudExecutor):
        def heartbeat(self,status='online'):
            # Only the parent owns the server heartbeat/PID. A finishing child
            # must not mark the shared server stopped or replace its identity.
            pass

        def stream(self,command,prompt,*,cwd=None):
            # Source preparation and registration do not occupy Adobe. Unknown
            # interactive scene programs remain conservative until classified.
            if director_needs_engine_slot(self.task.get('mode'),getattr(self,'fast_patch',False),getattr(self,'queued_scene_tools',False)):
                with self.scene_guard():yield from super().stream(command,prompt,cwd=cwd)
            else:yield from super().stream(command,prompt,cwd=cwd)

        def prepare_scene_context(self,directory):
            super().prepare_scene_context(directory)
            context=json.loads((Path(directory)/'scene-repair-context.json').read_text(encoding='utf-8'))
            self.fast_patch=bool(context.get('runtime_ready') and context.get('matching_mouth_recipe'))

        def request_prompt(self,*args,**kwargs):
            prompt=super().request_prompt(*args,**kwargs)
            if getattr(self,'fast_patch',False):
                prompt+='\n이 실행은 원본 SHA가 일치하는 비 Adobe 국소 수정 슬롯입니다. 준비된 scene_mouth_patch 도구만 사용하고 AE/Adobe 앱을 실행하지 마라. 다른 방식이 필요하면 출력이나 완료 영수증을 만들지 말고 정확한 사유를 답하라.'
            return prompt

        def save(self):
            super().save()
            task=self.task;timeline=task.get('timeline') or []
            progress={'state':task.get('state'),'detail':task.get('detail'),
                'signal':task.get('last_event_at') or (timeline[-1].get('at') if timeline else None)}
            temporary=directory/('progress-'+uuid.uuid4().hex+'.tmp')
            temporary.write_text(json.dumps(progress,ensure_ascii=False),encoding='utf-8')
            try:
                for attempt in range(40):
                    try:
                        temporary.replace(directory/'progress.json')
                        break
                    except PermissionError:
                        if attempt==39:
                            import logging
                            logging.warning('Local progress readback deferred; durable request state is saved')
                        else:time.sleep(.025)
            finally:
                try:temporary.unlink(missing_ok=True)
                except OSError:pass

        def scene_guard(self):
            from contextlib import contextmanager,ExitStack
            from .resources import acquire
            @contextmanager
            def guard():
                with ExitStack() as stack:
                    for resource in ('ae','gpu'):
                        stack.enter_context(acquire(payload['resources'],resource,lambda:stop.is_set(),
                            lambda:self.phase(record['id'],'working','AE 실행 슬롯 대기 · 다른 유저 작업은 계속 진행',last_event_at=time.time())))
                    yield
            return guard()

    executor=Executor(record,payload['workspace'],payload['worker_id'],stop=stop)
    try:
        executor.execute();task=executor.task
        outcome={'request_id':record['id'],'attempt':record['attempt'],'attempt_id':record['attempt_id'],
            'tenant':tenant_key(record['owner_email']),'state':task['state'],'detail':task.get('detail'),
            'result':public(task.get('result'))}
    except BaseException as error:
        outcome={'request_id':record['id'],'attempt':record['attempt'],'attempt_id':record['attempt_id'],
            'tenant':tenant_key(record['owner_email']),'state':'interrupted','detail':'실행 중단: '+type(error).__name__}
    finally:stop.set()
    temporary=directory/'outcome.tmp';temporary.write_text(json.dumps(outcome,ensure_ascii=False),encoding='utf-8');temporary.replace(directory/'outcome.json')

if __name__=='__main__':main(sys.argv[1])

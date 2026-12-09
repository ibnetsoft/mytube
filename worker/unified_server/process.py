"""One owned process tree per request, bounded runtime, drain-safe cancellation."""
import json
import os
import subprocess
import time
from pathlib import Path
from worker.codex_chat_process import OwnedExecution


class Child:
    def __init__(self, ticket, directory, journal, command, cwd, env, timeout=1800):
        self.ticket,self.directory,self.journal=ticket,Path(directory),journal
        self.owner=OwnedExecution();self.timeout=timeout;self.started=time.monotonic();self.signalled=False;self.deadline=False;self.blocked=False
        self.log=(self.directory/'execution.log').open('wb')
        try:
            self.process=self.owner.start(command,cwd=str(cwd),env=env,stdin=subprocess.DEVNULL,stdout=self.log,stderr=subprocess.STDOUT)
            self.journal.event(ticket,'running','실행 프로세스 시작',pid=self.process.pid,job_object=self.owner.name)
        except BaseException:self.log.close();self.owner.close();raise

    def poll(self):
        return self.process.poll()

    def tick(self):
        if not self.signalled and time.monotonic()-self.started > self.timeout:
            self.deadline=True;self.cancel();return 'deadline'
        if self.deadline and not self.blocked and self.process.poll() is None and time.monotonic()-self.started > self.timeout+30:
            if self.owner.stop():return 'terminated'
            self.blocked=True;return 'blocked'
        return None

    def cancel(self):
        self.signalled=True
        # The child first signals its own executor and performs owned cleanup.
        (self.directory/'stop').touch()

    def finish(self):
        try:
            path=self.directory/'outcome.json';result=None
            if path.is_file():
                result=json.loads(path.read_text(encoding='utf-8'))
                if any(result.get(k)!=v for k,v in {'request_id':self.ticket.id,'attempt':self.ticket.attempt,'attempt_id':self.ticket.attempt_id}.items()):
                    raise ValueError('Child result belongs to another request/attempt')
                from .scheduler import tenant_key
                if result.get('tenant')!=tenant_key(self.ticket.owner):raise ValueError('Child result belongs to another user')
            # Windows may publish the exit code just before Job Object accounting
            # catches up. This short wait never terminates an application.
            count=self.owner.active_count();until=time.monotonic()+.5
            while count and time.monotonic()<until:time.sleep(.025);count=self.owner.active_count()
            if count!=0:return {'state':'recovery_required','detail':'열린 앱/실행 트리 종료 확인 필요 · 자동 재실행 보류'}
            return result or {'state':'interrupted' if self.deadline else 'failed','detail':'실행 시간 한도 초과' if self.deadline else '실행 종료 후 결과 기록을 확인하지 못했습니다.'}
        finally:self.log.close();self.owner.close()

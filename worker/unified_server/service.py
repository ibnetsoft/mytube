"""One server identity, multiple isolated executors, explicit remote opt-in."""
import hashlib
import json
import logging
import os
import sys
import threading
import time
import uuid
from pathlib import Path
from . import VERSION
from .journal import Journal
from .scheduler import Admission, Ticket, tenant_key
from .process import Child

ACTIVE = ('checking','working','reviewing','awaiting_result','cancelling')


class Server:
    def __init__(self, home, workspace, *, store=None, connect=False, accept_users=False, total=4, poll=5,
                 child_factory=Child,legacy_ae=False,air_motion=False,script_services=False):
        self.home=Path(home).resolve();self.workspace=Path(workspace).resolve()
        self.home.mkdir(parents=True,exist_ok=True);identity=self.home/'identity.json'
        if not identity.exists():identity.write_text(json.dumps({'id':'server-'+uuid.uuid4().hex}),encoding='utf-8')
        self.worker_id=json.loads(identity.read_text(encoding='utf-8'))['id']
        if not self.worker_id.startswith('server-'):raise ValueError('Invalid server identity')
        self.journal=Journal(self.home);self.admission=Admission(total=total);self.children={}
        self.connect,self.accept_users=connect,accept_users;self.poll=max(1,poll);self.store=store
        self.factory=child_factory;self.stop_event=threading.Event();self.last_contact=0;self.next_poll=0
        self._idle_polls=0
        self.last_error='';self.draining=False;self.thread=None;self._lock=threading.RLock();self._seen={};self._caps=None;self.waiting=[]
        self.journal.recover()
        # Never silently restart an execution whose process stop is uncertain.
        self.recovery=[r for r in self.journal.rows(200) if r['state']=='recovery_required']
        from .lanes import Lane
        self.lanes={kind:Lane(kind,self.home,self.workspace) for kind,enabled in [('ae',legacy_ae),('air_motion',air_motion),('script_services',script_services)] if enabled and connect}

    def capabilities(self):
        if self._caps is not None:return self._caps
        from .adapters import availability
        self._caps={'protocol':'air_execution_server/v1','version':VERSION,'engines':availability(self.workspace),
                'parallel':self.admission.total,'per_owner':1,'ae_exclusive':True,
                'delivery':'existing_owner_fenced_result_paths'}
        return self._caps

    def heartbeat(self, stopped=False):
        if not self.connect:return
        self.store.request('POST','rpc/std_execution_server_heartbeat',body={
            'p_worker':self.worker_id,'p_version':VERSION,'p_pid':os.getpid(),'p_capabilities':self.capabilities(),
            'p_limits':self.admission.limits,'p_max_parallel':self.admission.total,
            'p_accepting_users':self.accept_users and not self.draining and not stopped,'p_stopped':stopped})
        self.last_contact=time.time()

    def available(self):
        blocked={r['resource'] for r in self.recovery}
        return [r for r in self.admission.available() if r not in blocked]

    def claim(self):
        if not self.connect or self.draining or not self.available():return None
        record,_=self.store.request('POST','rpc/std_ai_chat_claim_server',body={
            'p_worker':self.worker_id,'p_resources':self.available()})
        return record

    def start_record(self, record):
        if record.get('worker_id')!=self.worker_id or not record.get('lease_token'):raise ValueError('Record not leased to this server')
        # owner_email is taken only from the server-side leased record, never
        # message text, an engine response or the browser's selected project.
        resource=record.get('server_resource')
        ticket=Ticket(record['id'],record['owner_email'],resource,(record.get('context') or {}).get('project_id'),record['attempt'],record['attempt_id'])
        if any(r['tenant']==tenant_key(ticket.owner) or ticket.project and r['project']==ticket.project for r in self.recovery):
            self.release_unstarted(record);return False
        if not self.admission.reserve(ticket):self.release_unstarted(record);return False
        try:
            from worker.codex_chat_progress import safe_report
            if not self.journal.begin(ticket,safe_report(record.get('message',''))):
                self.release_unstarted(record);self.admission.release(ticket);return False
            directory=self.journal.directory(ticket)
            payload={'record':record,'worker_id':self.worker_id,'workspace':str(self.workspace),
                'directory':str(directory),'resources':str(self.home/'resources')}
            file=directory/'request.json';file.write_text(json.dumps(payload,ensure_ascii=False),encoding='utf-8')
            from worker.codex_local_chat import standalone_environment
            env=standalone_environment();env['PYTHONUTF8']='1';env['AIR_UNIFIED_RESOURCES']=str(self.home/'resources');env['AIR_CHAT_SHELL_TIMEOUT']='45';env['AIR_CHAT_WEB_ROOT']=str(Path(__file__).resolve().parents[2])
            deadline={'chat':300,'script':1200,'generation':900,'ae':600,'air_motion':1800,'io':300}[resource]
            command=[sys.executable,'-X','utf8','-u','-m','worker.unified_server.job',str(file)]
            child=self.factory(ticket,directory,self.journal,command,Path(__file__).resolve().parents[2],env,timeout=deadline)
            child.record=record
            with self._lock:self.children[ticket.key]=child
            return True
        except BaseException as error:
            # A constructor/OS error alone is not proof that no child started.
            # Preserve the binding and require termination reconciliation.
            try:
                try:self.journal.event(ticket,'recovery_required','작업 프로세스 시작/종료 확인 필요',error=type(error).__name__)
                except ValueError:pass
                self.recovery=[r for r in self.journal.rows() if r['state']=='recovery_required']
                self.store.request('POST','rpc/std_execution_server_interrupt',body={'p_worker':self.worker_id,'p_id':record['id'],'p_attempt':record['attempt'],'p_lease':record['lease_token'],'p_stopped':False})
            finally:self.admission.release(ticket)
            raise

    def release_unstarted(self, record):
        self.store.request('POST','rpc/std_execution_server_release',body={
            'p_worker':self.worker_id,'p_id':record['id'],'p_attempt':record['attempt'],'p_lease':record['lease_token']})

    def refresh_children(self):
        with self._lock:children=list(self.children.items())
        for key,child in children:
            deadline=child.tick()
            if deadline in ('terminated','blocked') and self.connect:
                try:self.store.request('POST','rpc/std_execution_server_interrupt',body={'p_worker':self.worker_id,'p_id':child.ticket.id,'p_attempt':child.ticket.attempt,'p_lease':child.record['lease_token'],'p_stopped':deadline=='terminated'})
                except Exception:self.last_error='실행 중단 상태 전송 확인 필요'
            if deadline=='deadline':self.journal.event(child.ticket,'running','실행 시간 한도 초과 · 현재 요청만 안전하게 정리 중')
            if deadline=='blocked':self.journal.event(child.ticket,'waiting_resource','열린 앱을 보존했습니다. 종료 확인 전 자동 재실행 보류')
            file=child.directory/'progress.json'
            if file.is_file():
                try:
                    p=json.loads(file.read_text(encoding='utf-8'));signal=(p.get('signal'),p.get('detail'),p.get('state'))
                    if signal!=self._seen.get(key):
                        self.journal.event(child.ticket,'running',p.get('detail') or '작업 실행 중');self._seen[key]=signal
                except (OSError,ValueError):pass
            if child.poll() is None:continue
            try:
                result=child.finish();state=result.get('state','failed')
                if state not in ('completed','failed','interrupted','cancelled'):state='recovery_required'
                if self.connect:
                    if state=='completed':
                        rows,_=self.store.request('GET','std_ai_chat_requests',params={'select':'id,owner_email,attempt,attempt_id,state','id':'eq.'+child.ticket.id,'limit':'1'})
                        remote=rows[0] if rows else {}
                        if not (remote.get('owner_email')==child.ticket.owner and remote.get('attempt')==child.ticket.attempt and remote.get('attempt_id')==child.ticket.attempt_id and remote.get('state')=='completed'):
                            state='recovery_required';result['detail']='로컬 실행 종료 · 해당 유저의 웹 완료 상태 재확인 필요'
                    elif state in ('failed','interrupted'):
                        self.store.request('POST','rpc/std_execution_server_interrupt',body={'p_worker':self.worker_id,'p_id':child.ticket.id,'p_attempt':child.ticket.attempt,'p_lease':child.record['lease_token'],'p_stopped':True})
                self.journal.event(child.ticket,state,result.get('detail') or '실행 종료',
                    result=json.dumps(result.get('result'),ensure_ascii=False) if result.get('result') else None)
                if state=='recovery_required':self.recovery=[r for r in self.journal.rows() if r['state']=='recovery_required']
            except Exception as error:
                self.journal.event(child.ticket,'recovery_required','실행 결과 연결 확인 필요',error=type(error).__name__)
                self.recovery=[r for r in self.journal.rows() if r['state']=='recovery_required']
            finally:
                self.admission.release(child.ticket)
                with self._lock:self.children.pop(key,None)

    def reconcile_recovery(self):
        """Inspect an old named process tree; never infer stop from a heartbeat."""
        from worker.codex_chat_process import OwnedExecution
        for row in list(self.recovery):
            if not row.get('job_object'):continue
            owner=OwnedExecution(row['job_object'])
            try:
                if owner.active_count()!=0:continue
            finally:owner.close()
            directory=self.home/'tenants'/row['tenant']/hashlib.sha256(row['request_id'].encode()).hexdigest()/str(row['attempt'])
            try:
                record=json.loads((directory/'request.json').read_text(encoding='utf-8'))['record']
                if tenant_key(record['owner_email'])!=row['tenant'] or record['attempt_id']!=row['attempt_id']:continue
                ticket=Ticket(row['request_id'],record['owner_email'],row['resource'],row['project'],row['attempt'],row['attempt_id'])
                state='interrupted';detail='이전 요청의 프로세스 종료 확인 · 원본 보존 · 웹에서 재시도 가능'
                if self.connect:
                    remote,_=self.store.request('GET','std_ai_chat_requests',params={'select':'owner_email,attempt,attempt_id,state','id':'eq.'+ticket.id,'limit':'1'})
                    current=remote[0] if remote else {}
                    if current.get('owner_email')!=ticket.owner or current.get('attempt_id')!=ticket.attempt_id:continue
                    if current.get('state') in ('completed','cancelled','failed'):
                        state=current['state'];detail='이전 프로세스 종료와 해당 유저의 웹 최종 상태 대조 완료'
                    else:self.store.request('POST','rpc/std_execution_server_interrupt',body={'p_worker':self.worker_id,'p_id':ticket.id,'p_attempt':ticket.attempt,'p_lease':record['lease_token'],'p_stopped':True})
                self.journal.event(ticket,state,detail)
                self.recovery.remove(row)
            except (OSError,ValueError,KeyError):continue

    def control(self, identity, attempt, action):
        if action not in ('cancel','retry'):raise ValueError('Unsupported action')
        row=next((r for r in self.journal.rows(200) if r['request_id']==identity and r['attempt']==attempt),None)
        if not row:raise ValueError('Unknown local request')
        if not self.connect:raise ValueError('Remote job control is unavailable offline')
        result,_=self.store.request('POST','rpc/std_execution_server_control',body={
            'p_worker':self.worker_id,'p_id':identity,'p_attempt':attempt,'p_action':action})
        self.next_poll=0;self._idle_polls=0
        return result

    def snapshot(self):
        rows=self.journal.rows()
        for row in rows:
            row['user']=row.pop('tenant')[:12];row.pop('job_object',None);row.pop('attempt_id',None)
            row['result']=None  # Owner-signed media is delivered through user web only.
        return {'service':VERSION,'server_id':self.worker_id,'pid':os.getpid(),'connected':bool(self.connect and time.time()-self.last_contact<90),
            'mode':'connected' if self.connect else 'offline','draining':self.draining,'scheduler':self.admission.snapshot(),
            'worker_contact':self.last_contact or None,'error':self.last_error,'capabilities':self.capabilities(),
            'engine_lanes':{k:v.snapshot() for k,v in self.lanes.items()},'jobs':rows,'waiting':list(self.waiting)}

    def tick(self):
        self.refresh_children()
        if not self.connect:return
        for lane in self.lanes.values():lane.tick()
        now=time.monotonic()
        try:
            if time.time()-self.last_contact>15:self.heartbeat()
            if now>=self.next_poll:
                self.reconcile_recovery()
                started=False
                # A bounded burst fills genuinely available slots; it never
                # starts another job when an earlier admission failed.
                for _ in range(self.admission.total):
                    record=self.claim()
                    if not record or not self.start_record(record):break
                    started=True
                pending,_=self.store.request('POST','rpc/std_execution_server_queue',body={'p_worker':self.worker_id})
                from worker.codex_chat_progress import safe_report
                self.waiting=[{'request_id':r['id'],'user':tenant_key(r['owner_email'])[:12],'project':r.get('project_id'),
                    'command':safe_report(r.get('message','')),'mode':r['mode'],'created_at':r['created_at']} for r in (pending or [])]
                idle=not (started or self.children or self.recovery or self.waiting)
                self._idle_polls=min(2,self._idle_polls+1) if idle else 0
                self.next_poll=now+max(self.poll,min(15,self.poll*(1+self._idle_polls)))
            self.last_error=''
        except Exception as error:
            self._idle_polls=0
            self.last_error=type(error).__name__+': 연결/큐 응답 확인 필요'
            self.next_poll=time.monotonic()+min(60,self.poll*3)

    def run(self):
        while not self.stop_event.wait(.25):self.tick()
        self.draining=True
        for lane in self.lanes.values():lane.stop()
        # Graceful drain does not cancel paid generation or unsaved Adobe work.
        while self.children:self.refresh_children();time.sleep(.25)
        while any(lane.alive() for lane in self.lanes.values()):time.sleep(.5)
        try:self.heartbeat(stopped=True)
        except Exception:pass

    def start(self):
        self.thread=threading.Thread(target=self.run,name='air-server',daemon=False);self.thread.start();return self

    def stop(self):
        self.pause();self.stop_event.set()

    def pause(self):
        self.draining=True;self.admission.paused=True
        for lane in self.lanes.values():lane.stop()

    def resume(self):
        if self.stop_event.is_set():raise ValueError('Server is stopping')
        self.draining=False;self.admission.paused=False;self.next_poll=0
        self._idle_polls=0
        for lane in self.lanes.values():lane.resume()

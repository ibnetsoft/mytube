"""Supabase-authoritative chat consumer, hosted by the integrated supervisor."""
import copy
import hashlib
import json
import logging
import os
import shutil
import socket
import sys
from contextlib import nullcontext
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

from worker.codex_local_chat import LocalChat
from worker.codex_chat_process import ChatCancelled
from worker.script_worker_store import ScriptStore

TERMINAL={'completed','failed','interrupted','result_failed','cancelled','cancel_pending'}


def public(value):
    if isinstance(value,dict): return {k:public(v) for k,v in value.items() if not k.startswith('_')}
    if isinstance(value,list): return [public(v) for v in value]
    return value


class CloudExecutor(LocalChat):
    def __init__(self,record,workspace,worker_id,store=None,stop=None):
        self.record=record;self.workspace=Path(workspace);self.worker_id=worker_id;self.store=store or ScriptStore()
        self.service_stop=stop or threading.Event();self.monitor_stop=threading.Event();self.lost_lease=False
        self.last_contact=time.monotonic();self.last_poll=0;self.lock=threading.RLock();self._version_lock=threading.Lock()
        self.data=copy.deepcopy(record.get('runtime') or {})
        self.root=Path(self.data.get('_console_root') or self.workspace/'output/codex-cloud-chat')
        self.root.mkdir(parents=True,exist_ok=True)
        identity=record['id'];old=self.data.get('tasks',{}).get(identity)
        task=old or {'id':identity,'created_at':datetime.fromisoformat(record['created_at'].replace('Z','+00:00')).timestamp(),'timeline':[]}
        task.update(context=record.get('context'),receipt=record.get('receipt'),message=record['message'],mode=record['mode'],worker_id=worker_id)
        if not old:
            task.update(state='queued',attempt=record['attempt'],_attempt_id=record['attempt_id'],_artifact_attempt=record['attempt'],updated_at=time.time())
        self.data.update(thread_id=record.get('cli_thread_id'),tasks={identity:task},messages=[],state='idle',error='',_console_root=str(self.root),_worker_id=worker_id)
        self._controls={};self._owners={};self._futures={};self._running=set();self._verifying=set()
        self._active_key=None;self._execution=threading.local();self.result_check_running=False
        self.pool=ThreadPoolExecutor(max_workers=1,thread_name_prefix='web-chat-codex')

    @property
    def task(self): return self.data['tasks'][self.record['id']]

    def next_artifact_attempt_id(self,attempt):
        # Cloud retry IDs belong to the leased database attempt. A local UUID
        # would disagree with the MCP producer and block verified registration.
        if attempt!=self.record['attempt']:
            raise ValueError('웹 실행 회차가 바뀌었습니다.')
        return self.record['attempt_id']

    def request_prompt(self,message,context=None,mode='chat',receipt=None):
        prompt=super().request_prompt(message,context,mode,receipt)
        if mode=='chat':
            from worker.codex_chat_knowledge import collect_context,knowledge_prompt
            if not hasattr(self,'_knowledge'):
                self._knowledge=collect_context(self.store,self.record,self.workspace)
            prompt+=knowledge_prompt(self._knowledge)
        language={'ko':'Korean','en':'English','vi':'Vietnamese','th':'Thai'}.get(self.record.get('reply_locale'),'Korean')
        prompt+='\n[Conversation response language]\nReply in '+language+'. This is the selected web chat language, regardless of the language of the user message or earlier conversation. Use it for explanations, progress summaries and final answers. Preserve proper names and quoted source text. Do not change the language or content of the actual script, subtitles, recordings or other production assets unless the user explicitly requests that change.'
        if language=='Thai':
            prompt+='\nUse the Thai interface labels when giving instructions: ส่ง (send), ขอแก้ไขฉาก (scene edit request), สร้างบท (create script), เริ่มสร้างบทด้วยการตั้งค่านี้ (confirm settings and start), สร้างภาพ (create image), ยกเลิกงาน (cancel), ลองคำขอเดิมอีกครั้ง (retry). New scripts must use the script settings confirmation flow, not the scene edit button.'
        return prompt

    def save(self):
        # Runtime/private paths are server-only columns. The UI reads progress.
        runtime=copy.deepcopy(self.data);task=runtime['tasks'][self.record['id']]
        progress=public(task)
        reply=next((m['text'] for m in reversed(runtime.get('messages',[])) if m.get('role')=='assistant' and m.get('attempt')==self.record['attempt']),None)
        if task.get('_reply_attempt')==self.record['attempt']:reply=task.get('reply')
        try:
            ok,_=self.store.request('POST','rpc/std_ai_chat_publish',body={
                'p_id':self.record['id'],'p_worker':self.worker_id,'p_lease':self.record['lease_token'],'p_attempt':self.record['attempt'],
                'p_state':task['state'],'p_runtime':runtime,'p_progress':progress,'p_reply':reply,'p_cli':runtime.get('thread_id')})
            if not ok:self.lost_lease=True
            else:self.last_contact=time.monotonic()
        except Exception:
            # A lost acknowledgement never grants a new execution lease.
            logging.warning('Web chat progress publication deferred (%s)',self.record['id'])
            owner=self._owners.get((self.record['id'],self.record['attempt']))
            if task.get('_job_name') and owner is not None and owner.process is None:
                # Do not start a process whose ownership receipt was not acknowledged.
                self.lost_lease=True

    def check_cancel(self):
        if self.lost_lease or self.service_stop.is_set() or time.monotonic()-self.last_contact>65:
            raise ChatCancelled()
        super().check_cancel()

    def monitor(self):
        last_renew=0
        while not self.monitor_stop.wait(1.5):
            try:
                rows,_=self.store.request('GET','std_ai_chat_requests',params={
                    'select':'cancel_requested,lease_token,state,attempt','id':'eq.'+self.record['id'],'limit':'1'})
                current=rows[0] if rows else {}
                if current.get('lease_token')!=self.record['lease_token'] or current.get('attempt')!=self.record['attempt']:
                    self.lost_lease=True;continue
                if current.get('cancel_requested'):
                    self._controls.setdefault((self.record['id'],self.record['attempt']),threading.Event()).set()
                    if self.task['state'] not in TERMINAL:self.phase(self.record['id'],'cancelling','웹에서 취소 요청을 받았습니다.')
                if time.monotonic()-last_renew>10:
                    with self.lock:self.save()
                    self.heartbeat('working');last_renew=time.monotonic()
            except Exception:logging.warning('Web chat control read deferred (%s)',self.record['id'])

    def heartbeat(self,status='online'):
        self.store.request('POST','std_ai_chat_workers',params={'on_conflict':'id'},prefer='resolution=merge-duplicates',body={
            'id':self.worker_id,'label':'이 컴퓨터의 대본·이미지 워커' if self.worker_id.startswith('script-') else '이 컴퓨터의 통합워커','pid':os.getpid(),'heartbeat_at':datetime.now(timezone.utc).isoformat(),'status':status})

    def verify_owner(self):
        context=self.record.get('context')
        if context and self.record['mode']!='chat':
            rows,_=self.store.request('GET','std_projects',params={'select':'id,status','id':'eq.'+context['project_id'],
                'employee_email':'eq.'+self.record['owner_email'],'limit':'1'})
            if not rows or rows[0]['status'] in ('canceled','cancelled'):raise ValueError('프로젝트 소유권 또는 실행 상태가 바뀌었습니다.')

    def prepare_question_context(self):
        # Own blocking DB/history/git reads so cancellation stops this request's
        # read-only preparation, never a shared app or another user's work.
        record={k:self.record[k] for k in ('id','owner_email','created_at','message','context')}
        command=[sys.executable,'-X','utf8','-u','-m','worker.codex_chat_context']
        bundle=None
        for event in self.stream(command,json.dumps({'record':record,'workspace':str(self.workspace)},ensure_ascii=False)):
            self.check_cancel()
            if event.get('type')=='context.ready':bundle=event.get('bundle')
        self.check_cancel()
        if not isinstance(bundle,dict) or bundle.get('contract')!='ai_chat_knowledge/v1':
            raise ValueError('대화 문맥 조회 결과를 확인하지 못했습니다.')
        key=(self.record['id'],self.record['attempt']);owner=self._owners.get(key)
        if owner:
            if not owner.stop():raise ValueError('대화 문맥 조회 프로세스 종료를 확인하지 못했습니다.')
            owner.close();self._owners.pop(key,None)
        self.task.pop('_job_name',None)
        return bundle

    def question(self):
        from worker.codex_chat_dispatch import plan_path, dispatch_prompt, bind_scene_command
        identity=self.record['id'];attempt=self.record['attempt'];key=(identity,attempt)
        self._active_key=key;self._running.add(key);self._execution.key=key;self._execution.event=self._controls.setdefault(key,threading.Event())
        self.task.update(attempt=attempt,_attempt_id=self.record['attempt_id'],_artifact_attempt=attempt)
        try:
            self.check_cancel();self.phase(identity,'working','대화 자료를 확인하고 있습니다.')
            self._knowledge=self.prepare_question_context()
            self.check_cancel()
            self.phase(identity,'working','통합워커에서 Codex가 답변하고 있습니다.')
            executable=shutil.which(os.getenv('CODEX_EXECUTABLE','codex')) or 'codex'
            dispatch=plan_path(self);dispatch.parent.mkdir(parents=True,exist_ok=True)
            # The directory belongs to this request/attempt, including on an output junction.
            command=[executable,'--ask-for-approval','never','exec','--sandbox','workspace-write','--add-dir',str(dispatch.parent),'-c','sandbox_workspace_write.network_access=true','--color','never','-C',str(self.workspace),'--json']
            from worker.chat_guidance_mcp import tool_arguments
            command+=tool_arguments(self.workspace,self.record['owner_email'])
            from worker.chat_codex_model import question_model_arguments
            command+=question_model_arguments(self.data.get('thread_id'))
            command+=['-'];output=[];failed=False
            prompt=self.request_prompt(self.record['message'],self.record.get('context'),'chat')+dispatch_prompt(self,dispatch)
            prompt+='\n[지침 원문 직접 읽기]\n문서 발췌로 충분하면 바로 답하라. 추가 원문이 필요하면 air_studio_guidance_v1의 list_guidance/search_guidance/read_guidance 읽기 전용 도구를 사용하라. 문서 조회를 셸 실행으로 돌리지 마라. read_guidance의 next_line으로 이어 읽을 수 있다. 이 도구는 승인된 에어스튜디오 지침만 읽고 파일 변경이나 제작을 수행하지 않는다.'
            for event in self.stream(command,prompt):
                self.check_cancel()
                if event.get('type')=='thread.started':self.data['thread_id']=event.get('thread_id');self.save()
                if event.get('type') in ('turn.failed','error'):failed=True
                item=event.get('item') or {}
                if event.get('type')=='item.completed' and item.get('type')=='agent_message':output.append(str(item.get('text') or ''))
            if failed or not output:raise ValueError('Codex 답변 실행에 실패했습니다.')
            if dispatch.is_file():
                owner=self._owners.get(key)
                if owner and not owner.stop():raise ValueError(owner.blocked_reason or '작업 인계 전 실행 종료를 확인하지 못했습니다.')
                self._owners.pop(key,None)
                self.check_cancel()
                if bind_scene_command(self,dispatch):
                    self.task['_dispatch_reply']='\n\n'.join(output)
                    self.phase(identity,'checking',str(self.record['context']['scene_number'])+'씬 지시 저장·대상 확인 완료 · 실행 준비')
                    return
            # CLI agent messages also include interim "I'll check" commentary.
            # Deliver the actual final response, as the desktop conversation does.
            self.phase(identity,'completed','Codex 답변 완료',reply=output[-1],finished_at=time.time(),_execution_stopped=True,_reply_attempt=attempt)
        finally:
            self._running.discard(key);self._execution.key=None
            owner=self._owners.get(key)
            if owner and owner.active_count()==0:
                owner.stopped=True;owner.close();self.task['_execution_stopped']=True;self.save()

    def production(self):
        identity=self.record['id'];attempt=self.record['attempt'];key=(identity,attempt)
        self._active_key=key;self._running.add(key)
        directory=(self.root/identity/str(attempt)).resolve()
        directory.mkdir(parents=True,exist_ok=True)
        def finish_owned():
            owner=self._owners.get(key)
            if owner and not owner.stopped and not owner.stop():raise ValueError(owner.blocked_reason or '작업 프로세스 종료를 확인하지 못했습니다.')
            self.task['_execution_stopped']=True;self.save()
        try:
            self.check_cancel()
            self.phase(identity,'working','대본워커에서 '+('대본을 생성하고 있습니다.' if self.record['mode']=='script_generate' else '실제 이미지를 생성하고 있습니다.'))
            result=None
            if self.record['mode']=='script_generate':
                command=[sys.executable,'-u','-m','worker.codex_chat_production']
                for event in self.stream(command,json.dumps(self.record,ensure_ascii=False)):
                    self.check_cancel()
                    if event.get('type')=='production.stage':self.phase(identity,'working',str(event['detail'])[:500])
                    if event.get('type')=='production.error':raise ValueError(str(event.get('detail') or '쇼핑쇼츠 대본·원본 확인에 실패했습니다.')[:1000])
                    if event.get('type')=='production.result':result=event.get('result')
                finish_owned();self.check_cancel()
                if not result or result.get('request_id')!=identity or result.get('attempt')!=attempt or not result.get('script'):raise ValueError('대본 생성 결과를 확인하지 못했습니다.')
                rows,_=self.store.request('GET','script_worker_jobs',params={'select':'id,status,candidate,job_record','id':'eq.'+result['job_id'],'limit':'1'})
                candidate=rows[0].get('candidate',{}) if rows else {}
                saved=candidate.get('action_script') or candidate.get('script')
                if not rows or rows[0]['status']!='awaiting_approval' or rows[0]['job_record'].get('ai_chat_request_id')!=identity or saved!=result['script'] or hashlib.sha256(saved.encode()).hexdigest()!=result['sha256']:raise ValueError('저장된 대본 재조회가 생성 결과와 다릅니다.')
                reply='대본 초안을 생성하고 저장했습니다. 아래 작업 카드에서 전체 대본을 확인할 수 있습니다.'
            else:
                from worker.codex_chat_images import image_prompt,register_image,verify_native_generation,script_source,native_image_result,bind_rejected_native_candidate
                executable=shutil.which(os.getenv('CODEX_EXECUTABLE','codex')) or 'codex'
                command=[executable,'--ask-for-approval','never','exec','--sandbox','workspace-write','--add-dir',str(directory),'-c','sandbox_workspace_write.network_access=true','--color','never','-C',str(self.workspace),'--json','-']
                source=script_source(self)
                if (source or {}).get('shopping_handoff',{}).get('shot_role')=='product_original':
                    from worker.shopping_product_visuals import prepare_original
                    from worker.codex_chat_images import register_verified_image
                    path,info=prepare_original(self,source,directory)
                    finish_owned();self.check_cancel()
                    result=register_verified_image(self,path,info)
                elif (source or {}).get('shopping_handoff',{}).get('exact_wearing_reuse') is True:
                    from worker.shopping_wearing_source import prepare_reuse
                    from worker.codex_chat_images import register_verified_image
                    path,info=prepare_reuse(self,source,directory)
                    finish_owned();self.check_cancel()
                    result=register_verified_image(self,path,info)
                elif (source or {}).get('shopping_handoff',{}).get('shot_role')=='product_detail':
                    from worker.shopping_detail_source import prepare_detail
                    from worker.codex_chat_images import register_verified_image
                    path,info=prepare_detail(self,source,directory)
                    finish_owned();self.check_cancel()
                    result=register_verified_image(self,path,info)
                else:
                    bind_rejected_native_candidate(self,source,directory)
                    for path in (source or {}).get('shopping_handoff',{}).get('referenced_image_paths',[]):
                        resolved=Path(path).resolve()
                        if not resolved.is_relative_to((self.workspace/'output/codex-local-console').resolve()) or not resolved.is_file():raise ValueError('검수된 쇼핑 원본 파일 범위가 다릅니다.')
                        command[-1:-1]=['--image',str(resolved)]
                    failed=False;native_calls=set()
                    for event in self.stream(command,image_prompt(self.record,directory,source)):
                        self.check_cancel()
                        if event.get('type')=='thread.started':self.task['_production_thread_id']=event.get('thread_id');self.save()
                        if event.get('type') in ('turn.failed','error'):failed=True
                        item=event.get('item') or {}
                        if item.get('type')=='image_generation' and event.get('type')=='item.completed':native_calls.add(item.get('id'))
                        if event.get('type')=='item.started' and item.get('type')=='image_generation':self.phase(identity,'working','기본 이미지 도구에서 생성 중입니다.')
                    finish_owned()
                    if failed:raise ValueError('기본 이미지 생성 실행에 실패했습니다.')
                    # The native event stream is independent evidence, not a model-written receipt.
                    manifest=native_image_result(directory,self.record)
                    native=verify_native_generation(self.task.get('_production_thread_id'),manifest.get('sha256'))
                    self.task['_native_image_receipt']=native;self.save()
                    result=register_image(self,directory)
                reply=('원본 상세/착장 자산·실제 파일 검증·저장소 등록을 확인했습니다. 새 AI 생성이 아닌 원본 활용 이미지입니다.' if result.get('generation_tool') in ('source_photo_crop','reviewed_asset_reuse') else '이미지 생성·파일 검증·저장소 등록을 확인했습니다. 새 이미지 후보를 아래에서 확인할 수 있습니다.')
            self.check_cancel()
            self.phase(identity,'completed','대본 초안 저장 완료' if self.record['mode']=='script_generate' else '새 이미지 후보 등록 완료',result=result,reply=reply,_reply_attempt=attempt,finished_at=time.time(),_execution_stopped=True)
        finally:
            self._running.discard(key)
            owner=self._owners.get(key)
            if owner and (owner.stopped or owner.stop()):
                # stream() can already have stopped the tree on cancellation/failure.
                # Persist that acknowledgement before reconciling the script reservation.
                self.task['_execution_stopped']=True;self.save()
            if self.record['mode']=='script_generate' and self.task.get('state')!='completed' and self.task.get('_execution_stopped'):
                # Retain a partial candidate, but never leave a cancelled child marked running.
                shopping=(((self.record.get('receipt') or {}).get('settings') or {}).get('shopping') or {}).get('contract')=='shopping_video_settings/v1'
                job_id=uuid.uuid5(uuid.UUID(identity),'shopping-plan' if shopping else str(attempt)).hex
                try:
                    from worker.script_store_recovery import can_reconcile_child
                    directory=self.workspace/'output/codex-local-console'/job_id
                    if not can_reconcile_child(directory):
                        logging.warning('Script child conflict recovery retained; remote termination skipped (%s)',identity)
                    else:
                        bundle=self.store.get(job_id)
                        if bundle['job'].get('ai_chat_request_id')==identity and bundle['job']['status'] in ('running','queued'):
                            bundle['job'].update(status='interrupted',stage='AI채팅 실행 종료 · 부분 결과 보존',updated_at=time.time())
                            revision=self.store.save(bundle)
                            bundle['job']['storage_revision']=revision
                            target=self.workspace/'output/codex-local-console'/job_id/'job.json'
                            target.parent.mkdir(parents=True,exist_ok=True)
                            temporary=target.with_suffix('.chat-stop.tmp')
                            temporary.write_text(json.dumps(bundle['job'],ensure_ascii=False),encoding='utf-8')
                            temporary.replace(target)
                except ValueError:pass  # A failed initial reservation has no child record.
                except Exception:logging.warning('Script child termination record needs recovery (%s)',identity)

    def version(self):
        from worker.codex_chat_versions import cached_video,select_version
        from imageio_ffmpeg import count_frames_and_secs
        identity=self.record['id'];action=self.record['action']
        rows,_=self.store.request('GET','std_ai_chat_requests',params={'select':'runtime,state,attempt',
            'id':'eq.'+self.record['parent_request_id'],'owner_email':'eq.'+self.record['owner_email'],'limit':'1'})
        parent=rows[0] if rows else {}
        if parent.get('state')!='completed' or parent.get('attempt')!=action['expected_attempt']:raise ValueError('원래 작업 회차가 바뀌었습니다.')
        target=parent['runtime']['tasks'][self.record['parent_request_id']]
        self.phase(identity,'reviewing','선택할 영상의 실제 파일을 검증하고 있습니다.')
        self.check_cancel();path=cached_video(self.store,target,self.root,action['version'])
        frames,duration=count_frames_and_secs(str(path))
        if frames<=0 or duration<=0:raise ValueError('보관된 영상을 디코딩하지 못했습니다.')
        self.check_cancel()
        selection=select_version(self.store,target,action['version'],action['expected_revision'])
        self.phase(identity,'completed','이전 영상 복원 확인' if action['version']=='before' else '수정본 재적용 확인',selection=selection,finished_at=time.time(),_execution_stopped=True)

    def execute(self):
        identity=self.record['id'];attempt=self.record['attempt']
        self._execution.key=(identity,attempt)
        self._execution.event=self._controls.setdefault((identity,attempt),threading.Event())
        monitor=threading.Thread(target=self.monitor,daemon=True);monitor.start()
        try:
            self.verify_owner()
            if self.record.get('cancel_requested'):
                self.task.update(attempt=attempt,state='cancelling');self.finish_cancel(identity,attempt);return
            if self.record.get('runtime') and not self.task.get('_execution_stopped') and self.task.get('_job_name'):
                previous_worker=self.record['runtime'].get('_worker_id')
                if previous_worker and previous_worker!=self.worker_id:raise ValueError('이전 컴퓨터에서 실행 종료를 확인해야 재시도할 수 있습니다.')
            if self.record['mode']=='scene_edit':
                if self.record.get('retry_from'):
                    self.task['state']=self.record['retry_from']
                    self.retry(identity,attempt-1)
                    future=self._futures.get((identity,attempt))
                    if future:future.result()
                else:
                    self.task.update(attempt=attempt,_attempt_id=self.record['attempt_id'],_artifact_attempt=attempt)
                    self.run(self.record['message'],self.record['context'],'scene_edit',self.record['receipt'],identity,attempt)
                while self.task['state'] not in TERMINAL:
                    self.check_cancel();self.refresh_results();time.sleep(.3)
            else:
                self.task.update(attempt=attempt)
                if self.record.get('retry_from'):
                    owner=self.owner_for(identity,attempt-1)
                    if owner and not owner.stop():raise ValueError(owner.blocked_reason or '이전 실행 종료를 확인하지 못했습니다.')
                    for field in ('_execution_stopped','_job_name','_reply_attempt','reply'):self.task.pop(field,None)
                if self.record['mode'] in ('script_generate','image_generate'):self.production()
                elif self.record['mode']=='version':self.version()
                else:
                    self.question()
                    if self.record['mode']=='scene_edit':
                        # Intent resolution changes neither the request ID nor its lease.
                        # run() performs the usual source, rendering and result checks.
                        for field in ('_execution_stopped','_job_name'):self.task.pop(field,None)
                        self.run(self.record['message'],self.record['context'],'scene_edit',self.record['receipt'],identity,attempt)
                        while self.task['state'] not in TERMINAL:
                            self.check_cancel();self.refresh_results();time.sleep(.3)
        except ChatCancelled:
            self.finish_cancel(identity,attempt)
            if self.service_stop.is_set() and not self.record.get('cancel_requested') and not self.lost_lease:
                self.task.update(state='interrupted',detail='통합워커 종료로 실행을 중단했습니다. 같은 요청으로 재시도할 수 있습니다.');self.save()
        except Exception as error:
            if ((self.record.get('context') or {}).get('shopping_automation') is True
                    or (((self.record.get('receipt') or {}).get('settings') or {}).get('shopping') or {}).get('contract')=='shopping_video_settings/v1'):
                # Owner-private diagnostics, omitted from public progress. Do
                # not collapse recoverable preparation errors into a blind retry.
                self.task['_production_error']={'type':type(error).__name__,'detail':str(error)[:2000]}
            self.phase(identity,'failed',str(error) if isinstance(error,ValueError) else '통합워커 실행에 실패했습니다.',finished_at=time.time())
        finally:
            try:
                rows,_=self.store.request('GET','std_ai_chat_requests',params={'select':'cancel_requested','id':'eq.'+identity,'limit':'1'})
                if rows and rows[0]['cancel_requested'] and not self.lost_lease:self.finish_cancel(identity,attempt)
            except Exception:pass
            self.monitor_stop.set();monitor.join(timeout=3)
            with self.lock:self.save()
            self.pool.shutdown(wait=True,cancel_futures=True)


class CloudChatService:
    def __init__(self,workspace,store=None,poll=3,role='integrated',jobs=None):
        self.workspace=Path(workspace);self.store=store or ScriptStore();self.poll=poll;self.stop_event=threading.Event()
        if role not in ('integrated','script'):raise ValueError('Invalid chat worker role')
        self.jobs=jobs
        self.worker_id=role+'-'+hashlib.sha256((socket.gethostname()+str(self.workspace.resolve())).encode()).hexdigest()[:24]
        self.thread=threading.Thread(target=self.run,name='integrated-web-chat',daemon=True)

    def heartbeat(self,status='online'):
        self.store.request('POST','std_ai_chat_workers',params={'on_conflict':'id'},prefer='resolution=merge-duplicates',body={
            'id':self.worker_id,'label':'이 컴퓨터의 대본·이미지 워커' if self.worker_id.startswith('script-') else '이 컴퓨터의 통합워커','pid':os.getpid(),'heartbeat_at':datetime.now(timezone.utc).isoformat(),'status':status})

    def run(self):
        last_heartbeat=0
        while not self.stop_event.is_set():
            try:
                if time.monotonic()-last_heartbeat>15:self.heartbeat();last_heartbeat=time.monotonic()
                record=None
                with self.jobs.lock if self.jobs else nullcontext():
                    if not self.jobs or not self.jobs.busy():
                        record,_=self.store.request('POST','rpc/std_ai_chat_claim',body={'p_worker':self.worker_id})
                        if record and self.jobs:self.jobs.inflight.add(record['id'])
                if record:
                    try:CloudExecutor(record,self.workspace,self.worker_id,self.store,self.stop_event).execute()
                    finally:
                        if self.jobs:
                            with self.jobs.lock:self.jobs.inflight.discard(record['id'])
            except Exception:logging.exception('Integrated web chat queue unavailable')
            self.stop_event.wait(self.poll)
        try:self.heartbeat('stopped')
        except Exception:pass

    def start(self):self.thread.start();return self
    def stop(self):self.stop_event.set();self.thread.join(timeout=15)


def start(workspace,role='integrated',jobs=None):
    if os.getenv('AIR_UNIFIED_NO_CHAT')=='1':
        # The unified parent already consumes all chat modes; an AE legacy lane
        # must never start a competing integrated-only consumer.
        class Disabled:
            def stop(self):pass
        return Disabled()
    return CloudChatService(workspace,role=role,jobs=jobs).start()

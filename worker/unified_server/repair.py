import os,json,time,sys
from pathlib import Path

class RepairMixin:
    def prepare_scene_context(self,directory):
        from worker.scene_repair_prepare import stage
        self.check_cancel()
        self.phase(self.record['id'],'working','현재 씬과 앞뒤 씬의 수정 입력을 한 번에 준비 중',last_event_at=time.time())
        # Project ownership/version was checked by verify_scene_request before
        # reading this exact project's previously source-bound recipe.
        path=stage(self.store,self.task,directory,cache_root=self.root/'chat'/'source-cache',runtime_root=self.workspace/'.runtime/scene-repair',recipes_root=self.workspace/'output/codex-cloud-chat/chat/repair-recipes')
        self.task['_source_image_binding']=json.loads(path.read_text(encoding='utf-8')).get('scene_source_image_sha256')
        self.save()
        self.check_cancel()

    def finish_local_patch(self,directory):
        from worker.scene_local_finish import prepare
        from worker.codex_chat_result import manifest_path
        prepared=prepare(directory,self.record,{**(self.task.get('_baseline') or {}),'_scene_source_sha256':self.task.get('_source_image_binding')})
        if prepared is None:return False
        self.check_cancel()
        configured=os.getenv('AIR_CHAT_WEB_ROOT')
        candidates=[Path(configured)] if configured else [self.workspace/'_dev/ai-chat-release',self.workspace]
        web_root=next((p.resolve() for p in candidates if (p/'auth-web/lib/stdAiChatServer.ts').is_file()),None)
        if web_root is None:raise ValueError('국소 수정 등록에 사용할 현재 웹 코드를 확인하세요.')
        # End the CLI's owned process before a single supervised registration.
        key=(self.record['id'],self.record['attempt']);owner=self._owners.get(key)
        if owner:
            if not owner.stop():raise ValueError(owner.blocked_reason or '이전 실행 종료 미확인')
            self._owners.pop(key,None)
        self.phase(self.record['id'],'working','국소 수정 파일·원본 버전 검증 및 씬 등록 중',last_event_at=time.time())
        plan_file,receipt_file=prepared
        command=['node',str(Path(__file__).resolve().parents[1]/'flow_scene_register.cjs'),str(plan_file),str(receipt_file)]
        for event in self.stream_in_directory(command,web_root):self.check_cancel()
        result=json.loads(receipt_file.read_text(encoding='utf-8'))
        registration=result.get('registration') or {}
        if not registration.get('db_readback_verified'):raise ValueError('국소 수정 씬 등록 결과 미확인')
        plan=json.loads(plan_file.read_text(encoding='utf-8'))
        manifest={'contract':'ai_chat_scene_result/v1','request_id':self.record['id'],
            'project_id':self.record['context']['project_id'],'scene_number':self.record['context']['scene_number'],
            'direction_revision':self.record['receipt']['draft_revision'],'kind':'video','attempt':self.record['attempt'],
            'attempt_id':self.record['attempt_id'],'asset_id':registration['asset_id'],'sha256':result['sha256'],
            'local_path':result['file'],'validation_sha256':result['sha256'],
            'review_mode':'source_observation_and_basic_file_checks','review_notes':plan['review_notes'],
            'authenticated_playback_verified':False}
        target=manifest_path(self.root,self.record['id']);target.parent.mkdir(parents=True,exist_ok=True)
        temp=target.with_suffix('.tmp');temp.write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8');temp.replace(target)
        return True

    def stream_in_directory(self,command,directory):
        # Never os.chdir(): script and integrated workers may run concurrently.
        # The existing stream retains cancellation/process-tree ownership.
        yield from self.stream(command,'',cwd=directory)

    def finish_flow_download(self,directory):
        """Consume only this leased request's actual downloaded-file handoff."""
        from worker.flow_scene_finish import digest,load_plan
        from worker.codex_chat_result import manifest_path
        directory=Path(directory).resolve();plan_file=directory/'flow-finish-plan.json'
        if not plan_file.is_file():return False
        self.check_cancel()
        plan=json.loads(plan_file.read_text(encoding='utf-8-sig'))
        context=self.record['context'];receipt=self.record['receipt']
        if (plan.get('project_id')!=context['project_id'] or plan.get('scene_number')!=context['scene_number']
                or plan.get('direction_revision')!=receipt['draft_revision']):
            raise ValueError('Flow 후처리 입력의 프로젝트·씬·지시 버전이 현재 요청과 다릅니다.')
        baseline=self.task.get('_baseline') or {}
        if (plan.get('source_prior_asset_id')!=baseline.get('asset_id')
                or plan.get('source_prior_sha256')!=baseline.get('sha256')):
            raise ValueError('Flow 후처리 입력의 이전 영상이 이 요청의 기준과 다릅니다.')
        # A model-written plan cannot borrow another request's files or execution lease.
        if not Path(plan.get('raw_file','')).resolve().is_relative_to(directory):
            raise ValueError('Flow 다운로드는 현재 요청·회차의 전용 폴더에 있어야 합니다.')
        if plan.get('transition') and not Path(plan['transition'].get('image_file','')).resolve().is_relative_to(directory):
            raise ValueError('다음 씬의 고정 프레임을 현재 작업 폴더에 보존하세요.')
        plan['owner_email']=self.record['owner_email']
        plan['request']={key:self.record[key] for key in ('id','attempt','attempt_id','lease_token')}
        plan_file.write_text(json.dumps(plan,ensure_ascii=False,indent=2),encoding='utf-8')
        load_plan(plan_file)
        configured=os.getenv('AIR_CHAT_WEB_ROOT')
        candidates=[Path(configured)] if configured else [self.workspace,self.workspace/'_dev/ai-chat-release']
        web_root=next((p.resolve() for p in candidates if (p/'auth-web/lib/stdAiChatServer.ts').is_file()
                       and (p/'auth-web/lib/stdSceneAeQueue.ts').is_file()),None)
        if web_root is None:raise ValueError('현재 웹 코드가 있는 AIR_CHAT_WEB_ROOT를 확인해야 Flow 영상을 등록할 수 있습니다.')
        key=(self.record['id'],self.record['attempt'])
        previous=self._owners.get(key)
        if previous:
            if not previous.stop():raise ValueError(previous.blocked_reason or '이전 제작 실행의 종료를 확인해야 후처리할 수 있습니다.')
            self._owners.pop(key,None)
        self.phase(self.record['id'],'working','Flow 다운로드 후 자막·고정 시계·파일 검증·씬 등록 처리 중')
        result=None
        command=[sys.executable,'-X','utf8','-m','worker.flow_scene_finish',str(plan_file),'--register','--web-root',str(web_root)]
        for event in self.stream(command,''):
            self.check_cancel()
            if event.get('contract')=='flow_scene_finish/v1':result=event
        if not result or not result.get('registration',{}).get('db_readback_verified'):
            raise ValueError('Flow 후처리의 실제 파일·씬 등록 결과를 확인하지 못했습니다.')
        output=Path(result['file']).resolve()
        if not output.is_relative_to(directory) or digest(output)!=result.get('sha256') or not result.get('full_decode_passed'):
            raise ValueError('Flow 후처리 출력이 현재 요청의 실제 검증 파일과 다릅니다.')
        self.check_cancel()
        manifest={'contract':'ai_chat_scene_result/v1','request_id':self.record['id'],
                  'project_id':context['project_id'],'scene_number':context['scene_number'],
                  'direction_revision':receipt['draft_revision'],'kind':'video','attempt':self.record['attempt'],
                  'attempt_id':self.record['attempt_id'],'asset_id':result['registration']['asset_id'],
                  'sha256':result['sha256'],'local_path':str(output),'validation_sha256':result['sha256'],
                  'finish_input_sha256':result['input_sha256'],'source_review_sha256':plan['raw_sha256'],
                  'review_notes':'생성 원본 관찰: '+plan['source_review']['notes']+
                      ' / 후처리 출력은 자막·시계·전체 디코딩·SHA·씬 선택의 기본 확인. 최종 AI 영상 검수와 인증된 웹 재생 확인은 수행하지 않았습니다.',
                  'review_mode':'source_observation_and_basic_file_checks','authenticated_playback_verified':False}
        target=manifest_path(self.root,self.record['id']);target.parent.mkdir(parents=True,exist_ok=True)
        temp=target.with_suffix('.tmp');temp.write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8');temp.replace(target)
        return True

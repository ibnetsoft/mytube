"""All-scene Flow: normal Chrome UI generation + pinned Python completed-edit download."""
from __future__ import annotations
import hashlib,json,sys
from pathlib import Path

CONTRACT='flow_chrome_python/v1'


def flow_video(job_id,spec,prompt,source,directory,current,save,reference_paths=()):
    from worker_config import PROJECT_ROOT
    from worker.flow_scene_video import FlowRetryLater,_read,_write,_run
    from worker.scene_video_generation import VideoNeedsAttention
    from scripts.flow_video_playwright import job_lock
    root=Path(PROJECT_ROOT);source=Path(source);directory=Path(directory)
    motion=spec.get('shopping_product_motion') or {}
    travel=(spec.get('execution_scope')=='shopping_product/v1' and motion.get('travel_profile')=='travel_vlog/v1'
            and motion.get('engine')=='flow' and motion.get('ai_video') is True)
    portrait=spec['aspect']=='9:16' and (travel or (spec.get('shopping_motion_policy') or {}).get('prepare_from_current_source') is True)
    if spec['aspect']!='16:9' and not portrait or spec['duration'] not in (5,8) or reference_paths:
        raise VideoNeedsAttention('Flow 자동 실행은 검토된 첫 프레임 한 장·기존 가로형 또는 쇼핑·여행 세로형·5초 또는8초 입력이 필요합니다.')
    if not current():raise VideoNeedsAttention('작업 임대 또는 씬 버전이 변경되어 실행하지 않았습니다.')
    source_sha=hashlib.sha256(source.read_bytes()).hexdigest()
    if source_sha!=spec['source']['sha256']:raise VideoNeedsAttention('현재 원화 파일이 확정 입력과 다릅니다.')
    identity=hashlib.sha256(json.dumps([job_id,spec,prompt],sort_keys=True,ensure_ascii=False).encode()).hexdigest()
    intent=directory/'flow-intent.json';receipt=directory/'flow-generation-receipt.json'
    download=directory/'flow-download.json';target=directory/'flow-original.mp4'
    if intent.exists() and _read(intent).get('input_hash')!=identity:raise VideoNeedsAttention('Flow 작업의 동결 입력이 달라졌습니다. 이전 결과를 새 입력에 사용하지 않았습니다.')
    if download.exists():
        d=_read(download)
        if d.get('status')=='downloaded_and_verified':
            if (not target.is_file() or hashlib.sha256(target.read_bytes()).hexdigest()!=d.get('sha256')
                    or d.get('input_hash')!=identity or d.get('source_sha256')!=source_sha or not d.get('full_decode_passed')):
                raise VideoNeedsAttention('이 Flow 작업에 연결된 다운로드 파일 또는 입력 해시가 다릅니다.')
            if not current():raise VideoNeedsAttention('씬 또는 작업 임대가 변경되어 결과를 연결하지 않았습니다.')
            save(provider='flow',provider_receipt=_read(receipt),download_receipt=d);return target
    runtime=root/'.runtime/flow/runtime.json'
    if not runtime.is_file():raise VideoNeedsAttention('고정 Flow Python 실행 환경이 설치되어 있지 않습니다.')
    environment=_read(runtime);python=Path(environment['python'])
    profile=Path(environment.get('profile_dir') or root/'chrome_profile_flow')
    if not python.is_file():raise VideoNeedsAttention('고정 Flow Python 실행 파일을 확인하지 못했습니다.')
    lock=root/'.runtime/flow/all-scenes-execution';lock.mkdir(parents=True,exist_ok=True)
    try:
        with job_lock(lock):
            if not current():raise VideoNeedsAttention('작업 임대가 변경되어 실행하지 않았습니다.')
            if not intent.exists():_write(intent,{'job_id':job_id,'input_hash':identity,'execution_contract':CONTRACT})
            job={'contract':CONTRACT,'job_id':job_id,'input_hash':identity,'project_name':'AIR-'+job_id,
                 'source_file':str(source.resolve()),'source_sha256':source_sha,'prompt':prompt,
                 'aspect':spec['aspect'],'seconds':spec['duration'],'candidates':1,'model':'Omni 1.2 Flash',
                 **({'shopping_portrait':True} if portrait else {})}
            job_file=directory/'flow-native-job.json'
            if job_file.exists() and _read(job_file)!=job:raise VideoNeedsAttention('고정 Flow 실행 입력이 변경되었습니다.')
            _write(job_file,job)
            route=directory/'flow-execution-route.json'
            native_state=directory/'flow-native-state.json';native=_read(native_state) if native_state.exists() else {}
            error=directory/'flow-native-error.json';reason=str(_read(error).get('reason','')) if error.exists() else ''
            accessibility_missing=any(message in reason for message in (
                'Flow accessibility document is not uniquely visible','Assigned Flow control has no public accessibility action'))
            if route.exists() or ((travel or accessibility_missing) and not native.get('submission_intent_at')):
                if native.get('submission_intent_at'):raise VideoNeedsAttention('기존 유료 접수는 다른 실행기로 다시 제출하지 않습니다.')
                from worker.flow_download_ui import desktop_available
                if not desktop_available():raise FlowRetryLater('Windows 대화형 화면이 돌아오면 기존 Flow 작업을 이어갑니다.')
                if route.exists():
                    if _read(route).get('input_hash')!=identity or _read(route).get('contract')!='pinned_flow_public_ui/v1':raise VideoNeedsAttention('Flow 실행 경로의 동결 입력이 다릅니다.')
                else:
                    _write(route,{'contract':'pinned_flow_public_ui/v1','input_hash':identity,'reason':reason,
                                  'native_submission_started':False,'profile':'chrome_profile_flow'})
                from worker.flow_pinned_public_ui import flow_video as pinned
                return pinned(job,spec,directory,root,python,runtime,current,save)
            if not receipt.exists() or _read(receipt).get('state')!='generated':
                save(phase='generating_video',execution_contract=CONTRACT)
                try:_run([sys.executable,'-X','utf8','-u','-m','worker.flow_native_ui','--job',str(job_file),'--output',str(directory),'--timeout','600'],directory,'',current,timeout=720)
                except FlowRetryLater:
                    state=directory/'flow-native-state.json'
                    data=_read(state) if state.exists() else {}
                    if data.get('submission_intent_at'):
                        save(provider='flow',provider_receipt={'state':'submission_uncertain','job_id':job_id,
                            'source_sha256':source_sha,'input_hash':identity,'project_url':data.get('project_url'),
                            'submission_intent_at':data['submission_intent_at']})
                    if data.get('status') in ('provider_activity_rejected','provider_failed'):
                        raise VideoNeedsAttention(data['reason'])
                    error=directory/'flow-native-error.json'
                    if error.exists():raise FlowRetryLater('Flow 공개 화면 자동 복구: '+str(_read(error).get('reason',''))[:600])
                    raise
            data=_read(receipt)
            from worker.flow_native_ui import project_url
            media=data.get('media_url','');project=data.get('project_url','')
            if (data.get('state')!='generated' or data.get('job_id')!=job_id or data.get('input_hash')!=identity
                    or data.get('source_sha256')!=source_sha or not project_url(media)
                    or '/edit/' not in media or media.split('/edit/')[0]!=project):
                raise VideoNeedsAttention('현재 작업에 연결된 실제 Flow 완료 영상 주소를 확인하지 못했습니다.')
            if not current():raise VideoNeedsAttention('씬 또는 작업 임대가 변경되어 다운로드하지 않았습니다.')
            completed={'contract':'flow_completed_download/v1','job_id':job_id,'input_hash':identity,
                       'source_file':str(source.resolve()),'source_sha256':source_sha,'project_url':project,
                       'media_url':media,'seconds':spec['duration']}
            completed_file=directory/'flow-completed-job.json'
            if completed_file.exists() and _read(completed_file)!=completed:raise VideoNeedsAttention('완료 영상의 다운로드 입력이 변경되었습니다.')
            _write(completed_file,completed)
            save(phase='downloading_video',provider='flow',provider_receipt=data)
            driver=Path(__file__).resolve().parents[1]/'scripts/flow_video_playwright.py'
            _run([str(python),'-X','utf8','-u',str(driver),'--profile',str(profile),
                  '--output',str(directory),'--completed-job',str(completed_file),'--runtime-config',str(runtime)],directory,'',current,timeout=180)
            d=_read(download)
            if (d.get('status')!='downloaded_and_verified' or d.get('input_hash')!=identity
                    or d.get('source_sha256')!=source_sha or not target.is_file()
                    or hashlib.sha256(target.read_bytes()).hexdigest()!=d.get('sha256') or not d.get('full_decode_passed')):
                raise VideoNeedsAttention('실제 Flow 다운로드 파일·입력 연결·전체 디코딩 검증이 일치하지 않습니다.')
            if not current():raise VideoNeedsAttention('씬 또는 작업 임대가 변경되어 결과를 연결하지 않았습니다.')
            save(provider='flow',provider_receipt=data,download_receipt=d);return target
    except ValueError as error:
        if 'already running' in str(error):raise FlowRetryLater('다른 Flow 작업이 실행 중입니다. 현재 접수 기록을 보존해 자동으로 이어갑니다.') from error
        raise

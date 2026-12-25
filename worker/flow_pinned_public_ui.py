"""Existing user-authorized persistent Python browser, public Flow UI only."""
from __future__ import annotations
import hashlib,json,re,shutil
from pathlib import Path


def flow_video(job,spec,directory,root,python,runtime,current,save):
    from worker.flow_scene_video import _read,_write,_run,FlowRetryLater
    from worker.scene_video_generation import VideoNeedsAttention
    from worker.flow_native_ui import project_url
    if not current():raise VideoNeedsAttention('Flow 작업 임대 또는 원화 버전이 변경되었습니다.')
    state_file=directory/'flow-native-state.json'
    native=_read(state_file) if state_file.exists() else {}
    if native.get('submission_intent_at'):raise VideoNeedsAttention('기존 Windows UI 유료 접수 기록은 다른 실행기로 다시 제출하지 않습니다.')
    work=directory/'pinned-public-ui';work.mkdir(exist_ok=True)
    number=spec.get('scene_number')
    if not isinstance(number,int) or number<1:
        match=re.search(r'scene-(\d+)',str(directory));number=int(match[1]) if match else 1
    request={'contract':'flow_python_video/v1','job_id':job['job_id'],'outer_input_hash':job['input_hash'],
             'project_name':job['project_name'],'source_file':job['source_file'],'source_sha256':job['source_sha256'],
             'prompt':job['prompt'],'aspect':job['aspect'],'seconds':job['seconds'],'candidates':1,
             'model':job['model'],'scene_number':number,**({'shopping_portrait':True} if job.get('shopping_portrait') is True else {})}
    if native.get('project_url'):request['flow_project_url']=native['project_url']
    else:request['create_project']=True
    job_file=work/'job.json'
    if job_file.exists() and _read(job_file)!=request:raise VideoNeedsAttention('고정 Python Flow 입력이 변경되었습니다.')
    _write(job_file,request)
    save(phase='generating_and_downloading',execution_contract=job['contract'],generation_controller='pinned_python_public_browser_ui')
    driver=Path(__file__).resolve().parents[1]/'scripts/flow_video_playwright.py'
    try:
        profile=Path(_read(runtime).get('profile_dir') or root/'chrome_profile_flow') if runtime.is_file() else root/'chrome_profile_flow'
        _run([str(python),'-X','utf8','-u',str(driver),'--profile',str(profile),
              '--output',str(work),'--job',str(job_file),'--runtime-config',str(runtime),'--timeout','600'],
             directory,'',current,timeout=780)
    except FlowRetryLater:
        state=work/'flow-generation-state.json'
        data=_read(state) if state.exists() else {}
        if data.get('status')=='credit_exhausted':
            raise VideoNeedsAttention('Flow 크레딧이 부족해 생성을 접수하지 않았습니다. 잔액을 확인한 뒤 다시 시작하세요.')
        if data.get('status') in ('provider_failed','provider_activity_rejected'):
            raise VideoNeedsAttention('Flow 공개 화면에서 실제 생성 실패가 확인됐습니다. 기존 접수를 보존했으며 다시 제출하지 않습니다.')
        raise
    data=_read(work/'flow-generation-state.json');download=data.get('download',{})
    fingerprint=hashlib.sha256(json.dumps(request,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
    raw=work/f'CUT_{number:03}-flow-original.mp4';media=data.get('media_url','');project=data.get('project_url','')
    if (data.get('input_sha256')!=fingerprint or data.get('status')!='downloaded_and_verified'
            or not data.get('submission_intent_at') or not raw.is_file() or not download.get('full_decode_passed')
            or hashlib.sha256(raw.read_bytes()).hexdigest()!=download.get('sha256')
            or not project_url(media) or '/edit/' not in media or media.split('/edit/')[0]!=project):
        raise VideoNeedsAttention('고정 Python Flow 실제 파일·완료 주소·입력·디코딩 검증이 일치하지 않습니다.')
    if not current():raise VideoNeedsAttention('현재 씬 또는 작업 임대가 변경되어 결과를 연결하지 않았습니다.')
    target=directory/'flow-original.mp4'
    if target.exists():
        if hashlib.sha256(target.read_bytes()).hexdigest()!=download['sha256']:raise VideoNeedsAttention('다른 Flow 출력 파일을 덮어쓰지 않았습니다.')
    else:shutil.copyfile(raw,target)
    receipt={'state':'generated','contract':job['contract'],'job_id':job['job_id'],'input_hash':job['input_hash'],
             'source_sha256':job['source_sha256'],'project_url':project,'media_url':media,
             'generation_controller':'pinned_python_public_browser_ui','owned_window_closed':True,
             'closure_evidence':'Pinned browser context closed in driver finally before successful process exit'}
    result={**download,'status':'downloaded_and_verified','job_id':job['job_id'],'input_hash':job['input_hash'],
            'source_sha256':job['source_sha256'],'media_url':media,'output':str(target.resolve())}
    _write(directory/'flow-generation-receipt.json',receipt);_write(directory/'flow-download.json',result)
    save(provider='flow',provider_receipt=receipt,download_receipt=result);return target

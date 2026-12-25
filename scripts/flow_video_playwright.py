"""User-requested Python/Playwright Flow driver with a dedicated persistent profile.

Uses the public website only. No Codex runtime identity, cookie export, stealth
flags, private endpoints, screenshots-as-video, or repeated paid submissions.
"""
from __future__ import annotations
import argparse
from contextlib import contextmanager
import hashlib
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.parse import urlparse


def emit(**value):
    print(json.dumps(value, ensure_ascii=False), flush=True)


def is_flow(url):
    parsed = urlparse(url)
    return parsed.scheme == 'https' and (parsed.hostname == 'flow.google.com'
        or parsed.hostname == 'labs.google' and parsed.path.startswith('/fx/tools/flow'))


def write_json(path, value):
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')
    temp.replace(path)


def observe(page, directory):
    if not is_flow(page.url):
        return {'state': 'needs_login' if 'accounts.google.com' in page.url else 'outside_flow', 'url': page.url}
    snapshot = page.locator('body').aria_snapshot()
    shot = directory / 'browser-current.png'; page.screenshot(path=str(shot))
    result={'state': 'observed', 'url': page.url, 'title': page.title(), 'snapshot': snapshot, 'screenshot': str(shot.resolve())}
    write_json(directory/'browser-current.json',result)
    return result


def source_job(path):
    job=json.loads(Path(path).read_text(encoding='utf-8-sig'))
    if job.get('contract')!='flow_python_video/v1' or job.get('candidates')!=1:
        raise ValueError('An explicit one-candidate Flow video job is required')
    if job.get('create_project') is True and not job.get('flow_project_url'):
        if not isinstance(job.get('project_name'),str) or not 1<=len(job['project_name'])<=160:
            raise ValueError('A dedicated project name is required')
    elif not is_flow(job.get('flow_project_url','')) or not re.fullmatch(r'/project/[a-f0-9-]{36}',urlparse(job['flow_project_url']).path):
        raise ValueError('Use the observed dedicated Flow project URL')
    if not (job.get('aspect')=='16:9' or job.get('aspect')=='9:16' and job.get('shopping_portrait') is True) or not isinstance(job.get('seconds'),int) or not 3<=job['seconds']<=15:
        raise ValueError('Use 3-15 second landscape or explicitly scoped shopping portrait videos')
    if not isinstance(job.get('scene_number'),int) or job['scene_number']<1 or not str(job.get('prompt') or '').strip():
        raise ValueError('The scene and its actual prompt are required')
    source=Path(job['source_file']).resolve()
    if source.suffix.lower() not in ('.png','.jpg','.jpeg') or hashlib.sha256(source.read_bytes()).hexdigest()!=job['source_sha256']:
        raise ValueError('The actual source image differs from the frozen job')
    fingerprint=hashlib.sha256(json.dumps(job,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
    return job,source,fingerprint


def verify_download(path):
    import cv2
    import imageio_ffmpeg
    path=Path(path)
    if path.suffix.lower()!='.mp4' or not path.is_file() or not 0<path.stat().st_size<=250*1024**2:
        raise ValueError('A real downloaded MP4 is required; screenshots are not video')
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),'-v','error','-i',str(path),'-f','null','-'],
                   check=True,capture_output=True,timeout=120)
    capture=cv2.VideoCapture(str(path))
    frames=int(capture.get(cv2.CAP_PROP_FRAME_COUNT));fps=capture.get(cv2.CAP_PROP_FPS)
    size=[int(capture.get(cv2.CAP_PROP_FRAME_WIDTH)),int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))];capture.release()
    if frames<=0 or not math.isfinite(fps) or fps<=0 or min(size)<=0:
        raise ValueError('Downloaded bytes are not a decodable video')
    return {'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'bytes':path.stat().st_size,
            'frames':frames,'fps':fps,'width':size[0],'height':size[1],'duration_seconds':frames/fps,'full_decode_passed':True}


def completed_source_job(path):
    job=json.loads(Path(path).read_text(encoding='utf-8-sig'))
    media=urlparse(str(job.get('media_url') or ''))
    project=urlparse(str(job.get('project_url') or ''))
    if (job.get('contract')!='flow_completed_download/v1'
            or media.scheme!='https' or media.hostname!='flow.google.com'
            or not re.fullmatch(r'/project/[a-f0-9-]{36}/edit/[a-f0-9-]{36}',media.path)
            or project.scheme!='https' or project.hostname!='flow.google.com'
            or project.path!=media.path.split('/edit/')[0]
            or media.query or media.fragment or project.query or project.fragment
            or not re.fullmatch(r'[a-f0-9-]{36}',str(job.get('job_id') or ''))
            or any(not re.fullmatch(r'[a-f0-9]{64}',str(job.get(k) or '')) for k in ('input_hash','source_sha256'))
            or job.get('seconds') not in (5,8)):
        raise ValueError('An observed source-bound completed Flow edit is required')
    source=Path(job['source_file'])
    if hashlib.sha256(source.read_bytes()).hexdigest()!=job['source_sha256']:
        raise ValueError('The frozen source changed before download')
    fingerprint=hashlib.sha256(json.dumps(job,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
    return job,fingerprint


def completed_download(page,job_file,directory):
    """Download ONLY the exact completed edit. This path has no generation click."""
    job,fingerprint=completed_source_job(job_file)
    state_file=directory/'flow-download.json';target=directory/'flow-original.mp4'
    state=json.loads(state_file.read_text(encoding='utf-8')) if state_file.exists() else {}
    if state and state.get('input_sha256')!=fingerprint:raise ValueError('Completed download binding changed')
    if target.exists():
        if state.get('status')!='downloaded_and_verified' or hashlib.sha256(target.read_bytes()).hexdigest()!=state.get('sha256'):
            raise ValueError('Preserve an unrecognized existing output; it is not a verified download')
        return state
    state.update(input_sha256=fingerprint,job_id=job['job_id'],input_hash=job['input_hash'],source_sha256=job['source_sha256'],
                 media_url=job['media_url'],status='download_intent',started_at=time.time())
    write_json(state_file,state)
    partial=directory/'flow-original.partial.mp4'
    if not partial.exists():
        page.goto(job['media_url'],timeout=60000)
        page.get_by_role('button',name='미디어 다운로드',exact=True).wait_for(timeout=45000)
        if page.url!=job['media_url']:raise ValueError('Flow navigation changed the assigned completed edit')
        (directory/'flow-completed-edit.txt').write_text(page.locator('body').aria_snapshot(),encoding='utf-8')
        page.get_by_role('button',name='미디어 다운로드',exact=True).click()
        with page.expect_download(timeout=90000) as pending:
            page.get_by_role('menuitem',name=re.compile(r'^720p\s+원본 크기$')).click()
        download=pending.value
        if download.failure():raise ValueError('Official completed-video download failed')
        if not download.suggested_filename.lower().endswith('.mp4'):raise ValueError('Flow did not return an original MP4')
        download.save_as(str(partial))
    checked=verify_download(partial)
    if checked['duration_seconds']+.04<job['seconds']:raise ValueError('Completed video is shorter than the source interval')
    partial.replace(target)
    state.update(status='downloaded_and_verified',output=str(target.resolve()),completed_at=time.time(),**checked)
    write_json(state_file,state);return state


def can_submit(state):
    # Intent is written BEFORE clicking. An uncertain click must never be retried.
    return not any(state.get(k) for k in ('submission_intent_at','submitted_at','media_url','download'))


def provider_failed(text):
    return ('동영상을 생성할 수 없습니다.' in text and '환불' in text
            and not provider_activity_rejected(text))


def provider_activity_rejected(text):
    # This is a provider rejection, not proof of an installed extension/popup.
    return ('비정상적인 활동이 감지되었습니다' in text
            or 'unusual activity detected' in text.lower())


def can_retry_failure(state,explicit_retry):
    return (explicit_retry and state.get('status')=='provider_failed'
            and not state.get('automatic_retry_prohibited')
            and bool(state.get('submitted_at')) and not state.get('retry_intent_at'))


@contextmanager
def job_lock(directory):
    """Only one process may own the submission receipt, even on a crash/retry."""
    with (Path(directory)/'.flow-generation.lock').open('a+b') as file:
        file.seek(0,2)
        if file.tell()==0:file.write(b'0');file.flush()
        file.seek(0)
        try:
            if os.name=='nt':
                import msvcrt
                msvcrt.locking(file.fileno(),msvcrt.LK_NBLCK,1)
            else:
                import fcntl
                fcntl.flock(file,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except OSError as error:
            raise ValueError('This Flow job is already running; no duplicate submission') from error
        try:yield
        finally:
            file.seek(0)
            if os.name=='nt':msvcrt.locking(file.fileno(),msvcrt.LK_UNLCK,1)
            else:fcntl.flock(file,fcntl.LOCK_UN)


def configure(page,job):
    from playwright.sync_api import expect
    fixed_veo=job['model']=='Veo 3.1 - Lite'
    if fixed_veo and job['seconds']!=8:
        raise ValueError('The observed Veo 3.1 - Lite public UI supports fixed8second720p output')
    page.get_by_role('button',name='설정 트리거',exact=True).click()
    for name in ('동영상','프레임',job['aspect'],'x1'):
        choice=page.get_by_role('radio',name=name,exact=True)
        choice.click()
        expect(choice).to_have_attribute('aria-checked','true')
    model=page.get_by_role('button',name='모델 제품군 선택',exact=True)
    if job['model'] not in model.inner_text():
        model.click()
        page.get_by_role('menuitem',name=job['model'],exact=True).click()
        expect(model).to_contain_text(job['model'])
    trigger=page.get_by_role('button',name='설정 트리거',exact=True)
    if fixed_veo:
        # This actual model has no resolution radio or duration slider.
        # Verify the public fixed settings rather than silently assuming them.
        expect(trigger).to_contain_text('720p')
        expect(trigger).to_contain_text('8초')
        model.press('Escape')
        return
    resolution=page.get_by_role('radio',name='720p',exact=True)
    resolution.click();expect(resolution).to_have_attribute('aria-checked','true')
    slider=page.get_by_role('slider',name='길이',exact=True)
    slider.press('Home')
    for _ in range(job['seconds']-3):slider.press('ArrowRight')
    expect(page.get_by_role('button',name='설정 트리거',exact=True)).to_contain_text(f"{job['seconds']}초")
    slider.press('Escape')


def complete_frame_selection(page):
    from playwright.sync_api import TimeoutError as PlaywrightTimeoutError
    heading=page.get_by_role('heading',name='프레임 이미지 선택',exact=True)
    confirm=page.get_by_role('button',name='프롬프트에 추가',exact=True)
    if confirm.is_visible():
        try:confirm.click(timeout=1500)
        except PlaywrightTimeoutError:
            # The exact selected option can auto-attach while its old confirm
            # button is disappearing. A still-open picker is a real failure.
            if heading.is_visible():raise
    heading.wait_for(state='hidden',timeout=15000)
    attached=page.get_by_role('button',name='이미지 소재',exact=True)
    attached.wait_for(state='visible',timeout=15000)
    attached.get_by_role('img',name='소재 이미지',exact=True).wait_for(state='visible',timeout=15000)


def attach_source(page,source):
    start=page.get_by_role('button',name='시작',exact=True)
    if start.count():start.click()
    else:page.get_by_role('button',name='이미지 소재',exact=True).click()
    page.get_by_role('heading',name='프레임 이미지 선택',exact=True).wait_for(state='visible',timeout=15000)
    listing=page.get_by_role('listbox',name='자산 목록',exact=True)
    # A newly created project's empty picker has no listbox until upload.
    item=listing.get_by_role('option',name=source.name,exact=True)
    if not item.count():
        with page.expect_file_chooser(timeout=15000) as chooser:
            page.get_by_role('button',name='미디어 업로드',exact=True).click()
        chooser.value.set_files(str(source))
    item.wait_for(state='visible',timeout=90000)
    item.click()
    # Existing options attach immediately; newly uploaded selections can need
    # the explicit confirmation. Both states were observed in the public UI.
    complete_frame_selection(page)


def projects_home(page):
    create=page.get_by_role('button',name='새 프로젝트',exact=True)
    if not create.is_visible():
        page.get_by_role('tab',name='프로젝트',exact=True).wait_for(state='visible',timeout=45000)
        skip=page.get_by_role('button',name='Skip',exact=True)
        if skip.is_visible():skip.click()
        page.get_by_role('tab',name='프로젝트',exact=True).click()
    create.wait_for(state='visible',timeout=45000)


def generate_download(page,job_file,directory,timeout=600,retry_confirmed_failure=False):
    from playwright.sync_api import expect
    job,source,fingerprint=source_job(job_file)
    state_file=directory/'flow-generation-state.json';state=json.loads(state_file.read_text(encoding='utf-8')) if state_file.exists() else {}
    if state and state.get('input_sha256')!=fingerprint:
        raise ValueError('Frozen inputs changed; existing paid submission is preserved')
    state.update(input_sha256=fingerprint,scene_number=job['scene_number'])
    target=directory/f"CUT_{job['scene_number']:03}-flow-original.mp4"
    if state.get('download'):
        checked=verify_download(target)
        if checked['sha256']!=state['download']['sha256']:raise ValueError('Saved download changed')
        emit(state='downloaded_and_verified',reused=True,file=str(target.resolve()),**checked);return
    project_url=state.get('project_url') or job.get('flow_project_url')
    if not project_url:
        if state.get('project_creation_intent_at'):
            raise ValueError('Project creation acknowledgement is uncertain; inspect the existing project instead of creating another')
        page.goto('https://flow.google.com/',timeout=60000)
        projects_home(page)
        state['project_creation_intent_at']=time.time();write_json(state_file,state)
        page.get_by_role('button',name='새 프로젝트',exact=True).click()
        page.wait_for_url(re.compile(r'https://flow\.google\.com/project/[a-f0-9-]{36}$'),timeout=30000)
        project_url=page.url;state['project_url']=project_url;write_json(state_file,state)
    else:
        state['project_url']=project_url
        page.goto(project_url,timeout=60000)
    page.get_by_role('textbox',name='무엇을 만들고 싶으신가요?',exact=True).wait_for(state='visible',timeout=45000)
    title=page.get_by_role('textbox',name='수정 가능한 텍스트',exact=True)
    if title.input_value()!=job['project_name']:
        title.fill(job['project_name']);title.press('Enter')
    # Flow can discard a refunded failure card after reload. Only an actual
    # saved failure snapshot, SHA-bound to this job's receipt, permits one new
    # request; an uncertain timeout never does.
    proof=directory/'provider-failure.txt'
    retry_saved_failure=(can_retry_failure(state,retry_confirmed_failure) and proof.is_file()
                         and hashlib.sha256(proof.read_bytes()).hexdigest()==state.get('failure_evidence_sha256')
                         and provider_failed(proof.read_text(encoding='utf-8')))
    if can_submit(state) or retry_saved_failure:
        if page.get_by_role('img',name='생성된 동영상 썸네일',exact=True).count():
            raise ValueError('This project already contains a generated video; refusing another paid submission')
        if retry_saved_failure:
            # Wait for gallery hydration before ruling out an active attempt.
            page.get_by_role('group',name=source.name,exact=True).wait_for(state='visible',timeout=15000)
            if page.get_by_role('group').count()!=1:
                raise ValueError('Another media/attempt is visible; inspect it before any retry')
        emit(state='configuring_video',scene_number=job['scene_number'])
        configure(page,job)
        emit(state='attaching_source',source_name=source.name)
        if source_job(job_file)[2]!=fingerprint:raise ValueError('Input changed before source upload')
        attach_source(page,source)
        prompt=page.get_by_role('textbox',name='무엇을 만들고 싶으신가요?',exact=True)
        prompt.fill(job['prompt'])
        expect(page.get_by_role('button',name='설정 트리거',exact=True)).to_contain_text(f"{job['seconds']}초")
        expect(page.get_by_role('button',name='설정 트리거',exact=True)).to_contain_text('x1')
        page.screenshot(path=str(directory/'configured-before-submit.png'))
        if source_job(job_file)[2]!=fingerprint:raise ValueError('Input changed before paid submission')
        if page.get_by_text(re.compile(r'크레딧(?:이|이 더)?\s*부족|크레딧 부족 경고|insufficient credits|not enough credits',re.I)).first.is_visible():
            state.update(status='credit_exhausted')
            write_json(state_file,state)
            raise ValueError('Insufficient Flow credits; generation was not submitted')
        if retry_saved_failure:
            state.update(status='retry_intent',retry_intent_at=time.time(),retry_submission_type='confirmed_refunded_failure_after_reload')
            retry_confirmed_failure=False
        else:
            state.update(status='submission_intent',submission_intent_at=time.time(),source_sha256=job['source_sha256'])
        write_json(state_file,state)
        page.get_by_role('button',name='생성 시작',exact=True).click(timeout=15000)
        state.update(status='retry_submitted' if retry_saved_failure else 'submitted',submitted_at=time.time());write_json(state_file,state)
        emit(state=state['status'],scene_number=job['scene_number'],project_url=page.url,candidates=1)
    else:
        emit(state='recovering_existing_submission',project_url=page.url)
    completed=page.get_by_role('img',name='생성된 동영상 썸네일',exact=True)
    deadline=time.monotonic()+timeout;last_report=0
    while not completed.count():
        cards=page.get_by_role('group')
        if provider_activity_rejected(page.locator('body').inner_text()):
            snapshot=page.locator('body').aria_snapshot()
            evidence=directory/'provider-activity-rejection.txt'
            evidence.write_text(snapshot,encoding='utf-8')
            page.screenshot(path=str(directory/'provider-activity-rejection.png'))
            state.update(status='provider_activity_rejected',failure_code='flow_unusual_activity',
                         failed_at=time.time(),automatic_retry_prohibited=True,
                         failure_evidence_sha256=hashlib.sha256(evidence.read_bytes()).hexdigest())
            write_json(state_file,state)
            raise RuntimeError('Flow rejected this generation for unusual activity; this does not establish an extension popup. No automatic resubmission.')
        if cards.count() and provider_failed(cards.first.inner_text()):
            snapshot=page.locator('body').aria_snapshot()
            (directory/'provider-failure.txt').write_text(snapshot,encoding='utf-8')
            page.screenshot(path=str(directory/'provider-failure.png'))
            state.update(status='provider_failed',failure_code='flow_generation_failed_refund_displayed',failed_at=time.time(),
                         failure_evidence_sha256=hashlib.sha256((directory/'provider-failure.txt').read_bytes()).hexdigest())
            write_json(state_file,state)
            if can_retry_failure(state,retry_confirmed_failure):
                retry=cards.first.get_by_role('button',name='다시 시도',exact=True)
                expect(retry).to_be_visible()
                state.update(status='retry_intent',retry_intent_at=time.time(),previous_failed_at=state['failed_at'])
                write_json(state_file,state)
                retry.click(timeout=15000)
                state.update(status='retry_submitted',submitted_at=time.time())
                write_json(state_file,state)
                emit(state='retry_submitted',reason='confirmed_provider_failure_refund',candidates=1)
                retry_confirmed_failure=False;deadline=time.monotonic()+timeout
                # Wait for the failed card to be replaced by its pending attempt.
                expect(cards.first).not_to_contain_text('동영상을 생성할 수 없습니다.',timeout=15000)
                continue
            raise RuntimeError('Flow explicitly failed this generation and displays a refund notice; no video was produced')
        if time.monotonic()>deadline:
            raise TimeoutError('Flow generation timed out; preserve the project and resume, never submit again')
        if not is_flow(page.url):raise ValueError('Flow sign-in or user action is required')
        if time.monotonic()-last_report>20:
            elapsed=round(time.time()-state.get('submitted_at',state['submission_intent_at']))
            state.update(last_poll_at=time.time(),elapsed_seconds=elapsed)
            write_json(state_file,state)
            (directory/'generation-progress.txt').write_text(page.locator('body').aria_snapshot(),encoding='utf-8')
            emit(state='waiting_for_existing_video',elapsed_seconds=elapsed)
            last_report=time.monotonic()
        time.sleep(2)
    if completed.count()!=1:raise ValueError('Cannot uniquely bind the single generated video')
    completed.click();page.wait_for_url(re.compile(r'https://flow\.google\.com/project/[a-f0-9-]+/edit/[a-f0-9-]+'),timeout=20000)
    state.update(status='generated',media_url=page.url,generated_at=state.get('generated_at') or time.time(),last_opened_at=time.time())
    write_json(state_file,state)
    page.screenshot(path=str(directory/'generated-video.png'))
    page.get_by_role('button',name='미디어 다운로드',exact=True).click()
    original=page.get_by_role('menuitem',name=re.compile(r'^720p\s+원본 크기$'))
    with page.expect_download(timeout=90000) as pending:
        original.click()
    download=pending.value
    if download.failure():raise ValueError('Official video download failed: '+str(download.failure()))
    if not download.suggested_filename.lower().endswith('.mp4'):
        raise ValueError('The official download was not an MP4')
    partial=target.with_suffix('.partial.mp4');download.save_as(str(partial))
    checked=verify_download(partial)
    if checked['duration_seconds']+.1<job['seconds']:
        raise ValueError('Generated video is shorter than the requested source interval')
    if target.exists():raise ValueError('Output already exists; preserve it instead of overwriting')
    partial.replace(target)
    state.update(status='downloaded_and_verified',download=checked,output=str(target.resolve()),completed_at=time.time())
    write_json(state_file,state)
    emit(state='downloaded_and_verified',file=str(target.resolve()),**checked)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--profile', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--interactive', action='store_true')
    parser.add_argument('--job',type=Path)
    parser.add_argument('--completed-job',type=Path,help='Download only an observed completed edit; never generate')
    parser.add_argument('--runtime-config',type=Path,help='Use the supervisor-pinned Flow Python/browser environment')
    parser.add_argument('--inspect-project',help='Read-only connectivity check of an observed dedicated project URL')
    parser.add_argument('--check-connection',action='store_true',help='Verify signed-in profile and creation controls without creating a project')
    parser.add_argument('--timeout',type=int,default=600)
    parser.add_argument('--retry-confirmed-failure',action='store_true',help='One retry only after a visible provider failure/refund notice')
    args = parser.parse_args(); args.output.mkdir(parents=True, exist_ok=True)
    if args.completed_job and (args.job or args.interactive or args.inspect_project or args.check_connection):
        raise ValueError('Completed-video download is a separate exclusive operation')
    if args.completed_job:completed_source_job(args.completed_job)
    runtime=args.runtime_config or Path(__file__).resolve().parents[1]/'.runtime/flow/runtime.json'
    if runtime.is_file():
        environment=json.loads(runtime.read_text(encoding='utf-8'))
        from importlib.metadata import version
        if version('playwright')!=environment['playwright_version']:
            raise ValueError('Use the prepared .runtime/flow Python executable; browser/runtime versions differ')
        os.environ['PLAYWRIGHT_BROWSERS_PATH']=environment['browsers_path']
    from playwright.sync_api import sync_playwright
    profile_session=args.profile.resolve().parent/'.runtime/flow/profile-session'
    profile_session.mkdir(parents=True,exist_ok=True)
    with job_lock(profile_session),sync_playwright() as playwright:
        context = playwright.chromium.launch_persistent_context(
            user_data_dir=str(args.profile.resolve()), headless=False,
            viewport={'width': 1600, 'height': 950}, accept_downloads=True)
        try:
            # Open our own tab; never repurpose a saved unrelated project draft.
            page = context.new_page()
            if args.completed_job:
                with job_lock(args.output):
                    result=completed_download(page,args.completed_job,args.output.resolve())
                emit(state='downloaded_and_verified',file=result['output'],**{k:result[k] for k in ('sha256','bytes','frames','fps','width','height','duration_seconds','full_decode_passed')})
                return
            if args.job:
                try:
                    with job_lock(args.output):
                        generate_download(page,args.job,args.output.resolve(),timeout=args.timeout,
                                          retry_confirmed_failure=args.retry_confirmed_failure)
                except Exception as error:
                    if is_flow(page.url):
                        (args.output/'failure-snapshot.txt').write_text(page.locator('body').aria_snapshot(),encoding='utf-8')
                        page.screenshot(path=str(args.output/'failure.png'))
                    emit(state='needs_attention',error=str(error)[:1600],url=page.url)
                    raise
                return
            if args.inspect_project and (not is_flow(args.inspect_project) or not re.fullmatch(r'/project/[a-f0-9-]{36}',urlparse(args.inspect_project).path)):
                raise ValueError('Inspect only an observed dedicated Flow project URL')
            page.goto(args.inspect_project or 'https://flow.google.com/', timeout=60000)
            try:
                if args.inspect_project:
                    page.get_by_role('textbox',name='무엇을 만들고 싶으신가요?',exact=True).wait_for(state='visible',timeout=45000)
                else:
                    page.get_by_role('button').first.wait_for(state='visible',timeout=45000)
            except Exception as error:
                emit(state='connectivity_failed',error=str(error)[:500],observation=observe(page,args.output))
                raise
            if args.check_connection:
                page.get_by_role('button',name=re.compile(r'^Google 계정:')).wait_for(state='visible',timeout=45000)
                projects_home(page)
                observe(page,args.output)
                emit(state='ready_for_generation',url=page.url,signed_in=True,created_project=False,submitted=False)
                return
            emit(**observe(page,args.output))
            if not args.interactive:
                return
            for line in sys.stdin:
                try:
                    command=json.loads(line); action=command['action']
                    if action=='observe': emit(**observe(page,args.output))
                    elif action=='exit': break
                    elif action=='click_role':
                        page.get_by_role(command['role'],name=command['name'],exact=command.get('exact',True)).click(timeout=10000)
                        emit(**observe(page,args.output))
                    elif action=='fill_role':
                        page.get_by_role(command['role'],name=command['name'],exact=True).fill(command['value'],timeout=10000)
                        emit(**observe(page,args.output))
                    elif action=='press_role':
                        page.get_by_role(command['role'],name=command['name'],exact=True).press(command['key'],timeout=10000)
                        emit(**observe(page,args.output))
                    elif action=='goto_project':
                        url=command['url']
                        if not is_flow(url) or not urlparse(url).path.startswith('/project/'):
                            raise ValueError('Only an observed Flow project URL is allowed')
                        page.goto(url,timeout=60000);emit(**observe(page,args.output))
                    else: raise ValueError('Unknown action')
                except Exception as error:
                    emit(state='action_failed',error=str(error)[:1200])
        finally:
            context.close()


if __name__=='__main__':
    main()

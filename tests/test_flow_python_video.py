import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess

import imageio_ffmpeg
import pytest

root=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('flow_python_video',root/'scripts/flow_video_playwright.py')
driver=importlib.util.module_from_spec(spec);spec.loader.exec_module(driver)


@pytest.fixture
def job(tmp_path):
    source=tmp_path/'source.png';source.write_bytes(b'fixture image; no production generation')
    value={'contract':'flow_python_video/v1','project_id':'fixture','scene_number':69,'candidates':1,
           'flow_project_url':'https://flow.google.com/project/11111111-1111-4111-a111-111111111111',
           'aspect':'16:9','seconds':5,'source_file':str(source),
           'source_sha256':hashlib.sha256(source.read_bytes()).hexdigest(),'prompt':'fixture motion'}
    path=tmp_path/'job.json';path.write_text(json.dumps(value),encoding='utf-8')
    return path,value


def test_frozen_source_and_settings_bind_the_request(job):
    path,value=job
    original=driver.source_job(path)[2]
    value['scene_number']=68;path.write_text(json.dumps(value),encoding='utf-8')
    assert driver.source_job(path)[2]!=original


@pytest.mark.parametrize('key,value',[('candidates',2),('seconds',2),('source_sha256','a'*64),
                                    ('flow_project_url','https://example.invalid/flow/project/123')])
def test_invalid_inputs_reject_before_any_browser_submission(job,key,value):
    path,settings=job;settings[key]=value;path.write_text(json.dumps(settings),encoding='utf-8')
    with pytest.raises(ValueError):driver.source_job(path)


@pytest.mark.parametrize('state',[{'submission_intent_at':1},{'submitted_at':2},
                                {'media_url':'actual-url'},{'download':{'sha256':'actual-sha'}}])
def test_uncertain_or_completed_submission_cannot_be_submitted_again(state):
    assert not driver.can_submit(state)


@pytest.mark.parametrize('text,expected',[
    ('죄송합니다. 동영상을 생성할 수 없습니다. 이 생성에 대한 요금이 환불됩니다.',True),
    ('Flow credits will be refunded for any failed requests.',False),
    ('동영상 생성 중 50%',False),
])
def test_actual_failure_is_distinct_from_high_demand_notice(text,expected):
    assert driver.provider_failed(text)==expected


def test_only_one_explicit_confirmed_failure_retry_is_allowed():
    state={'status':'provider_failed','submitted_at':1}
    assert driver.can_retry_failure(state,True)
    assert not driver.can_retry_failure(state,False)
    assert not driver.can_retry_failure({'status':'submitted','submitted_at':1},True)
    assert not driver.can_retry_failure(dict(state,retry_intent_at=2),True)


def test_activity_rejection_does_not_imply_popup_or_enable_refund_retry():
    actual='실패 비정상적인 활동이 감지되었습니다. 페이지를 수정하는 브라우저 확장 프로그램으로 인해 문제가 발생할 수 있습니다. 이 생성에 대한 요금이 환불됩니다.'
    assert driver.provider_activity_rejected(actual)
    assert not driver.provider_failed('동영상을 생성할 수 없습니다. '+actual)
    assert not driver.provider_activity_rejected('동영상 생성 중 50%')
    assert not driver.provider_activity_rejected('브라우저 확장 프로그램')
    assert not driver.can_retry_failure({'status':'provider_activity_rejected','submitted_at':1},True)
    assert not driver.can_retry_failure({'status':'provider_failed','submitted_at':1,'automatic_retry_prohibited':True},True)


def test_completed_download_rejects_foreign_scope_and_changed_source(tmp_path):
    source=tmp_path/'source.png';source.write_bytes(b'fixture')
    project='https://flow.google.com/project/11111111-1111-4111-a111-111111111111'
    job={'contract':'flow_completed_download/v1','job_id':'22222222-2222-4222-a222-222222222222',
         'input_hash':'a'*64,'source_sha256':hashlib.sha256(source.read_bytes()).hexdigest(),
         'source_file':str(source),'project_url':project,'media_url':project+'/edit/33333333-3333-4333-a333-333333333333','seconds':5}
    path=tmp_path/'job.json';path.write_text(json.dumps(job))
    assert driver.completed_source_job(path)[0]==job
    changed={**job,'media_url':job['media_url'].replace('flow.google.com','example.invalid')}
    path.write_text(json.dumps(changed))
    with pytest.raises(ValueError):driver.completed_source_job(path)
    path.write_text(json.dumps(job));source.write_bytes(b'changed')
    with pytest.raises(ValueError,match='source changed'):driver.completed_source_job(path)


def test_job_lock_rejects_another_owner_and_releases_after_failure(tmp_path):
    with pytest.raises(RuntimeError):
        with driver.job_lock(tmp_path):
            with pytest.raises(ValueError,match='already running'):
                with driver.job_lock(tmp_path):
                    pytest.fail('A duplicate job acquired the same submission state')
            raise RuntimeError('simulated interruption before generation')
    with driver.job_lock(tmp_path):
        pass


def test_real_mp4_decodes_and_png_is_not_accepted_as_video(tmp_path):
    video=tmp_path/'raw.mp4'
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),'-hide_banner','-v','error','-f','lavfi',
                    '-i','color=c=blue:s=64x36:r=24','-t','0.5','-an','-c:v','libx264',str(video)],check=True)
    result=driver.verify_download(video)
    assert result['frames']==12 and result['fps']==24 and result['full_decode_passed']
    fake=tmp_path/'screenshot.mp4';fake.write_bytes(b'not actual MP4')
    with pytest.raises(subprocess.CalledProcessError):driver.verify_download(fake)


@pytest.mark.parametrize('confirm_required',[False,True])
def test_actual_browser_asset_listbox_handles_both_observed_attachment_states(tmp_path,confirm_required):
    from playwright.sync_api import sync_playwright
    # Regression for the two actual pre-submit failures: listbox vs list, and
    # an existing option that closes the picker without a confirmation button.
    html='''<button id="start" onclick="document.getElementById('picker').hidden=false">시작</button>
    <section id="picker" hidden><h2>프레임 이미지 선택</h2>
    <div role="listbox" aria-label="자산 목록"><div role="option" onclick="choose()">CUT_069.png</div></div>
    <button id="confirm" onclick="attach()">프롬프트에 추가</button></section>
    <script>
    function attach(){document.getElementById('picker').remove();document.getElementById('start').outerHTML='<button aria-label="이미지 소재">이미지 소재<img alt="소재 이미지" width="20" height="20"></button>'}
    function choose(){if(!CONFIRM)attach()}
    </script>'''.replace('CONFIRM',str(confirm_required).lower())
    with sync_playwright() as playwright:
        browser=playwright.chromium.launch(headless=True)
        try:
            page=browser.new_page();page.set_content(html)
            driver.attach_source(page,tmp_path/'CUT_069.png')
            assert page.get_by_role('button',name='이미지 소재',exact=True).count()==1
            assert page.get_by_role('heading',name='프레임 이미지 선택',exact=True).count()==0
        finally:browser.close()


def test_fresh_empty_project_uploads_before_asset_listbox_exists(tmp_path):
    from playwright.sync_api import sync_playwright
    source=tmp_path/'CUT_069.png';source.write_bytes(b'upload fixture, not production artwork')
    html='''<button onclick="document.getElementById('picker').hidden=false">시작</button>
    <section id="picker" hidden><h2>프레임 이미지 선택</h2><p>애셋이 없습니다.</p>
    <button onclick="document.getElementById('file').click()">미디어 업로드</button>
    <input id="file" type="file" hidden onchange="uploaded()"><div id="items"></div></section>
    <script>
    function uploaded(){document.getElementById('items').innerHTML='<div role="listbox" aria-label="자산 목록"><div role="option" onclick="attach()">CUT_069.png</div></div>'}
    function attach(){document.getElementById('picker').remove();document.body.insertAdjacentHTML('beforeend','<button aria-label="이미지 소재">이미지 소재<img alt="소재 이미지" width="20" height="20"></button>')}
    </script>'''
    with sync_playwright() as playwright:
        browser=playwright.chromium.launch(headless=True)
        try:
            page=browser.new_page();page.set_content(html)
            driver.attach_source(page,source)
            assert page.get_by_role('button',name='이미지 소재',exact=True).count()==1
        finally:browser.close()


def test_portrait_driver_requires_explicit_shopping_scope(job):
    path,value=job;value['aspect']='9:16';path.write_text(json.dumps(value),encoding='utf-8')
    with pytest.raises(ValueError):driver.source_job(path)
    value['shopping_portrait']=True;path.write_text(json.dumps(value),encoding='utf-8')
    assert driver.source_job(path)[0]['aspect']=='9:16'

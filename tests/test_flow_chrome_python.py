import hashlib,json
from pathlib import Path
from unittest.mock import Mock
import pytest
from worker import flow_chrome_python as automatic
from worker import flow_scene_video as flow
from worker.scene_video_generation import VideoNeedsAttention

JOB='11111111-1111-4111-a111-111111111111'
PROJECT='https://flow.google.com/project/22222222-2222-4222-a222-222222222222'
MEDIA=PROJECT+'/edit/33333333-3333-4333-a333-333333333333'


@pytest.fixture
def fixture(tmp_path,monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1]/'worker'))
    import worker_config
    monkeypatch.setattr(worker_config,'PROJECT_ROOT',tmp_path)
    runtime=tmp_path/'.runtime/flow';runtime.mkdir(parents=True)
    python=tmp_path/'pinned-python';python.write_bytes(b'fixture executable; not run')
    (runtime/'runtime.json').write_text(json.dumps({'python':str(python)}))
    source=tmp_path/'source.png';source.write_bytes(b'fixture source, not production artwork')
    spec={'provider':'flow','execution_contract':automatic.CONTRACT,'aspect':'16:9','duration':5,
          'source':{'sha256':hashlib.sha256(source.read_bytes()).hexdigest()}}
    saved=[]
    return tmp_path,source,spec,saved,lambda **kw:saved.append(kw)


def simulate(directory,command,foreign=False):
    job=json.loads((directory/'flow-native-job.json').read_text(encoding='utf-8'))
    if 'worker.flow_native_ui' in command:
        receipt={'state':'generated','job_id':JOB,'input_hash':job['input_hash'],'source_sha256':job['source_sha256'],
                 'project_url':PROJECT,'media_url':MEDIA if not foreign else 'https://example.invalid/edit'}
        (directory/'flow-generation-receipt.json').write_text(json.dumps(receipt))
    else:
        # Fixture receipt verifies orchestration only; actual decode has its own tests.
        raw=directory/'flow-original.mp4';raw.write_bytes(b'fixture media, never production')
        (directory/'flow-download.json').write_text(json.dumps({'status':'downloaded_and_verified','sha256':hashlib.sha256(raw.read_bytes()).hexdigest(),
            'input_hash':job['input_hash'],'source_sha256':job['source_sha256'],'full_decode_passed':True}))


def test_all_scene_dispatch_uses_native_chrome_and_completed_download(fixture,monkeypatch):
    d,source,spec,saved,save=fixture;commands=[]
    def execute(command,*args,**kwargs):commands.append(command);simulate(d,command)
    monkeypatch.setattr(flow,'_run',execute)
    monkeypatch.setattr(flow,'_gui_command',Mock(side_effect=AssertionError('Standalone browser CLI is not this operator')))
    result=flow.flow_video(JOB,spec,'fixed camera fixture',source,d,lambda:True,save)
    assert result==d/'flow-original.mp4' and len(commands)==2
    assert 'worker.flow_native_ui' in commands[0]
    assert '--completed-job' in commands[1] and '--job' not in commands[1]
    assert commands[1][0]==str(d/'pinned-python')
    completed=json.loads((d/'flow-completed-job.json').read_text(encoding='utf-8'))
    assert completed['media_url']==MEDIA and completed['seconds']==5
    assert completed['source_sha256']==spec['source']['sha256']
    commands.clear()
    assert flow.flow_video(JOB,spec,'fixed camera fixture',source,d,lambda:True,save)==result
    assert commands==[]  # Restart reuses verified bytes without browser/generation.
    with pytest.raises(VideoNeedsAttention,match='동결 입력'):
        flow.flow_video(JOB,spec,'changed prompt',source,d,lambda:True,save)
    with pytest.raises(VideoNeedsAttention,match='임대'):
        flow.flow_video(JOB,spec,'fixed camera fixture',source,d,lambda:False,save)


def test_foreign_completed_edit_cannot_be_downloaded(fixture,monkeypatch):
    d,source,spec,saved,save=fixture;commands=[]
    def execute(command,*args,**kwargs):commands.append(command);simulate(d,command,foreign=True)
    monkeypatch.setattr(flow,'_run',execute)
    with pytest.raises(VideoNeedsAttention,match='완료 영상 주소'):
        automatic.flow_video(JOB,spec,'fixture',source,d,lambda:True,save)
    assert len(commands)==1 and not (d/'flow-completed-job.json').exists()


def test_lost_lease_after_generation_prevents_download(fixture,monkeypatch):
    d,source,spec,saved,save=fixture;valid=True;commands=[]
    def execute(command,*args,**kwargs):
        nonlocal valid
        commands.append(command);simulate(d,command);valid=False
    monkeypatch.setattr(flow,'_run',execute)
    with pytest.raises(VideoNeedsAttention,match='다운로드'):
        automatic.flow_video(JOB,spec,'fixture',source,d,lambda:valid,save)
    assert len(commands)==1


def test_provider_rejection_is_preserved_without_popup_instructions(fixture,monkeypatch):
    d,source,spec,saved,save=fixture
    def execute(*args,**kwargs):
        (d/'flow-native-state.json').write_text(json.dumps({'status':'provider_activity_rejected','reason':'Flow가 비정상 활동 사유로 생성을 거절했습니다.'}))
        raise flow.FlowRetryLater('process exited')
    monkeypatch.setattr(flow,'_run',execute)
    with pytest.raises(VideoNeedsAttention,match='비정상 활동') as issue:
        automatic.flow_video(JOB,spec,'fixture',source,d,lambda:True,save)
    assert '확장' not in str(issue.value) and '팝업' not in str(issue.value)


def test_changed_source_is_rejected_before_browser(fixture,monkeypatch):
    d,source,spec,saved,save=fixture;source.write_bytes(b'changed')
    run=Mock();monkeypatch.setattr(flow,'_run',run)
    with pytest.raises(VideoNeedsAttention,match='원화'):
        automatic.flow_video(JOB,spec,'fixture',source,d,lambda:True,save)
    run.assert_not_called()


def test_unsubmitted_accessibility_failure_selects_existing_authorized_pinned_ui(fixture,monkeypatch):
    from worker import flow_pinned_public_ui as pinned
    d,source,spec,saved,save=fixture
    (d/'flow-native-error.json').write_text(json.dumps({'reason':'Flow accessibility document is not uniquely visible'}))
    call=Mock(return_value=d/'fixture-pinned-result.mp4');monkeypatch.setattr(pinned,'flow_video',call)
    monkeypatch.setattr('worker.flow_download_ui.desktop_available',lambda:True)
    run=Mock();monkeypatch.setattr(flow,'_run',run)
    assert automatic.flow_video(JOB,spec,'fixture',source,d,lambda:True,save)==d/'fixture-pinned-result.mp4'
    assert call.call_args.args[0]['source_sha256']==spec['source']['sha256']
    assert json.loads((d/'flow-execution-route.json').read_text(encoding='utf-8'))['native_submission_started'] is False
    run.assert_not_called()


def test_accessibility_failure_never_switches_an_already_paid_native_job(fixture,monkeypatch):
    from worker import flow_pinned_public_ui as pinned
    d,source,spec,saved,save=fixture
    (d/'flow-native-error.json').write_text(json.dumps({'reason':'Flow accessibility document is not uniquely visible'}))
    (d/'flow-native-state.json').write_text(json.dumps({'submission_intent_at':1}))
    call=Mock(side_effect=AssertionError('Must not switch a paid job'));monkeypatch.setattr(pinned,'flow_video',call)
    commands=[]
    def execute(command,*a,**kw):commands.append(command);simulate(d,command)
    monkeypatch.setattr(flow,'_run',execute)
    assert automatic.flow_video(JOB,spec,'fixture',source,d,lambda:True,save)==d/'flow-original.mp4'
    assert len(commands)==2 and not (d/'flow-execution-route.json').exists();call.assert_not_called()


def test_pinned_public_ui_binds_the_real_download_and_never_retries_paid_failure(fixture,monkeypatch):
    from worker import flow_pinned_public_ui as pinned
    d,source,spec,saved,save=fixture;failed=False;commands=[]
    job={'contract':automatic.CONTRACT,'job_id':JOB,'input_hash':'a'*64,'project_name':'fixture',
         'source_file':str(source),'source_sha256':spec['source']['sha256'],'prompt':'fixture','aspect':'16:9','seconds':5,'model':'fixture'}
    def execute(command,*a,**kw):
        commands.append(command);work=Path(command[command.index('--output')+1]);request=json.loads((work/'job.json').read_text(encoding='utf-8'))
        data={'input_sha256':hashlib.sha256(json.dumps(request,sort_keys=True,ensure_ascii=False).encode()).hexdigest(),
              'status':'provider_failed' if failed else 'downloaded_and_verified','submission_intent_at':1,'project_url':PROJECT,'media_url':MEDIA}
        if not failed:
            raw=work/'CUT_001-flow-original.mp4';raw.write_bytes(b'fixture media only, not real production video')
            data['download']={'sha256':hashlib.sha256(raw.read_bytes()).hexdigest(),'full_decode_passed':True}
        (work/'flow-generation-state.json').write_text(json.dumps(data))
        if failed:raise flow.FlowRetryLater('fixture failure')
    monkeypatch.setattr(flow,'_run',execute)
    assert pinned.flow_video(job,spec,d,d,d/'pinned-python',d/'runtime.json',lambda:True,save)==d/'flow-original.mp4'
    assert '--retry-confirmed-failure' not in commands[0]
    assert json.loads((d/'flow-download.json').read_text(encoding='utf-8'))['source_sha256']==spec['source']['sha256']
    failed=True
    with pytest.raises(VideoNeedsAttention,match='실제 생성 실패'):
        pinned.flow_video(job,spec,d,d,d/'pinned-python',d/'runtime.json',lambda:True,save)


def test_native_submitted_recovery_never_configures_or_clicks_generate(fixture,monkeypatch):
    from worker import flow_native_ui as native
    d,source,spec,saved,save=fixture
    job={'contract':automatic.CONTRACT,'job_id':JOB,'input_hash':'a'*64,'aspect':'16:9','seconds':5,'candidates':1,
         'source_file':str(source),'source_sha256':spec['source']['sha256'],'project_name':'fixture','prompt':'fixture','model':'fixture'}
    job_file=d/'native-job.json';job_file.write_text(json.dumps(job))
    fingerprint=hashlib.sha256(json.dumps(job,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
    (d/'flow-native-state.json').write_text(json.dumps({'input_sha256':fingerprint,'project_url':PROJECT,'submission_intent_at':1,'submitted_at':2}))
    class UI:
        def __init__(self,url):self.address=url
        def url(self):return self.address
        def matches(self,name,kind):return [self] if name=='생성된 동영상 썸네일' else []
        @property
        def iface_invoke(self):return Mock(Invoke=self.click_input)
        def click_input(self):self.address=MEDIA
        def configure(self,*a):pytest.fail('Paid recovery must not configure a new submission')
        def attach(self,*a):pytest.fail('Paid recovery must not upload a new source')
        def click(self,*a):pytest.fail('Paid recovery must not click Generate')
    monkeypatch.setattr(native,'ChromeFlow',UI)
    monkeypatch.setattr('worker.flow_download_ui.desktop_available',lambda:True)
    assert native.generate(job_file,d)['media_url']==MEDIA
    state=json.loads((d/'flow-native-state.json').read_text(encoding='utf-8'))
    assert state['submitted_at']==2 and state['submission_intent_at']==1


def test_cleanup_never_closes_a_window_with_user_tabs_or_other_page():
    from types import SimpleNamespace
    from worker.flow_native_ui import ChromeFlow
    ui=object.__new__(ChromeFlow);closed=[]
    ui.url=lambda:MEDIA
    ui.matches=lambda *args:[SimpleNamespace(get_value=lambda:'')]
    ui.window=SimpleNamespace(handle=7,descendants=lambda **kw:[1,2],close=lambda:closed.append(7))
    assert not ui.close_owned(MEDIA) and closed==[]
    ui.window.descendants=lambda **kw:[1];ui.url=lambda:PROJECT
    assert not ui.close_owned(MEDIA) and closed==[]
    ui.url=lambda:MEDIA;ui.matches=lambda *args:[SimpleNamespace(get_value=lambda:'user draft')]
    assert not ui.close_owned(MEDIA) and closed==[]
    ui.matches=lambda *args:[SimpleNamespace(get_value=lambda:'')]
    ui.url=lambda:MEDIA;ui.desktop=SimpleNamespace(windows=lambda **kw:[])
    assert ui.close_owned(MEDIA) and closed==[7]


def test_portrait_is_allowed_only_for_explicit_source_bound_shopping(fixture,monkeypatch):
    d,source,spec,saved,save=fixture;spec['aspect']='9:16'
    calls=[]
    def execute(command,*args,**kwargs):calls.append(command);simulate(d,command)
    monkeypatch.setattr(flow,'_run',execute)
    with pytest.raises(VideoNeedsAttention):automatic.flow_video(JOB,spec,'fixture',source,d,lambda:True,save)
    assert calls==[]
    spec['shopping_motion_policy']={'prepare_from_current_source':True}
    automatic.flow_video(JOB,spec,'fixture',source,d,lambda:True,save)
    job=json.loads((d/'flow-native-job.json').read_text(encoding='utf-8'))
    assert job['aspect']=='9:16' and job['shopping_portrait'] is True
    assert len(calls)==2


def test_travel_uses_pinned_portrait_flow_and_stops_before_submission_on_credit_warning(fixture,monkeypatch):
    directory,source,spec,saved,save=fixture
    spec.update(aspect='9:16',execution_scope='shopping_product/v1',
                shopping_product_motion={'travel_profile':'travel_vlog/v1','ai_video':True,'engine':'flow'})
    from worker import flow_download_ui
    monkeypatch.setattr(flow_download_ui,'desktop_available',lambda:True)
    def no_credit(command,*args,**kwargs):
        work=Path(command[command.index('--output')+1])
        request=json.loads((work/'job.json').read_text())
        assert request['shopping_portrait'] and request['aspect']=='9:16'
        (work/'flow-generation-state.json').write_text(json.dumps({'status':'credit_exhausted'}))
        raise flow.FlowRetryLater('insufficient credits')
    monkeypatch.setattr(flow,'_run',no_credit)
    with pytest.raises(VideoNeedsAttention,match='크레딧'):
        automatic.flow_video(JOB,spec,'Walk through the room',source,directory,lambda:True,save)

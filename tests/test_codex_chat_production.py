import copy
import hashlib
import json
import uuid
from pathlib import Path
import pytest
from PIL import Image
from worker.codex_chat_images import validate_image
from worker.codex_cloud_chat import CloudExecutor
from test_codex_cloud_chat import record, Store, ID


def test_close_presenter_does_not_reframe_saved_hand_plans_or_non_ugc():
    from worker.codex_chat_images import shopping_handoff
    handoff={'image_prompt':'Approved identity and garment references','scene_id':'intro'}
    plan={'ugc_direction':{'contract':'fixture'},'planned_shots':[{'scene_id':'intro','role':'on_model_front'}]}
    paths=['owned-model.png','owned-product.png']
    legacy=shopping_handoff(handoff,paths,plan)
    assert 'UGC GESTURE CLEARANCE' in legacy['image_prompt']
    assert 'UGC CLOSE PRESENTER' not in legacy['image_prompt']
    close=shopping_handoff(handoff,paths,plan,'head_shoulders')
    assert 'UGC CLOSE PRESENTER' in close['image_prompt']
    assert 'UGC GESTURE CLEARANCE' not in close['image_prompt']
    assert close['referenced_image_paths']==paths
    plan['planned_shots'][0]['presenter_framing']='head_shoulders'
    assert 'UGC CLOSE PRESENTER' in shopping_handoff(handoff,paths,plan)['image_prompt']
    del plan['ugc_direction']
    assert shopping_handoff(handoff,paths,plan,'head_shoulders')['image_prompt']==handoff['image_prompt']


def test_excluded_native_image_reports_its_source_bound_preflight_reason(tmp_path):
    from worker.codex_chat_images import native_image_result
    row=record()
    failure={'contract':'ai_chat_image_review_failure/v1','request_id':row['id'],'attempt':row['attempt'],
             'attempt_id':row['attempt_id'],'excluded':True,'review_notes':'Observed source. FAILURE: fingertips below safe area'}
    path=tmp_path/'image-review-failed.json';path.write_text(json.dumps(failure),encoding='utf8')
    with pytest.raises(ValueError,match='fingertips below safe area'):native_image_result(tmp_path,row)
    failure['attempt']=2;path.write_text(json.dumps(failure),encoding='utf8')
    with pytest.raises(ValueError,match='영수증'):native_image_result(tmp_path,row)


def test_retry_attaches_only_owned_witnessed_rejected_pixels_as_repair_input(tmp_path,monkeypatch):
    from types import SimpleNamespace
    from worker import codex_chat_images as images
    row=record();row['attempt']=4
    directory=tmp_path/'owned-request'/'4';directory.mkdir(parents=True)
    previous=directory.parent/'3';previous.mkdir();raster=previous/'failed.png'
    Image.new('RGB',(128,128),'blue').save(raster);sha=hashlib.sha256(raster.read_bytes()).hexdigest()
    failure={'contract':'ai_chat_image_review_failure/v1','request_id':row['id'],'attempt':3,'excluded':True,
             'path':str(raster),'sha256':sha,'review_notes':'Torso ends inside frame'}
    manifest=previous/'image-review-failed.json';manifest.write_text(json.dumps(failure),encoding='utf8')
    monkeypatch.setattr(images,'verify_native_generation',lambda thread,digest:{'native_event_id':'fixture-witness'})
    executor=SimpleNamespace(record=row,task={'_production_thread_id':'prior-owned'},workspace=tmp_path/'worker',check_cancel=lambda:None)
    def context():return {'shopping_handoff':{'image_prompt':'Approved product shot','referenced_image_paths':['approved.png']}}
    source=context();images.bind_rejected_native_candidate(executor,source,directory)
    handoff=source['shopping_handoff'];copied=Path(handoff['referenced_image_paths'][-1])
    assert copied.read_bytes()==raster.read_bytes() and handoff['repair_candidate']['excluded'] is True
    assert 'Torso ends inside frame' in handoff['image_prompt']
    failure.pop('path');failure.pop('sha256');manifest.write_text(json.dumps(failure),encoding='utf8')
    source=context();images.bind_rejected_native_candidate(executor,source,directory)
    assert source['shopping_handoff']['repair_candidate']['sha256']==sha
    failure['request_id']='another-owner-request';manifest.write_text(json.dumps(failure),encoding='utf8')
    source=context();images.bind_rejected_native_candidate(executor,source,directory)
    assert source['shopping_handoff']['referenced_image_paths']==['approved.png']


def image_fixture(tmp_path):
    row=record();row.update(mode='image_generate')
    path=tmp_path/'image.png';Image.new('RGB',(128,96),'blue').save(path)
    manifest=tmp_path/'image-result.json'
    value={'contract':'ai_chat_image_result/v1','request_id':ID,'attempt':1,'attempt_id':row['attempt_id'],
           'path':str(path),'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'reviewed':True,
           'generation_tool':'image_gen','generation_call_id':'native-1','review_notes':'Fixture raster output review'}
    manifest.write_text(json.dumps(value),encoding='utf-8')
    return row,path,manifest,value


def test_image_manifest_is_bound_to_actual_decodable_bytes_and_attempt(tmp_path):
    row,path,manifest,value=image_fixture(tmp_path)
    actual,info=validate_image(manifest,row,tmp_path)
    assert actual==path and info['width']==128 and info['height']==96
    row['attempt']=2
    with pytest.raises(ValueError):validate_image(manifest,row,tmp_path)


@pytest.mark.parametrize('field,value',[('reviewed',False),('generation_tool','prompt_only'),('review_notes',''),('generation_call_id',''),('sha256','0'*64)])
def test_image_rejects_missing_tool_review_or_changed_bytes(tmp_path,field,value):
    row,path,manifest,data=image_fixture(tmp_path);data[field]=value
    manifest.write_text(json.dumps(data),encoding='utf-8')
    with pytest.raises(ValueError):validate_image(manifest,row,tmp_path)


def test_image_rejects_path_escape_even_with_matching_sha(tmp_path):
    directory=tmp_path/'scoped';directory.mkdir()
    row,path,manifest,data=image_fixture(tmp_path)
    target=directory/'image-result.json';target.write_text(json.dumps(data),encoding='utf-8')
    with pytest.raises(ValueError):validate_image(target,row,directory)


def test_script_dispatch_publishes_only_after_remote_script_matches(tmp_path,monkeypatch):
    row=record();row.update(mode='script_generate',receipt={'confirmed':True,'settings':{}})
    result={'request_id':ID,'attempt':1,'job_id':'a'*32,'script':'Validated fixture script','sha256':hashlib.sha256(b'Validated fixture script').hexdigest()}
    class Scripts(Store):
        def request(self,method,table,**kw):
            if table=='script_worker_jobs':return [{'status':'awaiting_approval','job_record':{'ai_chat_request_id':ID},'candidate':{'script':result['script']}}],1
            return super().request(method,table,**kw)
    store=Scripts(row);executor=CloudExecutor(row,tmp_path,'script-fixture',store)
    def stream(command,prompt):
        assert command[-1]=='worker.codex_chat_production' and json.loads(prompt)['receipt']['confirmed']
        yield {'type':'production.stage','detail':'Fixture script stage'}
        yield {'type':'production.result','result':result}
    monkeypatch.setattr(executor,'stream',stream);executor.execute()
    assert executor.task['state']=='completed' and executor.task['result']['script']==result['script']
    assert any(x['p_progress'].get('detail')=='Fixture script stage' for x in store.publications)


def test_shopping_source_failure_preserves_actual_recoverable_reason(tmp_path,monkeypatch):
    row=record();row.update(mode='script_generate',receipt={'confirmed':True,'settings':{}})
    store=Store(row);executor=CloudExecutor(row,tmp_path,'script-fixture',store)
    def stream(*args):
        yield {'type':'production.error','detail':'상품 원본 페이지를 읽을 수 없습니다: fixture source unavailable'}
    monkeypatch.setattr(executor,'stream',stream);executor.execute()
    assert executor.task['state']=='failed'
    assert 'fixture source unavailable' in executor.task['detail']


def test_script_remote_mismatch_cannot_complete(tmp_path,monkeypatch):
    row=record();row.update(mode='script_generate')
    class Scripts(Store):
        def request(self,method,table,**kw):
            if table=='script_worker_jobs':return [],0
            return super().request(method,table,**kw)
    executor=CloudExecutor(row,tmp_path,'script-fixture',Scripts(row))
    monkeypatch.setattr(executor,'stream',lambda *args:iter([{'type':'production.result','result':{'request_id':ID,'attempt':1,'job_id':'a'*32,'script':'not saved'}}]))
    executor.execute();assert executor.task['state']=='failed'


def test_production_cancel_stops_before_result_publication(tmp_path,monkeypatch):
    from worker.codex_chat_process import ChatCancelled
    row=record();row.update(mode='image_generate');executor=CloudExecutor(row,tmp_path,'script-fixture',Store(row))
    def stream(*args):
        executor._controls[(ID,1)].set();yield {'type':'item.started','item':{'type':'image_generation'}}
    monkeypatch.setattr(executor,'stream',stream);executor.execute()
    assert executor.task['state']=='cancelled' and 'result' not in executor.task


def test_native_receipt_checks_actual_original_and_session(tmp_path):
    from worker.codex_chat_images import verify_native_generation
    thread='11111111-2222-4333-a444-555555555555'
    directory=tmp_path/'generated_images'/thread;directory.mkdir(parents=True)
    original=directory/'native.png';Image.new('RGB',(64,64),'red').save(original)
    sha=hashlib.sha256(original.read_bytes()).hexdigest()
    sessions=tmp_path/'sessions/2026/12/07';sessions.mkdir(parents=True)
    payload={'type':'item_completed','thread_id':thread,'item':{'type':'Extension','kind':'image_gen.generation','id':'native-id','status':'completed','failure':None,'savedPath':str(original)}}
    (sessions/('rollout-'+thread+'.jsonl')).write_text(json.dumps({'type':'event_msg','payload':payload}),encoding='utf-8')
    assert verify_native_generation(thread,sha,tmp_path)['native_event_id']=='native-id'
    with pytest.raises(ValueError):verify_native_generation(thread,'0'*64,tmp_path)
    payload['item']['failure']='refused'
    (sessions/('rollout-'+thread+'.jsonl')).write_text(json.dumps({'type':'event_msg','payload':payload}),encoding='utf-8')
    with pytest.raises(ValueError):verify_native_generation(thread,sha,tmp_path)


def test_script_child_keeps_full_request_and_durable_result(tmp_path,monkeypatch,capsys):
    from worker.codex_chat_production import script
    import worker.script_worker_store as stores
    import worker.codex_local_workflow as workflow
    seen=[]
    class Memory:
        def save(self,bundle):seen.append(copy.deepcopy(bundle));return len(seen)
    monkeypatch.setattr(stores,'ScriptStore',Memory)
    def produce(identity,settings,snapshot,output,notify):
        assert settings['settings_confirmed'] is True and settings['manual_stages'] is True
        assert settings['web_brief']['ai_chat_request']=='x'*12000
        assert settings['notes']=='actual confirmed notes'
        notify('Fixture original pipeline stage')
        return {'script':'fixture script only','manual_workflow':{'contract':'script_manual_workflow/v1','revision':1,'stages':[{'name':'대본','status':'review','output':{'scenes':[]}}]}}
    monkeypatch.setattr(workflow,'produce',produce)
    script({'id':ID,'attempt':1,'message':'x'*12000,'owner_email':'fixture@example.invalid','receipt':{'confirmed':True,'settings':{'title':'Fixture','category':'Fixture','notes':'actual confirmed notes'}}},tmp_path)
    assert seen[0]['job']['status']=='running' and seen[-1]['job']['status']=='awaiting_approval'
    assert seen[-1]['job']['ai_chat_owner']=='fixture@example.invalid'
    assert 'production.result' in capsys.readouterr().out


def test_selected_script_image_source_checks_owner_sha_and_neighbors(tmp_path):
    from worker.codex_chat_images import script_source
    text='source script';sha=hashlib.sha256(text.encode()).hexdigest()
    class Memory:
        def request(self,*a,**kw):return [{'mode':'script_generate','state':'completed','progress':{'result':{'job_id':'a'*32,'sha256':sha}}}],1
        def get(self,identity):return {'job':{'ai_chat_request_id':ID,'ai_chat_owner':'fixture@example.invalid'},'request':{},'candidate':{'script':text,'manual_workflow':{'stages':[{'output':{'scenes':[{'title':'first'},{'title':'second'}]}}]}}}
    class Executor:pass
    executor=Executor();executor.store=Memory();executor.record={'owner_email':'fixture@example.invalid','receipt':{'source_script_request_id':ID,'source_script_sha256':sha,'source_scene_number':1}}
    source=script_source(executor);assert source['preceding'] is None and source['current']['title']=='first' and source['following']['title']=='second'
    executor.record['owner_email']='other@example.invalid'
    with pytest.raises(ValueError):script_source(executor)


def test_already_stopped_cancel_ack_releases_script_reservation_and_local_copy(tmp_path,monkeypatch):
    from worker.codex_chat_process import ChatCancelled
    row=record();row['mode']='script_generate'
    class Reservations(Store):
        def __init__(self,row):super().__init__(row);self.saved=[]
        def get(self,identity):return {'job':{'id':identity,'status':'running','ai_chat_request_id':ID}}
        def save(self,bundle):self.saved.append(copy.deepcopy(bundle));return 2
    class Stopped:
        stopped=True
        def stop(self):raise AssertionError('Already-stopped tree must not be stopped again')
    store=Reservations(row);executor=CloudExecutor(row,tmp_path,'script-fixture',store)
    def stream(*args):
        executor._owners[(ID,1)]=Stopped()
        raise ChatCancelled()
        yield
    monkeypatch.setattr(executor,'stream',stream);executor.execute()
    assert executor.task['state']=='cancelled' and executor.task['_execution_stopped'] is True
    assert store.saved[-1]['job']['status']=='interrupted'
    identity=uuid.uuid5(uuid.UUID(ID),'1').hex
    local=json.loads((tmp_path/'output/codex-local-console'/identity/'job.json').read_text(encoding='utf-8'))
    assert local['status']=='interrupted' and local['storage_revision']==2


def test_image_generation_grants_only_its_resolved_external_output_directory(tmp_path,monkeypatch):
    import worker.codex_chat_images as images
    row=record();row['mode']='image_generate';executor=CloudExecutor(row,tmp_path/'workspace','script-fixture',Store(row))
    executor.workspace.mkdir(exist_ok=True);executor.root=tmp_path/'external-drive'/'chat';executor.root.mkdir(parents=True)
    directory=(executor.root/ID/'1').resolve()
    monkeypatch.setattr(images,'verify_native_generation',lambda *a:{'native_event_id':'fixture'})
    monkeypatch.setattr(images,'register_image',lambda *a:{'artifact_id':'fixture','sha256':'a'*64})
    def stream(command,prompt):
        assert command[command.index('--add-dir')+1]==str(directory)
        assert command[command.index('--sandbox')+1]=='workspace-write'
        assert '--dangerously-bypass-approvals-and-sandbox' not in command
        assert str(directory) in prompt
        (directory/'image-result.json').write_text(json.dumps({'sha256':'a'*64}),encoding='utf-8')
        yield {'type':'thread.started','thread_id':'11111111-2222-4333-a444-555555555555'}
    monkeypatch.setattr(executor,'stream',stream);executor.execute()
    assert executor.task['state']=='completed'

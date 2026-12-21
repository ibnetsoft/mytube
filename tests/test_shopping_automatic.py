import copy
import hashlib
import io
from pathlib import Path
from PIL import Image
import pytest
from worker import shopping_automatic as auto


def test_retry_inherits_only_the_same_owner_request_settings_revision():
    scope={'contract':auto.CONTRACT,'format':'ugc_review'}
    row={'id':'a'*32,'revision':17,'job_record':{'ai_chat_request_id':'request','ai_chat_owner':'owner@example.invalid','ai_chat_attempt':1,'created_at':123},'request_data':{'web_brief':{'shopping_automation':scope}}}
    class Store:
        def request(self,*args,**kwargs):
            assert kwargs['params']['id']=='eq.'+'a'*32
            return [row],None
    bundle={'job':{'id':'a'*32,'created_at':999},'request':{'web_brief':{'shopping_automation':copy.deepcopy(scope)}}}
    record={'id':'request','owner_email':'owner@example.invalid','attempt':2}
    auto.restore_storage_revision(Store(),bundle,record)
    assert bundle['job']['storage_revision']==17 and bundle['job']['created_at']==123
    for bad in [{**record,'owner_email':'other@example.invalid'},{**record,'id':'another-request'},{**record,'attempt':0}]:
        with pytest.raises(ValueError):auto.restore_storage_revision(Store(),bundle,bad)
    bundle['request']['web_brief']['shopping_automation']['format']='styling'
    with pytest.raises(ValueError):auto.restore_storage_revision(Store(),bundle,record)


def settings():
    return {'shopping':{'contract':auto.CONTRACT,'product_url':'https://shop.example.com/product/1','target_seconds':30,
        'audience':'출근하는 30대','selling_points':'사용자가 제안한 문구','product_details':'판매자 설명','format':'auto','visual_style':'auto',
        'look':'clean_studio','assets':{'version':1,'mode':'auto','model_id':'auto','template_id':'auto','background_id':'auto','preferences':{'gender':'any','age_band':'any','body_type':'any','style':'any'}},'paid_voice_review':False,'music':'none'}}


def test_only_opted_in_settings_change_and_claims_are_separate_from_evidence():
    old={'title':'롱폼','duration_minutes':15}
    assert auto.settings_for(old,'request') is old
    given=settings();raw=copy.deepcopy(given)
    actual=auto.settings_for(given,'request')
    assert given==raw
    assert actual['output_format']['aspect_ratio']=='9:16' and actual['duration_seconds']==30
    brief=actual['web_brief']
    assert brief['product_details']=='판매자 설명'
    assert brief['creative_constraints']['requested_selling_points']=='사용자가 제안한 문구'
    assert brief['audience']=='출근하는 30대' and brief['shopping_automation']['paid_voice_review'] is False
    given['shopping']['paid_voice_review']=True
    with pytest.raises(ValueError):auto.settings_for(given,'request')


def test_media_requires_actual_attached_pixel_evidence(tmp_path,monkeypatch):
    from worker import public_product_source as fetch
    monkeypatch.setattr(auto,'ROOT',tmp_path)
    image=io.BytesIO();Image.new('RGB',(512,640),'navy').save(image,format='PNG');raw=image.getvalue()
    monkeypatch.setattr(fetch,'fetch_product_image',lambda url:{'raw':raw,'source':{'content_type':'image/png','final_url':url}})
    request={'web_brief':{'shopping_automation':settings()['shopping']}}
    class Runner:
        def _stage(self,job,name,context,task):
            assert name=='02_shopping_media_review'
            assert len(context['_local_image_paths'])==1
            assert Path(context['_local_image_paths'][0]).read_bytes()==raw
            return {'views':{'product':{'candidate_id':1,'evidence':'Fixture actual navy product pixels'}},'quality_notes':[]}
    report={'product':{'images':[{'url':'https://cdn.example.com/product.png'}]}}
    auto.prepare_media(report,request,Runner(),'fixture')
    view=report['automatic_media']['product_views']['product']
    assert view['sha256']==hashlib.sha256(raw).hexdigest()
    assert view['review']['source_sha256']==view['sha256']
    class Missing(Runner):
        def _stage(self,*args):return {'views':{}}
    with pytest.raises(ValueError,match='필수 구도'):auto.prepare_media({'product':report['product']},request,Missing(),'missing')
    # Manual shopping is untouched and does not fetch images as a side effect.
    auto.prepare_media({}, {'web_brief':{}}, Missing(),'manual')


def test_all_planning_steps_are_reviewed_and_resume_reuses_approved_sources(monkeypatch):
    from worker import script_manual_workflow as workflow
    calls=[];saved=[]
    def generate(index,request,wf,*args):
        calls.append(index)
        return {'review':{'passed':True,'issues':[],'evidence':'Fixture planning review'},'quality_notes':[]}
    monkeypatch.setattr(workflow,'generate',generate)
    monkeypatch.setattr(workflow,'package',lambda wf,request:{'manual_workflow':wf,'structure':{'scenes':[{'scene_number':1,'image_prompt':'bound fixture prompt'}]}})
    wf={'revision':1,'stages':[{'name':str(i),'status':'pending'} for i in range(5)],'shopping_product_analysis':{'automatic_media':{'referenced_image_paths':['actual.png']}}}
    request={'web_brief':{'shopping_automation':settings()['shopping']}}
    result=auto.complete_plans({'manual_workflow':wf},request,'fixture',lambda _:None,lambda c:saved.append(copy.deepcopy(c)))
    assert calls==list(range(5)) and len(saved)==5
    assert all(s['approval_method']=='shopping_automatic_requested' for s in wf['stages'])
    assert request['web_brief']['shopping_automatic_plans_complete'] is True
    assert request['web_brief']['shopping_image_handoffs'][0]['image_prompt']=='bound fixture prompt'
    calls.clear();auto.complete_plans(result,request,'fixture',lambda _:None,lambda _:None)
    assert calls==[]


def test_failed_review_is_repaired_and_never_blindly_approved(monkeypatch):
    from worker import script_manual_workflow as workflow
    calls=[]
    def generate(index,request,wf,*args):
        calls.append(index)
        return {'review':{'passed':False,'issues':['unsupported claim'],'evidence':'Fixture failure'},'quality_notes':[]}
    monkeypatch.setattr(workflow,'generate',generate)
    wf={'revision':1,'stages':[{'name':str(i),'status':'pending'} for i in range(5)]}
    with pytest.raises(ValueError,match='통과하지 못'):auto.complete_plans({'manual_workflow':wf},{},'fixture',lambda _:None,lambda _:None)
    assert calls==[0,0,0] and wf['stages'][0]['status']=='pending'


def test_runtime_bridge_ignores_every_normal_request_without_source_lookups(monkeypatch):
    from worker import shopping_runtime_bridge as bridge
    from worker import script_worker_store
    class NoLookup:
        def __init__(self):raise AssertionError('Normal production must not touch shopping source lookup')
    monkeypatch.setattr(script_worker_store,'ScriptStore',NoLookup)
    assert not bridge.applies({'mode':'script_generate','receipt':{'settings':{'title':'롱폼'}}})
    assert not bridge.applies({'mode':'image_generate','receipt':{'contract':'ai_chat_image_source/v1','source_script_request_id':'normal'}})
    assert bridge.applies({'mode':'script_generate','receipt':{'settings':settings()}})


def test_portrait_framing_keeps_native_evidence_and_never_crops_product(tmp_path):
    from worker.codex_chat_images import shopping_portrait_file
    source=tmp_path/'native.png';Image.new('RGB',(1024,1536),'navy').save(source)
    raw=source.read_bytes();sha=hashlib.sha256(raw).hexdigest()
    info={'sha256':sha,'width':1024,'height':1536,'review_notes':'fixture original pixel review'}
    assert shopping_portrait_file(source,info,{},tmp_path)==(source,info)
    target,actual=shopping_portrait_file(source,info,{'context':{'shopping_automation':True}},tmp_path)
    assert source.read_bytes()==raw and actual['native_generation_sha256']==sha
    assert actual['cropped'] is False and actual['sha256']==hashlib.sha256(target.read_bytes()).hexdigest()
    with Image.open(target) as image:assert image.size==(1080,1920)


def test_explicit_shot_scope_rejects_collapsed_or_dropped_cuts_and_video_count():
    req={'web_brief':{'shopping_automation':{'image_count':5,'video_scene_count':1}}}
    ids=['hook','neck','shoulder','sleeve','payoff']
    wf={'shopping_product_analysis':{'shopping_asset_plan':{'planned_shots':[{'scene_id':i} for i in ids]}},'stages':[{'output':{'scenes':[{'scene_id':i} for i in ids]}}]}
    auto.validate_shot_scope(0,wf['stages'][0]['output'],req,wf)
    with pytest.raises(ValueError):auto.validate_shot_scope(0,{'scenes':[{'scene_id':i} for i in ids[:3]]},req,wf)
    cuts={'cuts':[{'scene_id':i} for i in ids]}
    auto.validate_shot_scope(1,cuts,req,wf)
    with pytest.raises(ValueError):auto.validate_shot_scope(1,{'cuts':cuts['cuts']+[cuts['cuts'][0]]},req,wf)
    with pytest.raises(ValueError):auto.validate_shot_scope(2,{'selections':[{'selected':False}]},req,wf)
    auto.validate_shot_scope(2,{'selections':[{'selected':True}]},req,wf)
    auto.validate_shot_scope(0,{}, {'web_brief':{}}, {})


@pytest.mark.parametrize('count',[4,5,6])
def test_explicit_apparel_count_preserves_library_sources_and_clock(count):
    from worker import shopping_asset_library as assets
    chosen=settings()['shopping']['assets']
    report={'input_fingerprint':'fixture','shopping_video_plan':{'apparel_kind':'tops'}}
    original=copy.deepcopy(assets.LIBRARY['templates'])
    assets.bind_report(report,chosen,'fixture',30,count)
    plan=report['shopping_asset_plan'];shots=plan['planned_shots']
    assert len(shots)==count and len({s['scene_id'] for s in shots})==count
    assert shots[0]['planned_start']==0 and shots[-1]['planned_end']==30
    assert sum(s['target_duration_seconds'] for s in shots)==pytest.approx(30)
    assert assets.LIBRARY['templates']==original
    assert len(assets.verified_library_files(plan))==2
    legacy={'input_fingerprint':'fixture','shopping_video_plan':{'apparel_kind':'tops'}}
    assets.bind_report(legacy,chosen,'fixture',30)
    assert len(legacy['shopping_asset_plan']['planned_shots'])==3
    assert 'shopping_shot_scope' not in legacy


def test_detail_handoff_excludes_source_model_face_fragments_without_changing_other_shots():
    from worker.codex_chat_images import shopping_handoff
    plan={'planned_shots':[{'scene_id':'detail','role':'product_detail'},{'scene_id':'hero','role':'on_model_front'}]}
    detail=shopping_handoff({'scene_id':'detail','image_prompt':'Source neckline'},['original.png'],plan)
    assert 'lips, chin, jaw' in detail['image_prompt'] and detail['referenced_image_paths']==['original.png']
    assert shopping_handoff({'scene_id':'hero','image_prompt':'Approved model'},['model.png'],plan)['image_prompt']=='Approved model'
    assert shopping_handoff({'scene_id':'manual','image_prompt':'Legacy'},[],{})['image_prompt']=='Legacy'

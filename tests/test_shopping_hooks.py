import copy
import hashlib
import json
from pathlib import Path

import pytest
from PIL import Image
from worker import shopping_hooks as hooks
from worker.shopping_shorts_plan import recommend,stage_task

CASES=json.loads((Path(__file__).resolve().parents[1]/'auth-web/tests/shopping-hooks-cases.json').read_text(encoding='utf-8'))


@pytest.mark.parametrize('case',CASES,ids=lambda c:c['name'])
def test_web_worker_candidates_are_identical(case):
    product={'name':case['name'],'evidence':[{'id':'n','field':'name','value':case['name'],'source':'jsonld'}]+([{'id':'d','field':'description','value':case['description'],'source':'jsonld'}] if case['description'] else []),'images':['url']}
    plan=recommend(product);hook=plan['hook']
    assert (plan['category']['id'],hook['profile'],hook['selected_id'])==(case['category'],case['profile'],case['hook'])
    assert hook['state']=='proposed' and not any(c['id'] in ('review','before_after') for c in hook['candidates'])


def fixture(tmp_path):
    path=tmp_path/'source.png';Image.new('RGB',(300,400),'red').save(path)
    sha=hashlib.sha256(path.read_bytes()).hexdigest()
    from worker.shopping_product_visuals import frame_original
    box={'x':0,'y':0,'width':300,'height':400}
    framed=hashlib.sha256(frame_original(path.read_bytes(),box)).hexdigest()
    product={'name':'접이식 계량스푼','evidence':[{'id':'n','field':'name','value':'접이식 계량스푼','source':'seller'},{'id':'d','field':'description','value':'접이식 계량 구조','source':'seller'}],'images':['url']}
    report={'product':product,'shopping_video_plan':recommend(product),'shopping_product_visual_plan':{'shots':[{'scene_id':'product_1','source':{'local_file':str(path)},'source_sha256':sha,'source_box':box,'framed_sha256':framed,'frame_review':{'passed':True,'source_sha256':sha,'framed_sha256':framed,'evidence':'Synthetic test fixture review; no production approval'}}]}}
    request={'web_brief':{'shopping_automation':{'source_strategy':'product_originals'}},'output_format':{'mode':'shorts'}}
    workflow={'stages':[{'output':None}]}
    choice={'selected_id':'rediscovery','reason':'Fixture fold detail','evidence_ids':['n','d'],'opening':{'scene_id':'product_1','screen_text':'접히는 계량스푼?','spoken_text':'이게 접힌다고요?','duration_seconds':1.5,'visual_direction':'Actual original product structure, no physical unfolding'},'continuation':{'direction':'Explain the sourced folding structure','evidence_ids':['d']}}
    return report,request,workflow,choice


def bind(tmp_path):
    report,request,workflow,choice=fixture(tmp_path)
    class Runner:
        calls=0
        def _stage(self,identity,name,context,task):
            self.calls+=1
            assert name=='shopping_product_hook' and 'untrusted' in task
            assert context['_local_image_paths'] and Path(context['_local_image_paths'][0]).is_file()
            assert Path(context['_local_image_paths'][0]).name.startswith('hook-frame-')
            return copy.deepcopy(choice)
    runner=Runner();hooks.prepare(report,request,workflow,0,runner,'fixture')
    return report,request,workflow,choice,runner


def test_actual_frame_bound_once_and_flows_through_all_planning_steps(tmp_path):
    report,request,workflow,choice,runner=bind(tmp_path)
    h=report['shopping_video_plan']['hook'];assert h['state']=='bound' and h['opening']['source_sha256']
    hooks.prepare(report,request,workflow,1,runner,'fixture');assert runner.calls==1
    assert '[Bound product hook]' in stage_task(report) and choice['opening']['screen_text'] in stage_task(report)
    first={'scene_id':'product_1','screen_text':[h['opening']['screen_text']],'spoken_blocks':[{'text':h['opening']['spoken_text']}],'target_duration_seconds':1.5}
    script={'scenes':[first,{'scene_id':'product_2','spoken_blocks':[{'text':'접어서 보관하는 구조입니다.'}],'shopping_hook_evidence_ids':['d']}]}
    hooks.validate_script(script,report)
    for key,value in [('screen_text',['generic']),('target_duration_seconds',3),('spoken_blocks',[{'text':'다른 훅'}])]:
        bad=copy.deepcopy(script);bad['scenes'][0][key]=value
        with pytest.raises(ValueError):hooks.validate_script(bad,report)
    bad=copy.deepcopy(script);bad['scenes'][1]['shopping_hook_evidence_ids']=[]
    with pytest.raises(ValueError,match='후속 발화'):hooks.validate_script(bad,report)
    report['product']['evidence'][1]['value']='changed'
    with pytest.raises(ValueError,match='바뀌었습니다'):hooks.prepare(report,request,workflow,1,runner,'fixture')


@pytest.mark.parametrize('change', ['review','invented_fact','long_opening','wrong_scene','no_continuation','long_video'])
def test_unsupported_choice_is_rejected(tmp_path,change):
    report,_,_,choice=fixture(tmp_path);proposed=report['shopping_video_plan']['hook'];shots=hooks.reviewed_shots(report)
    if change=='review':choice['selected_id']='review'
    if change=='invented_fact':choice['evidence_ids']=['fabricated']
    if change=='long_opening':choice['opening']['spoken_text']='상품 소개를 시작하는 아주 긴 첫 문장입니다'
    if change=='wrong_scene':choice['opening']['scene_id']='product_2'
    if change=='no_continuation':choice['continuation']['evidence_ids']=[]
    if change=='long_video':shots[0]['source_video']={'start_seconds':0,'end_seconds':1.2}
    with pytest.raises(ValueError):hooks.validate_choice(choice,proposed,report,shots)


def test_source_hash_mismatch_and_unreviewed_first_frame_stop_selection(tmp_path):
    report,request,workflow,_=fixture(tmp_path)
    report['shopping_product_visual_plan']['shots'][0]['frame_review']['passed']=False
    with pytest.raises(ValueError,match='검수 원본'):hooks.prepare(report,request,workflow,0,None,'fixture')
    report,request,workflow,_=fixture(tmp_path)
    Path(report['shopping_product_visual_plan']['shots'][0]['source']['local_file']).write_bytes(b'changed')
    with pytest.raises(ValueError,match='해시'):hooks.prepare(report,request,workflow,0,None,'fixture')


def test_existing_script_revisions_longform_and_manual_legacy_are_untouched(tmp_path):
    for mutation in ('locked','approved','later','longform','manual'):
        report,request,workflow,_=fixture(tmp_path);index=0
        if mutation=='locked':request['web_brief']['existing_scenes']=[{'spoken_blocks':[{'text':'Approved words'}]}]
        if mutation=='approved':workflow['stages'][0]['output']={'scenes':[]}
        if mutation=='later':index=1
        if mutation=='longform':request['output_format']['mode']='longform'
        if mutation=='manual':request['web_brief'].pop('shopping_automation')
        before=copy.deepcopy(report)
        hooks.prepare(report,request,workflow,index,None,'fixture')
        assert report==before


def test_bounded_recovery_selects_safe_candidate_without_changing_sources(tmp_path):
    report,request,workflow,choice=fixture(tmp_path)
    class Runner:
        calls=0
        def _stage(self,identity,name,context,task):
            self.calls+=1
            if self.calls==1:return {**choice,'selected_id':'review'}
            assert 'validation_retry' in context
            return copy.deepcopy(choice)
    runner=Runner();before=copy.deepcopy(report['product'])
    hooks.prepare(report,request,workflow,0,runner,'fixture')
    assert runner.calls==2 and report['product']==before


def test_active_script_and_image_path_uses_same_frozen_hook(tmp_path,monkeypatch):
    from worker import script_manual_workflow as manual,shopping_product_analysis as analysis,shopping_automatic as auto
    report,request,workflow,choice=fixture(tmp_path)
    request.update(mode='new',production_mode='standard',shorts_production={'version':1,'target_seconds':10,'structure':'explain'})
    request['output_format'].update(version=1,aspect_ratio='9:16')
    request['web_brief'].update(content_type='shopping_shorts',product_url='https://shop.example.com/product')
    request['web_brief']['shopping_automation'].update(image_count=3,target_seconds=10)
    source=report['shopping_product_visual_plan']['shots'][0]
    report['shopping_product_visual_plan']['shots']=[{**copy.deepcopy(source),'scene_id':'product_'+str(i),'ai_video':False} for i in (1,2,3)]
    report.update(contract=analysis.CONTRACT,input_fingerprint=analysis.input_fingerprint(request['web_brief']['product_url']),shopping_shot_scope={'image_count':3},
                  automatic_media={'referenced_image_paths':[source['source']['local_file']]})
    workflow.update(revision=1,stages=[{'output':None} for _ in range(5)])
    monkeypatch.setattr(analysis,'analyze_product',lambda *a,**kw:copy.deepcopy(report))
    monkeypatch.setattr(auto,'prepare_media',lambda *a:None)
    class Runner:
        def _stage(self,identity,name,context,task):
            if name=='shopping_product_hook':return copy.deepcopy(choice)
            if name.endswith('_review'):return {'passed':True,'issues':[],'evidence':'Synthetic integration fixture planning review only'}
            assert '[Bound product hook]' in task and context['shopping_product_analysis']['shopping_video_plan']['hook']['state']=='bound'
            if name.startswith('manual_1'):
                scenes=[]
                for i,(beat,seconds,text) in enumerate([('hook',1.5,choice['opening']['spoken_text']),('core',6.5,'접어서 보관하는 계량 구조입니다.'),('payoff',2,'눈금을 확인하세요.')],1):
                    scenes.append({'scene_id':'product_'+str(i),'title':beat,'visual_action':'Actual test source product','spoken_blocks':[{'kind':'narration','text':text,'audio_tag':'calm voice','audio_tag_reason':'Factual product explanation'}],
                                   'screen_text':[choice['opening']['screen_text']] if i==1 else [],'shorts_beat':beat,'target_duration_seconds':seconds,**({'shopping_hook_evidence_ids':['d']} if i==2 else {})})
                return {'scenes':scenes,'quality_notes':[]}
            return {'cuts':[{'cut_id':'c'+str(i),'scene_id':'product_'+str(i),'image_prompt':'Reviewed source product '+choice['opening']['screen_text'],'references':['Actual test source']} for i in (1,2,3)],'quality_notes':[]}
    runner=Runner();script=manual.generate(0,request,workflow,'hook-fixture',lambda _:None,runner)
    workflow['stages'][0]['output']=script
    frozen=copy.deepcopy(workflow['shopping_product_analysis']['shopping_video_plan']['hook'])
    images=manual.generate(1,request,workflow,'hook-fixture',lambda _:None,runner)
    assert script['scenes'][0]['screen_text']==[frozen['opening']['screen_text']]
    assert images['cuts'][0]['scene_id']==frozen['opening']['scene_id']
    assert workflow['shopping_product_analysis']['shopping_video_plan']['hook']==frozen

import copy
import hashlib
import json
from pathlib import Path
import pytest
from PIL import Image
from worker import shopping_asset_library as assets
from worker.shopping_shorts_plan import recommend, apply

CASES=json.loads((assets.ROOT/'auth-web/tests/shopping-asset-cases.json').read_text(encoding='utf-8'))


def chosen(**extra):
    return dict(version=1,mode='auto',model_id='auto',template_id='auto',background_id='auto',preferences=dict(gender='any',age_band='any',body_type='any',style='any'),**extra)


@pytest.mark.parametrize('case',CASES,ids=lambda c:c['name'])
def test_category_gender_and_deterministic_model_agree_with_web(case):
    product={'name':case['name'],'evidence':[{'id':'n','field':'name','value':case['name']},{'id':'d','field':'description','value':case['description']}],'images':['url']}
    p=recommend(product)
    assert (p['apparel_kind'],p['apparel_model_gender'])==(case['kind'],case['gender'])
    plan=assets.resolve(chosen(),p['apparel_kind'],'https://shop.example/의류🧥',p['apparel_model_gender'])
    if case['kind']:
        assert plan['garment_kind']==case['kind']
        if case['gender']: assert plan['model']['gender']==case['gender']
    else: assert plan is None


def test_every_catalog_image_is_readable_immutable_and_review_scoped():
    lib=assets.LIBRARY
    assert len(lib['models'])==12 and len(lib['templates'])==4 and len(lib['backgrounds'])==3
    refs={r['path']:r for r in [*[m['reference'] for m in lib['models']],*[b['reference'] for b in lib['backgrounds']],*[t['preview'] for t in lib['templates']]]}
    assert len(refs)==17
    for ref in refs.values():
        path=assets.ROOT/'auth-web/public'/ref['path'].lstrip('/')
        assert hashlib.sha256(path.read_bytes()).hexdigest()==ref['sha256']
        with Image.open(path) as image:
            image.load();assert image.size==(ref['width'],ref['height']);assert image.height>image.width
    for m in lib['models']:
        assert not m['review']['product_fit_verified'] and m['wardrobe_scope']=='neutral_reference_only'
    assert {(m['gender'],m['age_band']) for m in lib['models']}=={(g,a) for g in ('female','male') for a in ('20s','30_40s','50_60s')}
    assert all(t['preview_scope']=='synthetic_example_not_sales_product' for t in lib['templates'])


def report(raw=None,kind='tops'):
    value={'input_fingerprint':'fixture-product-variant','shopping_video_plan':{'apparel_kind':kind}}
    assets.bind_report(value,raw,'fixture',30)
    return value


def test_snapshot_nonapparel_auto_and_none_do_not_repeatedly_invalidate():
    for raw in [None,chosen(),{**chosen(),'mode':'none'}]:
        saved=report(raw,kind=None)
        assert 'shopping_asset_plan' not in saved
        assert not assets.selection_changed(saved,raw)
    saved=report(chosen())
    assert assets.selection_changed(saved,{**chosen(),'model_id':'sa-m20-01'})
    assert assets.selection_changed(saved,None)
    assert not assets.selection_changed({},None)


def test_selected_storyboard_clock_real_files_and_missing_product_guard(tmp_path):
    plan=report({**chosen(),'mode':'outerwear','model_id':'sa-m35-01','template_id':'outerwear-detail-v1'})['shopping_asset_plan']
    shots=plan['planned_shots']
    assert shots[0]['planned_start']==0 and shots[-1]['planned_end']==30
    assert sum(s['target_duration_seconds'] for s in shots)==30
    assert [s['shorts_beat'] for s in shots]==['hook','core','core','payoff']
    assert all(Path(p).is_file() for p in assets.verified_library_files(plan))
    with pytest.raises(ValueError,match='실제 상품 사진'):assets.prepare_imagegen_arguments(plan,{},'fixture')
    # Fixture source plumbing only; never a production garment or pixel approval.
    p=tmp_path/'fixture.jpg';Image.new('RGB',(300,400),(39,89,129)).save(p)
    sha=hashlib.sha256(p.read_bytes()).hexdigest()
    source={'local_file':str(p),'sha256':sha,'product_fingerprint':plan['product_fingerprint'],'review':{'status':'approved','source_sha256':sha}}
    views={role:copy.deepcopy(source) for role in plan['source_requirements']}
    args=assets.prepare_imagegen_arguments(plan,views,'fixture only')
    assert args['referenced_image_paths']==assets.verified_library_files(plan)+[str(p.resolve())]
    for bad in [{'product_fingerprint':'wrong'},{'review':{}},{'sha256':'wrong'}]:
        changed=copy.deepcopy(views);changed['front'].update(bad)
        with pytest.raises(ValueError):assets.prepare_imagegen_arguments(plan,changed,'fixture')
    demo=plan['template']['preview'];path=assets.ROOT/'auth-web/public'/demo['path'].lstrip('/')
    views['front']={**source,'local_file':str(path),'sha256':demo['sha256'],'review':{'status':'approved','source_sha256':demo['sha256']}}
    with pytest.raises(ValueError):assets.prepare_imagegen_arguments(plan,views,'fixture')
    changed=copy.deepcopy(plan);changed['model']['reference']['path']='../../outside.png'
    with pytest.raises(ValueError):assets.verified_library_files(changed)


def test_reviewed_product_variant_reaches_prompt_context_and_template_clock(tmp_path):
    from worker.shorts_production import planning
    photo=tmp_path/'fixture.jpg';Image.new('RGB',(300,400),(31,31,31)).save(photo)
    sha=hashlib.sha256(photo.read_bytes()).hexdigest();url='https://images.example.com/black.jpg'
    saved=report(chosen());saved['product']={'selected_options':{'color_code':'09','color_name':'BLACK'},'images':[{'url':url}]}
    source={'local_file':str(photo),'sha256':sha,'product_fingerprint':saved['input_fingerprint'],'source_url':url,'variant':{'color_code':'09'},'review':{'status':'approved','source_sha256':sha}}
    views={role:copy.deepcopy(source) for role in saved['shopping_asset_plan']['source_requirements']}
    context=assets.bind_product_views(saved,views)
    assert context['shopping_product_reference_files']==[str(photo.resolve())]
    assert saved['shopping_asset_plan']['status']=='references_prepared_product_images_reviewed'
    changed=copy.deepcopy(views);changed['front']['variant']['color_code']='69'
    with pytest.raises(ValueError,match='색상'):assets.prepare_imagegen_arguments(saved['shopping_asset_plan'],changed,'fixture only')
    changed=copy.deepcopy(views);changed['front']['source_url']='https://images.example.com/navy.jpg'
    with pytest.raises(ValueError):assets.prepare_imagegen_arguments(saved['shopping_asset_plan'],changed,'fixture only')
    r={'output_format':{'version':1,'mode':'shorts','aspect_ratio':'9:16'},'shorts_production':{'version':1,'target_seconds':30,'structure':'explain'},'web_brief':{'content_type':'shopping_shorts'},'shopping_asset_plan':saved['shopping_asset_plan']}
    assert planning(r)['beat_seconds']=={'hook':6,'core':16.5,'payoff':7.5}
    r['web_brief']={};assert planning(r)['beat_seconds']=={'hook':3,'core':23,'payoff':4}


def test_shopping_manual_handoff_materializes_selected_prompts_without_changing_longform():
    from worker import script_manual_workflow as manual
    from tests.test_script_manual_workflow import SCRIPT,OUTPUTS
    w={'stages':[{'output':copy.deepcopy(SCRIPT)},{'output':copy.deepcopy(OUTPUTS[1])},{'output':copy.deepcopy(OUTPUTS[2])},{'output':copy.deepcopy(OUTPUTS[3])}]}
    original=manual.package(copy.deepcopy(w),{})
    result=manual.package(w,{'web_brief':{'content_type':'shopping_shorts'}})
    assert 'image_prompt' not in original['structure']['scenes'][0]
    assert result['structure']['scenes'][0]['image_prompt']==OUTPUTS[1]['cuts'][0]['image_prompt']
    assert result['structure']['scenes'][0]['video_prompt_required'] is OUTPUTS[2]['selections'][0]['selected']


@pytest.mark.parametrize('mode',['tops','auto'])
def test_real_manual_path_freezes_assets_and_reference_attachments(monkeypatch,tmp_path,mode):
    from tests.test_shopping_product_analysis import Runner,page,URL
    from worker import shopping_product_analysis as product, script_manual_workflow as manual
    from worker.web_topic_submissions import BriefPreparationError
    monkeypatch.setattr(product,'fetch_product_page',lambda _:page())
    original=product.analyze_product
    monkeypatch.setattr(product,'analyze_product',lambda *a,**kw:original(*a,**kw,source_dir=tmp_path))
    raw={**chosen(),'mode':mode,'model_id':'sa-f35-01','template_id':'tops-essential-v1' if mode=='tops' else 'auto','background_id':'living-warm'}
    request={'mode':'new','manual_stages':True,'production_mode':'standard','web_brief':{'content_type':'shopping_shorts','product_url':URL,'shopping_asset_selection':raw},'output_format':{'version':1,'mode':'shorts','aspect_ratio':'9:16'},'shorts_production':{'version':1,'target_seconds':30,'structure':'explain'}}
    class ScriptRunner(Runner):
        def _stage(self,identity,name,context,task):
            if name=='02_shopping_product_analysis':return super()._stage(identity,name,context,task)
            if name.endswith('_review'):return {'passed':True,'issues':[],'evidence':'Fixture source handoff'}
            p=context.get('shopping_asset_plan')
            if p:
                assert p['selection']==raw
                assert context['shopping_library_reference_files']==assets.verified_library_files(p)
                assert '[Shopping asset library]' in task
                shots=p['planned_shots']
            else:
                assert mode=='auto' and 'shopping_library_reference_files' not in context
                shots=[dict(scene_id=str(i),label=b,direction='Product closeup',shorts_beat=b,target_duration_seconds=d) for i,(b,d) in enumerate([('hook',6),('core',18),('payoff',6)])]
            if name.startswith('manual_2'):
                return {'cuts':[{'cut_id':s['scene_id'],'scene_id':s['scene_id'],'image_prompt':'Fixed portrait product reference','references':context.get('shopping_library_reference_files',[])} for s in shots],'quality_notes':[]}
            return {'scenes':[{'scene_id':s['scene_id'],'title':s['label'],'visual_action':s['direction'],'spoken_blocks':[],'shorts_beat':s['shorts_beat'],'target_duration_seconds':s['target_duration_seconds']} for s in shots],'quality_notes':[]}
    runner=ScriptRunner();candidate=manual.initial('assets-fixture',request,lambda _:None,runner=runner)
    assert candidate['manual_workflow']['shopping_product_analysis']['shopping_asset_selection']==raw
    if mode=='tops':assert candidate['structure']['shopping_asset_plan']['selection']==raw
    else: assert 'shopping_asset_plan' not in candidate['structure']
    manual.generate(1,request,candidate['manual_workflow'],'assets-fixture',lambda _:None,runner=runner)
    request['web_brief']['shopping_asset_selection']={**raw,'model_id':'sa-f20-01'}
    with pytest.raises(BriefPreparationError):manual.generate(1,request,candidate['manual_workflow'],'assets-fixture',lambda _:None,runner=runner)

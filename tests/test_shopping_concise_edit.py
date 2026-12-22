import copy
import pytest
from worker.shopping_editorial import concise_policy,concise_script_task,validate_concise_script
from worker.shopping_automatic import validate_shot_scope


def request():
    return {'web_brief':{'shopping_automation':{'source_strategy':'product_originals','target_seconds':20}}}


def script():
    return {'scenes':[
        {'scene_id':'product_1','target_duration_seconds':1.7,'screen_text':['노트북, 세워두면?'],'spoken_blocks':[{'text':'노트북을 세우면?'}]},
        {'scene_id':'product_2','spoken_blocks':[{'text':'양쪽 받침 구조를 보세요.'}]},
        {'scene_id':'product_3','spoken_blocks':[{'text':'접촉부와 놓을 공간도 확인하세요.'}]}]}


def plan():
    return {'editorial_profile':'concise_source/v1','concise_edit':concise_policy(request()),'shots':[{'scene_id':'product_'+str(i)} for i in range(1,4)]}


def test_new_source_first_contract_preserves_locked_longform_and_other_modes():
    p=concise_policy(request())
    assert p['hook_seconds']==2 and p['max_spoken_units']==100 and not p['repeat_to_fill']
    assert 'target_duration_seconds' in concise_script_task(request())
    for r in [{},{'web_brief':{'shopping_automation':{'source_strategy':'ai_tryon'}}},
              {'output_format':{'mode':'longform'},**request()},
              {'web_brief':{**request()['web_brief'],'existing_scenes':[{'approved':'words'}]}}]:
        assert concise_policy(r) is None
        original=copy.deepcopy(script());validate_concise_script(original,r,plan());assert original==script()
    validate_concise_script({},request(),{'shots':[]})  # pre-existing untagged plan
    validate_concise_script({},request(),{'editorial_profile':'concise_source/v1','shots':[]})  # saved pre-contract plan


def test_concise_script_accepts_short_product_hook_without_altering_words():
    value=script();before=copy.deepcopy(value)
    validate_concise_script(value,request(),plan());assert value==before
    validate_shot_scope(0,value,request(),{'shopping_product_analysis':{'shopping_product_visual_plan':plan()}})


@pytest.mark.parametrize('change',[
    lambda v:v['scenes'][0].update(screen_text=[]),
    lambda v:v['scenes'][0].update(target_duration_seconds=3),
    lambda v:v['scenes'][0].update(spoken_blocks=[{'text':'안녕하세요 오늘은 이 제품을 소개합니다'}]),
    lambda v:v['scenes'][1].update(spoken_blocks=[{'text':'상세 설명입니다'*30}]),
    lambda v:v['scenes'][2].update(spoken_blocks=[{'text':'양쪽 받침 구조를 보세요.'}]),
])
def test_long_intro_overlong_copy_or_duplicate_utterance_returns_to_script_repair(change):
    value=script();change(value)
    with pytest.raises(ValueError):validate_shot_scope(0,value,request(),{'shopping_product_analysis':{'shopping_product_visual_plan':plan()}})


def test_measured_studio_hero_rejects_both_empty_margins_and_cut_product_edges(tmp_path):
    import hashlib
    from PIL import Image,ImageDraw
    from worker.shopping_editorial import studio_subject_box
    from worker.shopping_product_visuals import validate_plan
    p=tmp_path/'product.png';image=Image.new('RGB',(600,800),'#f4f3ef');ImageDraw.Draw(image).rectangle((170,220,430,650),fill='#222222');image.save(p)
    subject=studio_subject_box(p);candidate={'id':1,'local_file':str(p),'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'studio_subject_box':subject}
    shot={'candidate_id':1,'box':subject,'source_evidence':'Complete dark fixture object','camera':{'kind':'push_in'},'ai_video':False}
    good=validate_plan({'shots':[shot]},[candidate],1)
    assert good['shots'][0]['framing_metrics']['subject_width_fraction']==1
    for box in [{'x':0,'y':0,'width':600,'height':800},{**subject,'x':subject['x']+8,'width':subject['width']-8}]:
        with pytest.raises(ValueError):validate_plan({'shots':[{**shot,'box':box}]},[candidate],1)

import copy
import pytest
from worker.shopping_ugc import direction,validate_output,CATALOG
from worker.shopping_shorts_plan import recommend,stage_task
from worker.shopping_asset_library import bind_report
from tests.test_shopping_asset_library import chosen

def report():
    product={'name':'코튼 티셔츠','evidence':[{'id':'n','field':'name','value':'코튼 티셔츠'},{'id':'d','field':'description','value':'검은색 반소매 크루넥'}],'images':['fixture']}
    return {'product':product,'input_fingerprint':'f'*64,'shopping_video_plan':recommend(product,{'version':1,'format':'ugc_review','visual_style':'auto'})}

def test_ugc_auto_model_background_and_frozen_shots_preserve_legacy_template():
    r=report();bind_report(r,chosen(),'fixed-product',30,5);p=r['shopping_asset_plan']
    assert p['background']['id']=='living-warm' and len(p['planned_shots'])==5
    assert p['planned_shots'][0]['ugc_beat']=='question'
    assert p['planned_shots'][-1]['ugc_beat']=='selection_tip'
    assert 'head-and-shoulders' in p['planned_shots'][0]['direction']
    assert 'small head nod' in p['planned_shots'][0]['direction']
    assert p['planned_shots'][0]['presenter_framing']=='head_shoulders'
    assert 'eyes-only gaze' in p['template']['shots'][-1]['direction']
    assert 'full-motion' in stage_task(r)
    original=report();original['shopping_video_plan']=recommend(original['product']);bind_report(original,chosen(),'fixed-product',30,5)
    assert original['shopping_asset_plan']['background']['id']=='studio-neutral'
    assert 'ugc_direction' not in original['shopping_asset_plan']

@pytest.mark.parametrize('line',['내돈내산 리뷰예요.','제가 구매했어요.','일주일 사용했어요.','저는 재구매하려고요.','I bought this last week.'])
def test_ugc_rejects_fictional_personal_experience(line):
    with pytest.raises(ValueError):validate_output(0,{'scenes':[{'spoken_blocks':[{'text':line}],'screen_text':[CATALOG['disclosure']]}]},report())

def test_observation_is_allowed_disclosure_is_nonspoken_and_non_ugc_is_unchanged():
    value={'scenes':[{'spoken_blocks':[{'text':'목선과 어깨부터 볼게요. 소매가 넓게 떨어지는 디자인이에요.'}],'screen_text':['핏을 볼 세 가지',CATALOG['disclosure']]}]}
    validate_output(0,value,report())
    value['scenes'][0]['screen_text']=[]
    with pytest.raises(ValueError):validate_output(0,value,report())
    validate_output(0,value,{})
    assert direction('auto','fashion') is None

def test_ugc_cannot_replace_requested_presenter_motion_with_no_video_or_eyes_only():
    r=report();r['shopping_asset_plan']={}
    r['shopping_asset_plan']={'model':{'id':'fixture'}}
    for selections in [[],[{'selected':True,'video_prompt':'eyes-only gaze change'}]]:
        with pytest.raises(ValueError):validate_output(2,{'selections':selections},r)
    validate_output(2,{'selections':[{'selected':True,'video_prompt':'One small open-palm gesture, stationary body and exact garment.'}]},r)
    validate_output(2,{'selections':[]},r,{'video_scene_count':0})

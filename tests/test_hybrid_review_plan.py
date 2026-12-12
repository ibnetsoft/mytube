import copy
import pytest
from worker.hybrid_review_plan import compile_work_orders,fingerprint

def fixture():
    film={'fps':24,'duration':32,'audio_sha256':'a'*64,'source_text':{'original':'성녀님.'},'subtitles':[{'text':'성녀님.','start':0,'end':1}],'voice_timeline':[{'file_sha256':'b'*64,'spoken_start':0,'spoken_end':1}],'assets':{'original':{}}}
    cut={'id':'contact','start_frame':0,'end_frame':768,'method':'flow','provider':'flow','source_generation_seconds':8,'use_normal_speed':True,'discard_generated_audio':True,'flow_prompt':'One source-bound brief hand gesture, fixed camera.','source_assets':['original'],'character_travel':False,'fallback_requires_new_revision':True,'prepare':['reviewed clean first frame'],'purpose':'거부 반응','visible_change':'손 접촉과 상대 반응','method_reason':'Continuous short contact','acceptance':'Visible preparation, contact and reaction','repair':'Prepare new reviewed key states and revise route'}
    plan={'contract':'hybrid_psd_review_plan/v1','stage':'planning','fps':24,'frames':768,'audio_sha256':film['audio_sha256'],'source_text_sha256':fingerprint(film['source_text']),'subtitles_sha256':fingerprint(film['subtitles']),'voice_timeline_sha256':fingerprint(film['voice_timeline']),'generated_video_provider':'flow','final_compositor':'ae','cuts':[cut]}
    return plan,film

def test_work_orders_do_not_claim_submission_or_source_completion():
    p,f=fixture();r=compile_work_orders(p,f)
    assert r['production_submitted'] is False and r['actual_new_media_reviewed'] is False
    assert r['orders'][0]['stage']=='source_preparation'
    assert r['final_mix_state']=='to_be_locked_after_actual_action_review'

@pytest.mark.parametrize('change',[
 lambda p:p.update(audio_sha256='c'*64),
 lambda p:p.update(voice_timeline_sha256='c'*64),
 lambda p:p.update(source_text_sha256='c'*64),
 lambda p:p.update(subtitles_sha256='c'*64),
 lambda p:p['cuts'][0].update(provider='other_generator'),
 lambda p:p['cuts'][0].update(start_frame=1),
 lambda p:p['cuts'][0].update(end_frame=767),
 lambda p:p['cuts'][0].update(character_travel=True),
 lambda p:p['cuts'][0].update(use_normal_speed=False),
 lambda p:p['cuts'][0].update(fallback_requires_new_revision=False),
 lambda p:p['cuts'][0].update(acceptance=''),
 lambda p:p['cuts'][0].update(source_assets=['unreviewed']),
])
def test_work_orders_reject_unsupported_generation_and_silent_downgrades(change):
    p,f=fixture();change(p)
    with pytest.raises(ValueError):compile_work_orders(p,f)

def test_engine_selection_is_per_cut_and_not_a_flow_quota():
    p,f=fixture();c=p['cuts'][0];c.update(method='motion',motion_controls=['reviewed_eye_states'],review_actual_alpha_and_underlay=True)
    assert compile_work_orders(p,f)['orders'][0]['method']=='motion'
    c['method']='ae'
    assert compile_work_orders(p,f)['orders'][0]['method']=='ae'

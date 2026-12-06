import copy
import pytest
from worker import shorts_production as s
from worker import script_manual_workflow as m
from worker.codex_local_console import StartRequest
from worker.web_topic_submissions import generation_request

SHORTS = {'mode':'new','production_mode':'standard','output_format':{'version':1,'mode':'shorts','aspect_ratio':'9:16'},'shorts_production':{'version':1,'target_seconds':35,'structure':'problem_solution'}}

def test_opt_in_only_and_exact_seconds_through_web_model():
    old={'mode':'new','duration_minutes':15}
    assert s.prepare_request(old) is old
    package={'structure':{'scenes':[]}}
    assert s.attach(package,old) is package
    row={'id':'brief','request_data':{**SHORTS,'title':'Test','story':'One event','category':'Story','duration_minutes':15,'language':'ko','setting_country':'한국','era_region':'현대','image_style':'실사'}}
    parsed=StartRequest.model_validate(generation_request(row))
    assert parsed.duration_seconds==35 and parsed.duration_minutes==1 and parsed.manual_stages
    assert s.planning(parsed.model_dump())['timing_basis']=='planned_not_recorded'
    assert sum(s.planning(SHORTS)['beat_seconds'].values())==35
    silent=StartRequest.model_validate({**SHORTS,'production_mode':'nonverbal_preschool'})
    assert silent.duration_seconds==35 and not silent.manual_stages
    with pytest.raises(ValueError):StartRequest(duration_seconds=35)

def test_beats_budget_and_no_legacy_duration_change():
    script={'scenes':[{'shorts_beat':beat,'target_duration_seconds':sec} for beat,sec in [('hook',3),('core',27),('payoff',5)]]}
    s.validate_script(script,SHORTS)
    for bad in [list(reversed(script['scenes'])),script['scenes'][:-1],[{**script['scenes'][0],'target_duration_seconds':float('nan')}]]:
        with pytest.raises(ValueError):s.validate_script({'scenes':bad},SHORTS)
    s.validate_script({'scenes':[]},{})

def test_actual_manual_stage_receives_short_budget_and_persists_output_for_web_handoff():
    calls=[]
    class Runner:
        def _stage(self,identity,name,context,task):
            calls.append((name,context,task))
            if name.endswith('_review'):return {'passed':True,'issues':[],'evidence':'Planned script review only'}
            return {'scenes':[{'scene_id':str(i),'title':b,'visual_action':'A hand closes the box.','spoken_blocks':[], 'shorts_beat':b,'target_duration_seconds':n} for i,(b,n) in enumerate([('hook',3),('core',27),('payoff',5)])],'quality_notes':[]}
    value=m.initial('fixture',copy.deepcopy(SHORTS),lambda _:None,runner=Runner())
    assert calls[0][1]['shorts_plan']['target_seconds']==35
    assert 'shorts_beat' in calls[0][2] and '0.17' in calls[0][2]
    assert value['structure']['render_settings']['output_format']==SHORTS['output_format']
    assert value['structure']['render_settings']['subtitle_pos_y']==20
    assert value['structure']['shorts_production']==SHORTS['shorts_production']
    assert '9:16' in s.stage_task(1,SHORTS) and 'acting hand' in s.stage_task(2,SHORTS)
    assert s.stage_task(1,{})==''

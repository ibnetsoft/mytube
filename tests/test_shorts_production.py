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

def test_image_plan_cannot_claim_unregistrable_duplicate_scene_cuts():
    workflow={'stages':[{'output':{'scenes':[{'scene_id':'S1'},{'scene_id':'S2'}]}}]}
    s.validate_image_handoff({'cuts':[{'scene_id':'S1'},{'scene_id':'S2'}]},workflow)
    with pytest.raises(ValueError):s.validate_image_handoff({'cuts':[{'scene_id':'S1'},{'scene_id':'S1'},{'scene_id':'S2'}]},workflow)

def test_manual_inline_context_preserves_operator_notes_without_tripling_guidance():
    guide='actual common instructions'
    approved='prefix\n'+guide+'\noperator correction'
    original={'confirmed_settings':{**SHORTS,'_approved_guidance':approved},'production_guidance':guide,'approved_guidance':approved}
    prepared=s.manual_stage_context('manual-test',original)
    assert '_approved_guidance' not in prepared['confirmed_settings']
    assert prepared['production_guidance']==guide and 'operator correction' in prepared['approved_guidance']
    assert 'actual common instructions' not in prepared['approved_guidance']
    assert original['confirmed_settings']['_approved_guidance']==approved
    assert s.manual_stage_context('manual-test',{'confirmed_settings':{'mode':'new'}}) is None
    assert s.manual_stage_context('local-test',original) is None

@pytest.mark.skipif(__import__('os').name != 'nt', reason='Windows transport regression')
def test_real_shorts_runner_receives_utf8_inline_without_filesystem_or_cloud_tools(monkeypatch,tmp_path):
    import subprocess
    from pathlib import Path
    from worker import codex_content_runner as runner
    monkeypatch.setattr(runner,'PROJECT_ROOT',tmp_path)
    monkeypatch.setattr(runner,'OUTPUT_DIR',tmp_path/'output')
    captured={}
    def run(command,**kwargs):
        captured['command']=command
        captured['prompt']=kwargs['stdin'].read().decode('utf-8')
        Path(command[command.index('--output-last-message')+1]).write_text('{"scenes":[]}',encoding='utf-8')
        return subprocess.CompletedProcess(command,0)
    monkeypatch.setattr(runner.subprocess,'run',run)
    stage=runner.CodexStagedContentRunner(runner.CodexContentConfig('codex','',60))
    stage._stage('manual-qa','manual_1_1',{'confirmed_settings':SHORTS,'production_guidance':'책상 정리 테스트'},'Write the requested script.')
    assert '책상 정리 테스트' in captured['prompt'] and 'Use this JSON as source data' in captured['prompt']
    for feature in ['shell_tool','apps','plugins']:
        assert any(captured['command'][i:i+2]==['--disable',feature] for i in range(len(captured['command'])-1))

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

"""The Astra response is untrusted even with structured generation."""
import copy
import pytest
from worker.blender_story import validate_plan, PlanError, prompt
from worker.blender_scene_render import validate

def sample():
    view=dict(aim=[0,0,1],span=6,angle=0,elevation=8)
    keys=[dict(frame=f,at=[x,0,1],scale=1,rotation=[0,0,0]) for f,x in [(1,-2),(40,2)]]
    return dict(intent='장면',light='day',sky='#CDA842',ground='floor',ground_color='#284691',
                shots=[dict(start=f,action='행동',opening=view,closing=view) for f in [1,25]],
                objects=[dict(name='주인공',shape='person',color='#E6C051',material='matte',size=[.6,.4,2],keys=keys)])

def test_story_director_is_required_and_context_is_scoped():
    spec=dict(contract='blender_scene/v1',clock=dict(frames=960,fps=24,duration_seconds=40),
              size=dict(width=720,height=1280),private='not-shared',
              settings=dict(template='script_3d',title='테스트',director=True,story=dict(current='차가 달린다')))
    validate(spec)
    assert '차가 달린다' in prompt(spec) and 'not-shared' not in prompt(spec)
    spec['settings']['director']=False
    with pytest.raises(ValueError):validate(spec)
    spec['settings'].update(director=True,story=dict(current=''))
    with pytest.raises(ValueError):validate(spec)

def test_story_schema_preserves_approved_motion():
    data=sample()
    assert validate_plan(copy.deepcopy(data),48)==data

@pytest.mark.parametrize('edit',[
    lambda p:p.update(python='run'),
    lambda p:p['objects'][0].update(shape='script'),
    lambda p:p['objects'][0].update(file='/outside'),
    lambda p:p['objects'][0].update(color='bad'),
    lambda p:p['objects'][0]['keys'][0].update(frame=True),
    lambda p:p['objects'][0]['keys'][1].update(frame=1),
    lambda p:p['objects'][0]['keys'][1].update(at=[-2,0,1]),
    lambda p:p['shots'][0].update(start=2),
    lambda p:p['shots'][1].update(start=48),
    lambda p:p['shots'][0]['opening'].update(span=float('nan')),
    lambda p:p['objects'][0]['keys'][1].update(scale=-1),
    lambda p:p['objects'][0]['keys'][1].update(rotation=[0,0,1e20]),
    lambda p:p.update(objects=p['objects']*49),
])
def test_untrusted_or_static_plan_is_rejected(edit):
    data=sample()
    edit(data)
    with pytest.raises(PlanError):validate_plan(data,48)

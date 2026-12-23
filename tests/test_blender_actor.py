import copy
import pytest
from worker.blender_korean import align, decompose, pose, track
from worker.blender_duel import compile_duel,exchange_clock
from worker.blender_actor import actors_for, mouth_frames
from worker.blender_story import validate_plan,PlanError,prompt

def example():
    view=dict(aim=[0,0,1.5],span=1.3,angle=0,elevation=0)
    actor=dict(role='진행자',at=[0,0],yaw=0,beats=[dict(start=1,move='Talk',face='smile',to=[0,0],yaw=0)])
    return dict(intent='인사',light='studio',sky='#EEEEEE',ground='floor',ground_color='#616161',
                shots=[dict(start=1,action='인사',opening=view,closing=view)],actors=[actor],objects=[])

def test_korean_acoustic_alignment_and_silence():
    import numpy as np
    assert ''.join(decompose('함께 볼까요?'))=='ㅎㅏㅁㄲㅔ ㅂㅗㄹㄲㅏㅇㅛ'
    assert decompose('10%')==[]
    assert all(pose(c)=='A' for c in 'ㅂㅃㅍㅁ')
    assert len({pose(c) for c in 'ㅏㅓㅜㅣㅡ'})==5
    logits=np.eye(3)[[2,0,2,0,2,1,2]]*8
    assert align(logits,[0,0,1],2)==[1,3,5]
    assert align(logits[:2],[0,0],2) is None
    assert align(np.eye(3)[[2]*12],[0,1],2) is None
    keys=track('ㅂㅏ',[3,7],10,26,24,[.08]*16+[0]*10)
    assert keys[0][0]>=10 and keys[-1][0]<=16
    assert 'A' in [k[1] for k in keys] and 'D' in [k[1] for k in keys]

def test_paired_actors_and_timing():
    cast=[dict(role='A'),dict(role='B')]
    plan=example()
    del plan['actors']
    plan['exchanges']=[dict(start=1,attacker='B',move='Kick',response='Evade'),
                       dict(start=25,attacker='A',move='Jab',response='Block')]
    result=compile_duel(validate_plan(plan,48,cast,True),cast)
    assert [[b['move'] for b in actor['beats']] for actor in result['actors']]==[['Evade','Jab'],['Kick','Block']]
    assert [f for f,e,p in exchange_clock(plan['exchanges'],48) if p['hit']]==[12,36]
    with pytest.raises(PlanError):validate_plan(plan,48,cast[:1],True)
    for change in [dict(start=7),dict(move='invalid'),dict(attacker='C')]:
        wrong=copy.deepcopy(plan)
        wrong['exchanges'][1].update(change)
        with pytest.raises(PlanError):validate_plan(wrong,48,cast,True)

def test_voice_cues_never_animate_listener_or_silence():
    cues=[dict(start=0,end=.25,value='D'),dict(start=.25,end=.5,value='X'),dict(start=.5,end=1,value='E')]
    lines=[dict(actor='A',start=1,end=12),dict(actor='B',start=13,end=23),dict(actor='',start=24,end=24)]
    tracks=mouth_frames(dict(frames=24,fps=24),lines,cues,[0]+[.05]*23)
    assert [f[0] for f in tracks['A']]==list(range(2,7))
    assert [f[0] for f in tracks['B']]==list(range(13,24))
    with pytest.raises(ValueError):mouth_frames(dict(frames=24,fps=24),lines,cues,[0]*24)

def test_cast_is_required_and_plan_cannot_replace_model():
    cast=[dict(role='진행자',model='mei_casual')]
    p=example()
    assert validate_plan(p,48,cast)==p
    for edit in [dict(model='kenji_formal'),dict(role='other'),dict(beats=[])]:
        bad=copy.deepcopy(p);bad['actors'][0].update(edit)
        with pytest.raises(PlanError):validate_plan(bad,48,cast)
    spec=dict(settings=dict(story=dict(current='안녕하세요'),cast=cast),recording=dict(path='private.wav'),
              clock=dict(frames=48,fps=24),size=dict(width=1280,height=720))
    assert 'private.wav' not in prompt(spec)
    cast[0]['model']='../../bad'
    with pytest.raises(ValueError):actors_for(spec)

@pytest.mark.parametrize('move',['Run','Jump','Dodge','Punch','Kick','Crouch'])
def test_combo_and_invalid_timings(move):
    p=example();cast=[dict(role='진행자',model='mei_casual')]
    p['actors'][0]['beats'].append(dict(start=26,move=move,face='neutral',to=[1,0],yaw=90))
    assert validate_plan(p,48,cast)==p
    p['actors'][0]['beats'][1]['start']=2
    with pytest.raises(PlanError):validate_plan(p,48,cast)

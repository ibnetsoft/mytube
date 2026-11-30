"""A user-selected whole-frame impact on the recorded cut's frame clock."""
import math
import re


def is_default_shake(choice):
    # A bespoke instruction (strength, repetitions, protected subjects, etc.)
    # still goes through the source-aware editor compiler.
    note = re.sub(r'[\s.!。]+', '', choice.get('note') or '').casefold()
    return choice.get('id') == 'impact_shake' and note in (
        '', '화면전체흔들림', '전체화면흔들림', '화면흔들림', '화면전체', '전체화면',
        '전체화면흔들기', '화면전체흔들기', 'fullscreenshake', 'wholeframeshake',
    )


def freeze_shake(choice, duration, fps):
    at = choice['at']
    if type(at) not in (int, float) or not 0 <= at <= 1 or fps not in (24, 30):
        raise ValueError('충격 흔들림의 적용 시점과 프레임 속도를 확인해 주세요.')
    frames = math.ceil(duration * fps - 1e-7)
    if frames < 4:
        raise ValueError('충격 흔들림에 필요한 씬 길이는 최소 4프레임입니다.')
    # Clamp an end-of-cut selection to the final playable window and leave
    # a neutral frame on each side of the impulse. All earlier/later art holds.
    span = min(round(.25 * fps), frames - 1)
    start = min(round(at * duration * fps), frames - 1 - span)
    keys = []
    for i in range(span + 1):
        offset = 0 if i in (0, span) else (-1 if i % 2 == 0 else 1) * (span-i)/(span-1)
        keys.append({'frame':start+i, 'dx':.006 * offset, 'dy':-.004 * offset,
                     'scale':1 + .016 * abs(offset)})
    return {'kind':'impact_shake', 'start_frame':start, 'end_frame':start+span, 'fps':fps, 'keys':keys}


def with_editor_shake_jsx(script, plan):
    if not plan.get('editor_impact_shake'):
        return script
    queue = '    var item=app.project.renderQueue.items.add(comp);'
    if script.count(queue) != 1:
        raise ValueError('충격 흔들림을 적용할 최종 AE 컴포지션을 찾지 못했습니다.')
    # Nest the already composited artwork. This keeps native still states,
    # mouths, depth layers, transitions and frame holds in the same transform.
    wrapper = '''
    comp.name="ae_scene_before_editor_impact";
    var shaken=app.project.items.addComp("ae_scene",O.width,O.height,1,S.duration,S.fps);
    var impactLayer=shaken.layers.add(comp);
    var impactTransform=impactLayer.property("ADBE Transform Group");
    var pos=impactTransform.property("ADBE Position"), size=impactTransform.property("ADBE Scale");
    var impactKeys=P.editor_impact_shake.keys;
    for(var q=0;q<impactKeys.length;q++){
      var k=impactKeys[q], t=k.frame/S.fps;
      pos.setValueAtTime(t,[O.width*(.5+k.dx),O.height*(.5+k.dy)]);
      size.setValueAtTime(t,[100*k.scale,100*k.scale]);
    }
    linear(pos); linear(size);
    comp=shaken;
'''
    return script.replace(queue, wrapper + queue)

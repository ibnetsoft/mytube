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


def freeze_shake(choice, duration, fps, *, intensity=.5):
    at = choice['at']
    if (type(at) not in (int, float) or not 0 <= at <= 1 or fps not in (24, 30)
            or not math.isfinite(duration) or duration <= 0):
        raise ValueError('충격 흔들림의 적용 시점과 프레임 속도를 확인해 주세요.')
    if 'duration_seconds' in choice:
        seconds = choice['duration_seconds']
        if type(seconds) not in (int, float) or not .1 <= seconds <= duration:
            raise ValueError('충격 흔들림 지속시간은 0.10초 이상이며 씬 길이 안에 있어야 합니다.')
        last = math.floor(duration * fps + 1e-7) - 1
        start = math.floor(at * duration * fps + .5)
        span = math.floor(seconds * fps + .5)
        if not 2 <= span <= last - start:
            raise ValueError('충격 흔들림이 씬 끝을 넘습니다. 시작 지점을 앞당기거나 지속시간을 줄여 주세요.')
    else:
        # Already saved directions use the original rounding and end-of-cut placement.
        frames = math.ceil(duration * fps - 1e-7)
        if frames < 4:
            raise ValueError('충격 흔들림에 필요한 씬 길이는 최소 4프레임입니다.')
        span = min(round(.25 * fps), frames - 1)
        start = min(round(at * duration * fps), frames - 1 - span)
    if type(intensity) not in (int, float) or not .05 <= intensity <= 1:
        raise ValueError('세부 지시에 맞는 충격 흔들림 강도를 확인해 주세요.')
    # Match the amplitude range of the existing AE impact operation. The ordinary
    # preset has intensity .5, a horizontal excursion of .006 of the frame.
    gain = (.002 + .008 * intensity) / .006
    keys = []
    for i in range(span + 1):
        offset = 0 if i in (0, span) else gain * (-1 if i % 2 == 0 else 1) * (span-i)/(span-1)
        keys.append({'frame':start+i, 'dx':.006 * offset, 'dy':-.004 * offset,
                     'scale':1 + .016 * abs(offset)})
    return {'kind':'impact_shake', 'start_frame':start, 'end_frame':start+span, 'fps':fps, 'keys':keys,
            **({'duration_seconds':seconds} if 'duration_seconds' in choice else {})}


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

import copy
import pytest
from worker.elevenlabs_performance import validate_performance, plan_performance


def test_tags_are_separate_and_unicode_anchors_preserve_the_script():
    scenes = [{'scene_number': 1, 'scene_text': '🌙 静かに。ねえ、本当なの？'}]
    before = copy.deepcopy(scenes)
    plan = validate_performance({'scenes': [{'scene_number': 1, 'cues': [
        {'before': 'ねえ、本当なの？', 'occurrence': 1, 'tag': 'whispers', 'reason': 'A private question'}]}]}, scenes)
    assert scenes == before
    assert plan['scenes'][0]['cues'][0]['offset'] == 6
    assert plan['scenes'][0]['source_text'] == scenes[0]['scene_text']


@pytest.mark.parametrize('change', [{'tag': 'explosion'}, {'before': 'not in source'}, {'occurrence': 0}, {'reason': ''}])
def test_invalid_or_invented_directions_fail_closed(change):
    cue = {'before': 'hello', 'occurrence': 1, 'tag': 'curious', 'reason': 'A question'}
    with pytest.raises(ValueError):
        validate_performance({'scenes': [{'scene_number': 1, 'cues': [{**cue, **change}]}]}, [{'scene_number': 1, 'scene_text': 'hello'}])


def test_generation_repairs_invalid_stage_output_without_fabricating_tags():
    calls = []
    def stage(job, name, context, task):
        calls.append(context)
        return {'scenes': [{'scene_number': 1, 'cues': [
            {'before': 'hello', 'occurrence': 1, 'tag': 'calm voice', 'reason': 'A neutral greeting'}]}]} if len(calls) > 1 else {'scenes': []}
    plan = plan_performance(stage, 'new', [{'scene_number': 1, 'scene_text': 'hello'}], 'en')
    assert len(calls) == 2
    assert calls[1]['validation_feedback']
    assert plan['scenes'][0]['cues'][0]['tag'] == 'calm voice'


def test_generated_speech_cannot_succeed_without_an_initial_tag():
    def stage(*args):
        return {'scenes': [{'scene_number': 1, 'cues': []}]}
    with pytest.raises(ValueError, match='initial audio tag'):
        plan_performance(stage, 'new', [{'scene_number': 1, 'scene_text': 'hello'}], 'en')
    silent = plan_performance(stage, 'silent', [{'scene_number': 1, 'scene_text': ''}], 'en')
    assert silent['scenes'][0]['cues'] == []


def test_manual_plan_resets_speakers_preserves_unicode_and_rebinds_edits():
    from worker.elevenlabs_performance import manual_performance
    scenes = [{'spoken_blocks': [
        {'kind': 'dialogue', 'speaker': '서진', 'text': '🌙 그만해!', 'audio_tag': 'angry', 'audio_tag_reason': '분노하며 제지한다.'},
        {'kind': 'narration', 'text': '바람이 멎었다.', 'audio_tag': 'calm voice', 'audio_tag_reason': '차분한 장면 전환.'}]},
        {'spoken_blocks': []}]
    before = copy.deepcopy(scenes)
    plan = manual_performance(scenes, required=True)
    assert scenes == before
    assert plan['scenes'][0]['source_text'] == '🌙 그만해!\n바람이 멎었다.'
    assert plan['scenes'][0]['cues'][1]['offset'] == len('🌙 그만해!\n')
    assert plan['scenes'][1]['cues'] == []
    scenes[0]['spoken_blocks'][0]['text'] = '정말 그만해!'
    updated = manual_performance(scenes, required=True)
    assert updated['scenes'][0]['source_sha256'] != plan['scenes'][0]['source_sha256']
    assert updated['scenes'][0]['cues'][1]['offset'] == len('정말 그만해!\n')


def test_manual_legacy_readback_and_missing_tag_rejection():
    from worker.elevenlabs_performance import manual_performance
    scenes = [{'spoken_blocks': [{'kind': 'narration', 'text': '기존 대본'}]}]
    assert manual_performance(scenes) is None
    with pytest.raises(ValueError, match='오디오 태그'):
        manual_performance(scenes, required=True)

import copy
import sys
from pathlib import Path
from types import SimpleNamespace
import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
from dialogue_acting import prepare, bind
from ae_scene_animation import resolved_layers, write_scene_jsx
from ae_scene_review_contract import sample_times


def fixture(tmp_path):
    from test_ae_scene_production import plan as base_plan
    plan = base_plan()
    plan['layers'] = [plan['layers'][0],
        {'id': 'jiwoo', 'role': 'character', 'z_index': 1, 'source_ids': ['a']},
        {'id': 'minjun', 'role': 'character', 'z_index': 2, 'source_ids': ['b']}]
    files = []
    for i, name in enumerate(('jiwoo', 'minjun')):
        p = tmp_path / (name + '.png')
        picture = Image.new('RGBA', (plan['width'], plan['height']))
        picture.paste((255, 120, 80, 255), (10+i*300, 10, 110+i*300, 110))
        picture.save(p)
        files.append({'layer_id': name, 'role': 'layer', 'path': p})
    proposal = {'status': 'ready', 'tracks': [
        {'actor': '지우', 'layer_id': 'jiwoo', 'edit_bounds': [0, 0, .2, .3],
         'states': [{'quote': '내일 약속인데', 'phase': 'end', 'change': '놀라 폰을 본다', 'reason': '날짜 착각'}]},
        {'actor': '민준', 'layer_id': 'minjun', 'edit_bounds': [.2, 0, .5, .3],
         'states': [{'quote': '그럼 오늘은', 'phase': 'start', 'change': '작은 설명 손짓', 'reason': '답변 준비'}]}]}
    snapshot = {'dialogue_acting': {'contract': 'dialogue_acting/v1', 'enabled': True},
                'scene_context': {'scene_text': '지우야, 내일 약속인데? 어? 그럼 오늘은?'}}
    calls = []
    def generate(**kwargs):
        calls.append(kwargs)
        image = Image.open(kwargs['reference']).convert('RGBA')
        # Deliberate color drift OUTSIDE the edit box must not enter the asset.
        image.putpixel((image.width-1, image.height-1), (100, 0, 0, 255))
        output = kwargs['work_dir'] / 'candidate.png'
        image.save(output)
        return output
    runner = SimpleNamespace(_stage=lambda *args: proposal)
    return plan, files, snapshot, proposal, runner, SimpleNamespace(generate=generate), calls


def test_two_actors_keep_separate_layers_and_preserve_pixels_outside_edit(tmp_path):
    plan, files, request, _, runner, generator, calls = fixture(tmp_path)
    original = copy.deepcopy(plan)
    prepared, saved, _ = prepare(plan, files, request, runner, generator, tmp_path)
    assert plan == original
    assert len(prepared['dialogue_acting_plan']['tracks']) == 2 and len(calls) == 2
    assert all(l.get('motion', [{}])[0].get('opacity') == 0 for l in prepared['layers'] if l['id'].startswith('acting_'))
    for f in saved:
        if f['layer_id'].startswith('acting_'):
            with Image.open(f['path']) as img:
                assert img.getpixel((img.width-1, img.height-1)) == (0, 0, 0, 0)


def test_actual_recording_binds_each_actor_independently_and_hold_survives_camera_keys(tmp_path):
    plan, files, request, _, runner, generator, _ = fixture(tmp_path)
    prepared, _, _ = prepare(plan, files, request, runner, generator, tmp_path)
    rows = [{'text': '내일 약속인데?', 'start': 11, 'end': 12}, {'text': '그럼 오늘은?', 'start': 13, 'end': 14}]
    result, evidence = bind(prepared, rows, 10, 15)
    assert [e['frame'] for e in evidence] == [48, 72]
    assert prepared['dialogue_acting_plan']['timing_status'] == 'pending_final_recording'
    # A camera key between cues must not interpolate hidden hands into view.
    result['camera'].insert(1, {**result['camera'][0], 't': .2})
    visible = {l['id']: l for l in resolved_layers(result)}
    assert next(k for k in visible['acting_0_0']['motion'] if k['t'] == .2)['opacity'] == 0
    assert next(k for k in visible['jiwoo']['motion'] if k['t'] == .4)['opacity'] == 0
    assert next(k for k in visible['minjun']['motion'] if k['t'] == .5)['opacity'] == 100
    assert {47/24, 48/24, 49/24}.issubset(set(sample_times(result, 5)))
    write_scene_jsx(result, {l['id']: tmp_path/(l['id']+'.png') for l in result['layers']},
                    tmp_path/'scene.aep', tmp_path/'native.avi', tmp_path/'scene.jsx', 5)
    assert 'KeyframeInterpolationType.HOLD' in (tmp_path/'scene.jsx').read_text()


def test_missing_ambiguous_or_reordered_recorded_cues_never_partially_modify_plan(tmp_path):
    plan, files, request, _, runner, generator, _ = fixture(tmp_path)
    prepared, _, _ = prepare(plan, files, request, runner, generator, tmp_path)
    original = copy.deepcopy(prepared)
    row = {'text': '내일 약속인데?', 'start': 11, 'end': 12}
    for rows in ([], [row, row], [row, {'text': '그럼 오늘은?', 'start': 15, 'end': 16}]):
        with pytest.raises(ValueError): bind(prepared, rows, 10, 15)
        assert prepared == original


def test_unsupported_layer_or_cue_fails_before_any_generation(tmp_path):
    plan, files, request, proposal, runner, generator, calls = fixture(tmp_path)
    proposal['tracks'][1]['layer_id'] = 'jiwoo'
    with pytest.raises(ValueError): prepare(plan, files, request, runner, generator, tmp_path)
    assert not calls
    proposal['tracks'][1]['layer_id'] = 'minjun'
    proposal['tracks'][1]['states'][0]['quote'] = '없는 대사'
    with pytest.raises(ValueError): prepare(plan, files, request, runner, generator, tmp_path)
    assert not calls


def test_disabled_option_preserves_existing_plan_and_files(tmp_path):
    plan, files, _, _, runner, generator, calls = fixture(tmp_path)
    result, saved, images = prepare(plan, files, {}, runner, generator, tmp_path)
    assert result is plan and saved is files and not images and not calls


def test_preparation_rejects_cast_changes_during_generation():
    import ae_scene_preparation as preparation
    from test_ae_scene_preparation import fixture_job
    snapshot, _, projects, assets, scenes = fixture_job()
    scenes = copy.deepcopy(scenes)
    snapshot['dialogue_acting'] = {'contract': 'dialogue_acting/v1', 'enabled': True}
    snapshot['dialogue_context'] = {'spoken_blocks': [{'speaker': '지우', 'text': '정말?'}], 'scene_cast': []}
    scenes[0]['spoken_blocks'] = copy.deepcopy(snapshot['dialogue_context']['spoken_blocks'])
    fingerprint = preparation.canonical_hash(snapshot)
    assets[0]['metadata']['fingerprint'] = fingerprint
    assert preparation.input_is_current(snapshot, 'job', fingerprint, projects, assets, scenes)
    scenes[0]['spoken_blocks'][0]['speaker'] = '민준'
    assert not preparation.input_is_current(snapshot, 'job', fingerprint, projects, assets, scenes)


def test_expressive_beats_share_a_quote_preserve_support_and_reuse_exact_base(tmp_path):
    plan, files, request, proposal, runner, _, calls = fixture(tmp_path)
    request['dialogue_acting']['style'] = 'expressive_stationary'
    proposal['tracks'] = proposal['tracks'][:1]
    track = proposal['tracks'][0]
    track['fixed_bounds'] = [[0, 0, .1, .3]]
    state = track['states'][0]
    track['states'] = [{**state, 'beat': 'prepare', 'offset_frames': -4},
                       {**state, 'beat': 'accent', 'offset_frames': 0},
                       {**state, 'beat': 'settle', 'offset_frames': 8, 'return_to_base': True}]
    def generate(**kwargs):
        calls.append(kwargs)
        with Image.open(kwargs['reference']) as picture:
            image = picture.convert('RGBA')
        image.putpixel((20, 20), (0, 0, 0, 0))  # Deliberately damage the fixed support.
        image.putpixel((50, 20), (0, len(calls)*40, 100, 255))
        image.putpixel((200, 100), (0, 0, 0, 255))  # Drift outside editing region.
        out = kwargs['work_dir']/'candidate.png'; image.save(out)
        return out
    prepared, saved, _ = prepare(plan, files, request, runner, SimpleNamespace(generate=generate), tmp_path)
    assert len(calls) == 2  # Recovery is the original recording of the pose, no new generation.
    assert saved[-1]['path'] == files[0]['path']
    with Image.open(saved[-3]['path']) as edited, Image.open(files[0]['path']) as original:
        assert edited.getpixel((20,20)) == original.getpixel((20,20))
        assert edited.getpixel((200,100)) == original.getpixel((200,100))
        assert edited.getpixel((50,20)) != original.getpixel((50,20))
    subtitles = [{'text':'내일 약속인데?', 'start':11, 'end':12}]
    before = copy.deepcopy(subtitles)
    bound, evidence = bind(prepared, subtitles, 10, 15)
    assert [e['frame'] for e in evidence] == [44, 48, 56]
    assert [e['beat'] for e in evidence] == ['prepare', 'accent', 'settle']
    assert subtitles == before
    assert bound['dialogue_acting_plan']['timing_status'] == 'bound_to_recorded_subtitles'


@pytest.mark.parametrize('damage', ['missing_support', 'fractional_offset', 'travel_style', 'excess_offset'])
def test_expressive_input_errors_fail_before_generation(tmp_path, damage):
    plan, files, request, proposal, runner, generator, calls = fixture(tmp_path)
    request['dialogue_acting']['style'] = 'expressive_stationary'
    proposal['tracks'] = proposal['tracks'][:1]
    track = proposal['tracks'][0]
    track['fixed_bounds'] = [[0, 0, .1, .3]]
    track['states'][0].update(beat='accent', offset_frames=0)
    if damage == 'missing_support': track.pop('fixed_bounds')
    if damage == 'fractional_offset': track['states'][0]['offset_frames'] = 1.5
    if damage == 'excess_offset': track['states'][0]['offset_frames'] = 20
    if damage == 'travel_style': request['dialogue_acting']['style'] = 'walk'
    with pytest.raises(ValueError): prepare(plan, files, request, runner, generator, tmp_path)
    assert not calls

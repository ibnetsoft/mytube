import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
from ae_flat_scene import prepare, write_jsx
from editor_impact_shake import freeze_shake
from wuxia_scene_ae_job import editor_revision


def choice(**other):
    return dict({'kind':'direction', 'id':'impact_shake', 'label':'충격 흔들림',
                 'x':.48, 'y':.45, 'at':.52, 'note':'화면 전체 흔들림'}, **other)


def test_picker_shake_compiles_without_reinterpreting_free_text_and_reaches_ae(tmp_path):
    from PIL import Image
    source = tmp_path/'original.png'
    Image.new('RGB', (320, 180)).save(source)
    scene = {'start':0, 'end':2.6, 'source_kind':'image', 'editor_effect_directions':[choice()]}
    motion = {'fps':24, 'aspect':'16:9'}
    snapshot = {'editor_direction':'충격 흔들림 · 씬 시작 기준 52%', 'editor_freeform_direction':'', 'motion':motion}
    change = editor_revision(scene, snapshot, source, None, 'scene-1')
    assert change['remove'] == ['impact_shake']
    shake = scene['_editor_impact_shake']
    assert (shake['start_frame'], shake['end_frame']) == (32, 38)
    assert [k['frame'] for k in shake['keys']] == list(range(32, 39))
    before, after = shake['keys'][0], shake['keys'][-1]
    assert before['dx'] == after['dx'] == before['dy'] == after['dy'] == 0
    assert before['scale'] == after['scale'] == 1
    assert {k['dx'] > 0 for k in shake['keys'][1:-1]} == {True, False}
    assert all(max(abs(k['dx']),abs(k['dy'])) * 2 <= k['scale'] - 1 + 1e-9 for k in shake['keys'])
    keys = [dict(t=t, x=.5, y=.5, scale=1, rotation=0, opacity=100) for t in (0,1)]
    prepared = prepare(source, scene, motion, {'keys':keys, 'fit':'cover'})
    prepared['plan']['editor_impact_shake'] = shake
    jsx = tmp_path/'scene.jsx'
    write_jsx(prepared['plan'], prepared['layers'], tmp_path/'scene.aep', tmp_path/'native.avi', jsx, 2.6, 24)
    data, script = jsx.read_text(encoding='utf-8').split(';\n', 1)
    assert json.loads(data.removeprefix('var S = '))['plan']['editor_impact_shake'] == shake
    assert script.index('shaken.layers.add(comp)') < script.index('comp=shaken;') < script.index('renderQueue.items.add(comp)')
    assert 'pos.setValueAtTime(t,' in script and 'size.setValueAtTime(t,' in script


def test_custom_notes_and_existing_text_still_reach_compiler(monkeypatch):
    from unittest.mock import Mock
    compiler = Mock(return_value={})
    monkeypatch.setattr('wuxia_scene_ae_job.compile_editor', compiler)
    scene = {'start':0, 'end':2.6, 'editor_effect_directions':[choice(note='마지막에 아주 세게 두 번')]}
    snapshot = {'editor_direction':'old combined text', 'editor_freeform_direction':'원래 자유 지시', 'motion':{'fps':24}}
    editor_revision(scene, snapshot, None, None, 'a')
    assert '_editor_impact_shake' not in scene
    assert '원래 자유 지시' in compiler.call_args.args[0] and '마지막에 아주 세게 두 번' in compiler.call_args.args[0]
    del snapshot['editor_freeform_direction']
    editor_revision(scene, snapshot, None, None, 'b')
    assert compiler.call_args.args[0] == 'old combined text'


def test_final_frame_selection_stays_within_scene():
    shake = freeze_shake(choice(at=1), .2, 24)
    assert shake['end_frame'] == 4 and shake['start_frame'] == 0
    with pytest.raises(ValueError):
        freeze_shake(choice(), .08, 24)


@pytest.mark.parametrize('fps,total,at,seconds,frames', [
    (24, 2.6, .29, .5, (18, 30)),
    (24, 2.6, .29, .6, (18, 32)),
    (24, 2.6, .29, 1.81, (18, 61)),
    (24, 1.375, .5, .25, (17, 23)),  # exact half-frame start
    (30, 2, .25, .25, (15, 23)),     # exact half-frame duration
    (24, .125, 0, .1, (0, 2)),       # neutral, impulse, neutral
])
def test_explicit_shake_uses_requested_anchor_and_frame_span(fps, total, at, seconds, frames):
    scene = {'start':0, 'end':total, 'editor_effect_directions':[choice(at=at, duration_seconds=seconds)]}
    editor_revision(scene, {'editor_freeform_direction':'', 'motion':{'fps':fps}}, None, None, 'cut')
    shake = scene['_editor_impact_shake']
    first, last = frames
    assert shake['duration_seconds'] == seconds
    assert (shake['start_frame'], shake['end_frame']) == frames
    assert [k['frame'] for k in shake['keys']] == list(range(first, last + 1))
    assert all(k['scale'] == 1 and k['dx'] == k['dy'] == 0 for k in (shake['keys'][0], shake['keys'][-1]))
    assert all(k['scale'] > 1 and k['dx'] != 0 for k in shake['keys'][1:-1])


@pytest.mark.parametrize('at,seconds', [
    (1, .25), (.29, 1.82), (0, .09), (0, False), (0, None), (0, '0.60'),
    (0, float('nan')), (0, float('inf')), (0, 1e308),
])
def test_explicit_duration_cannot_shift_start_or_overrun_last_displayed_frame(at, seconds):
    with pytest.raises(ValueError, match='충격 흔들림'):
        freeze_shake(choice(at=at, duration_seconds=seconds), 2.6, 24)


def test_timed_shake_uses_compiled_note_strength_once_and_keeps_other_edits(monkeypatch):
    from unittest.mock import Mock
    choice_with_note = choice(at=.29, duration_seconds=.6, note='전체 화면을 아주 약하게 흔들어 줘')
    extra = {'type':'focus_glow'}
    compiler = Mock(return_value={'effects':[{'type':'impact_shake', 'intensity':.1}, extra]})
    monkeypatch.setattr('wuxia_scene_ae_job.compile_editor', compiler)
    scene = {'start':0, 'end':2.6, 'editor_effect_directions':[choice_with_note]}
    snapshot = {'editor_freeform_direction':'불빛도 강조', 'motion':{'fps':24}}
    revision = editor_revision(scene, snapshot, None, None, 'cut')
    text = compiler.call_args.args[0]
    assert '불빛도 강조' in text and choice_with_note['note'] in text
    assert json.loads(text.splitlines()[-1]) == [choice_with_note]
    shake = scene['_editor_impact_shake']
    assert (shake['start_frame'], shake['end_frame']) == (18, 32)
    assert 0 < shake['keys'][1]['dx'] < freeze_shake(choice_with_note, 2.6, 24)['keys'][1]['dx']
    assert revision['effects'] == [extra] and revision['remove'] == ['impact_shake']


@pytest.mark.parametrize('effects', [[], [{'type':'impact_shake'}],
                                      [{'type':'impact_shake', 'intensity':.3}] * 2])
def test_unresolved_custom_shake_does_not_fall_back_to_preset(monkeypatch, effects):
    monkeypatch.setattr('wuxia_scene_ae_job.compile_editor', lambda *args: {'effects':effects})
    scene = {'start':0, 'end':2.6, 'editor_effect_directions':[choice(duration_seconds=.6, note='약하게')]}
    with pytest.raises(ValueError, match='세부 지시'):
        editor_revision(scene, {'editor_freeform_direction':'', 'motion':{'fps':24}}, None, None, 'cut')


def test_visual_edit_reuses_only_a_matching_master_mix_and_scene_clock():
    from wuxia_scene_ae_job import delivery_audio_reference
    master = {'id':'registered-final', 'metadata':{'gcs_bucket':'media', 'gcs_path':'final.mp4', 'sha256':'a'*64}}
    scene = {'number':1, 'start':0, 'end':2.586122449}
    binding = {'master':master, 'scene_number':1, 'start_ms':0, 'end_ms':2604,
               'render_version':14, 'voice_sha256':'b'*64, 'source_sha256':'c'*64}
    snapshot = {'audio':{'metadata':{'sha256':'b'*64}}, 'motion':{'fps':24}, 'delivery_audio':binding}
    assert delivery_audio_reference(snapshot,scene,'c'*64) == (master,0)
    for invalid in ({'scene_number':2},{'source_sha256':'d'*64},{'voice_sha256':'d'*64},
                    {'start_ms':2,'end_ms':2584},{'end_ms':2680},{'render_version':None}):
        with pytest.raises(ValueError):
            delivery_audio_reference({**snapshot,'delivery_audio':{**binding,**invalid}},scene,'c'*64)
    assert delivery_audio_reference({**snapshot,'delivery_audio':None},scene,'c'*64) is None


def test_decoded_versioned_audio_verification_uses_master_in_and_current_voice_identity(monkeypatch):
    import numpy as np
    from wuxia_ae_playbook import check_output
    monkeypatch.setattr('ae_scene_production._video_info', lambda _: {'duration':2, 'frames':48, 'fps':24})
    signal = np.arange(16000, dtype=float) % 317
    def pcm(path, *args):
        if path == 'mix':
            assert args == (4.012, 2)
        return signal if path in ('mix','output') else -signal
    health = check_output('output','dry',dict(start=4,end=6),24,pcm,lambda path:'hash-'+path,'src',mix_reference=('mix',4.012))
    assert health['method'] == 'decoded_output_clock_and_delivered_mix'
    assert health['final_voice_sha256'] == 'hash-dry' and health['audio_relative_error'] == 0
    with pytest.raises(ValueError,match='최종 믹스'):
        check_output('wrong','dry',dict(start=4,end=6),24,pcm,lambda path:path,'src',mix_reference=('mix',4.012))

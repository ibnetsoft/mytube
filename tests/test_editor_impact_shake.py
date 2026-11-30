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

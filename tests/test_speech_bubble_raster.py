import copy
import json
import sys
import subprocess
from pathlib import Path
from PIL import Image
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
from speech_bubble_raster import rasterize, _outline


def graphic(style='dialogue'):
    return {'kind': 'speech_bubble', 'text': '말풍선 원문\n수정할 수 있어요!',
            'layout': {'center': [.25, .2], 'size': [.3, .18]}, 'style': {'font': 'NotoSansKR-Bold'},
            'bubble_style': style, 'font_size': 38, 'lines': ['말풍선 원문', '수정할 수 있어요!'],
            'points': _outline([480, 216], [576, 194.4], [810, 285], style)}


def test_eight_presets_have_transparent_pixels_ink_and_complete_tail(tmp_path):
    for style in ('dialogue', 'rounded', 'shout', 'whisper', 'thought', 'reaction', 'narration', 'electronic'):
        g = graphic(style); original = copy.deepcopy(g)
        result = rasterize(g, tmp_path)
        assert g == original
        with Image.open(result['file']) as image:
            assert image.format == 'PNG' and image.mode == 'RGBA'
            alpha = image.getchannel('A')
            assert alpha.getextrema() == (0, 255)
            # Actual Korean glyph ink is present inside the bubble, beyond its border.
            ink = image.crop((130, 55, 440, 145)).convert('RGB')
            assert sum(1 for r, green, b in ink.getdata() if r < 60 and green < 60 and b < 60) > 200
            assert result['origin'][0] + image.width >= max(p[0] for p in g['points'])


def test_source_edit_invalidates_image_but_timing_does_not(tmp_path):
    g = graphic(); a = rasterize(g, tmp_path)
    g['start_seconds'] = 4; g['end_seconds'] = 8
    assert rasterize(g, tmp_path)['sha256'] == a['sha256']
    g['text'] = '바꾼 원문'; g['lines'] = ['바꾼 원문']
    assert rasterize(g, tmp_path)['sha256'] != a['sha256']


def test_ae_writer_uses_one_png_and_keeps_editable_source(tmp_path):
    from ae_flat_scene import write_jsx
    cue = {'text': '원문을 수정해요.', 'style': 'dialogue', 'box': [.08, .08, .4, .28],
           'speaker_anchor': [.45, .18], 'start_seconds': .2, 'end_seconds': .8,
           'tracking': [{'at_seconds': .2, 'offset': [0, 0]}, {'at_seconds': .7, 'offset': [.01, 0]}]}
    plan = {'output': {'width': 1920, 'height': 1080}, 'camera': [{'t': t, 'opacity': 100} for t in (0, 1)],
            'effects': [], 'fit': 'contain', 'layers': [], 'speech_bubbles': {'bubbles': [cue]}}
    original = copy.deepcopy(plan); path = tmp_path / 'scene.jsx'
    write_jsx(plan, {}, tmp_path / 'scene.aep', tmp_path / 'scene.avi', path, 1)
    assert plan == original
    data = json.loads(path.read_text().split('var S = ', 1)[1].split(';\n', 1)[0])
    saved = data['plan']['speech_bubbles']['bubbles'][0]
    assert saved['text'] == cue['text'] and saved['tracking'] == cue['tracking']
    assert Path(saved['bubble_image']['file']).is_file()
    assert 'addText' not in path.read_text()


def test_editor_geometry_preserves_nine_presets_and_radial_envelope(tmp_path):
    root = Path(__file__).resolve().parents[1]
    script = "const load=require('./tests/load-ts-module.cjs');const b=load('lib/stdEditorBubbles.ts');console.log(JSON.stringify(b.WUXIA_BUBBLE_PRESETS.map(p=>({text:'수정 가능한 원문',style:p.id,geometry:b.bubbleGeometry(p.id,'수정 가능한 원문',[.5,.4],[.8,.7])}))));"
    values = json.loads(subprocess.check_output(['node', '-e', script], cwd=root/'auth-web', text=True, encoding='utf-8'))
    assert len(values) == 9
    for cue in values:
        result = rasterize(cue, tmp_path, preset=True)
        with Image.open(result['file']) as image:
            assert image.mode == 'RGBA'
            for ray in cue['geometry']['rays']:
                assert all(result['origin'][0] <= p[0] < result['origin'][0] + image.width and result['origin'][1] <= p[1] < result['origin'][1] + image.height for p in ray)
        assert cue['text'] == '수정 가능한 원문'

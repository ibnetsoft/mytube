from pathlib import Path
import sys

import cv2
import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
from ae_media_utils import ffmpeg, run
from editor_timed_specials import object_wipe_matte, stage_prepared, stage_special
from speech_bubbles import replace_editor_bubbles
from wuxia_ae_playbook import outgoing_boundary


def test_prepared_heat_window_preserves_the_camera_and_protected_bands():
    state = {'asset_id':'art', 'heat_face_reviewed':True, 'heat_protection_boxes':[[.2,.25,.8,.70]]}
    timeline = {'contract':'wuxia_native_timeline/v5', 'states':[state], 'samples':[]}
    for index in range(24):
        motion = {'contract':'wuxia_motion_samples/v1', 'dx':.01, 'dy':0, 'scale':1.03,
                  'heat':[index % 2 + 1] + [0]*47, 'issues':[]}
        timeline['samples'].append({'at':index/24, 'state':'art', 'motion':motion})
    window = {'start_frame':4,'end_frame':16,'fps':24,'duration_seconds':.5}
    assert stage_prepared({'wuxia_timeline':timeline},{},{'id':'heat_refraction'},window)
    for i, sample in enumerate(timeline['samples']):
        motion = sample['motion']
        assert motion['dx'] == .01 and motion['scale'] == 1.03
        assert motion['heat'] == ([i % 2 + 1] + [0]*47 if 4 <= i < 16 else [])


def test_parallax_moves_only_between_requested_frames_using_the_verified_planes(tmp_path):
    from PIL import Image
    from ambient_loop import digest
    from script_ae_parallax import prepare
    original = tmp_path/'source.png'
    Image.new('RGB',(100,80),'gray').save(original)
    layers = []
    for role in ('background','character','foreground'):
        img = Image.new('RGBA',(100,80),'gray' if role == 'background' else (0,0,0,0))
        if role != 'background':
            img.paste((200,200,200,255),(40,25,60,55))
        path = tmp_path/(role+'.png')
        img.save(path)
        layers.append({'role':role,'sha256':digest(path),'path':str(path)})
    sha = digest(original)
    scene = {'start':3, 'end':5, 'script_worker_directions':{'parallax_instruction':{
        'source_sha256':sha, 'layer_package':{'source_sha256':sha,'layers':layers},
        'layers':[{'planned_delta_x_at_1920x1080_px':v} for v in (10,5,0)]}}}
    window = {'start_frame':0,'end_frame':12,'fps':24,'duration_seconds':.5}
    assert stage_prepared(scene,{}, {'id':'parallax'},window)
    result = prepare(scene,original)
    for plane in result['layers']:
        assert [key['t'] for key in plane['motion']] == [0, 11/48, 1]
        assert plane['motion'][1]['x'] == plane['motion'][2]['x']


def test_bubble_window_selects_one_recorded_line_and_replaces_only_its_previous_geometry():
    scene = {'number': 2, 'start': 3, 'end': 6}
    snapshot = {'subtitles': [
        {'text': '그래.', 'dialogue_kind': 'dialogue', 'dialogue_speaker': '서진', 'start': 3.1, 'end': 4},
        {'text': '응.', 'dialogue_kind': 'dialogue', 'dialogue_speaker': '장호', 'start': 4.8, 'end': 5.1}]}
    window = {'start_frame': 6, 'end_frame': 18, 'fps': 24, 'duration_seconds': .50}
    assert stage_special(scene, snapshot, {'id': 'shout_bubble'}, window, {'bubble': 'shout'})
    cue, = scene['_editor_timed_bubbles']
    assert (cue['text'], cue['start_seconds'], cue['end_seconds']) == ('그래.', .25, .75)
    other = {'text':'응.', 'speaker':'장호', 'start_seconds':1.8, 'end_seconds':2.1}
    snapshot['editor_bubbles'] = {'version': 1, 'bubbles': [
        {'text':'그래.', 'speaker':'서진', 'start_seconds': .1, 'end_seconds':1}, other]}
    assert replace_editor_bubbles(scene, snapshot) == [other]
    with pytest.raises(ValueError, match='대사 한 줄'):
        stage_special(scene, snapshot, {'id': 'shout_bubble'}, {**window, 'end_frame': 50}, {'bubble': 'shout'})


@pytest.mark.parametrize(('preset', 'effect'), [
    ('flashback','dissolve'), ('defocus_cut','blur'), ('color_dissolve','dissolve'),
    ('snow_transition','snow'), ('slide_blur','slide_left'), ('object_wipe','object_wipe')])
def test_outgoing_reaches_next_image_over_the_specified_last_frames(tmp_path, preset, effect):
    # A 1.25s window on a 2s shot exceeds both historical automatic caps.
    video, still = tmp_path / 'base.mp4', tmp_path / 'next.png'
    run([ffmpeg(),'-v','error','-f','lavfi','-i','color=black:s=160x90:r=24:d=2',
         '-c:v','libx264','-pix_fmt','yuv420p',str(video)])
    assert cv2.imwrite(str(still), np.full((90,160,3), 205, np.uint8))
    window = {'start_frame':18,'end_frame':48,'fps':24,'duration_seconds':1.25}
    scene = {'number':1, 'start':0, 'end':2}
    assert stage_special(scene, {'boundary':{'asset':{'id':'next'}}},
                         {'id':preset, 'x':.5,'y':.5}, window, {'transition':{'effect':effect, 'color':[1,0,0]}})
    spec = scene['_editor_timed_transition']
    if preset == 'object_wipe':
        points = [[.4,.35],[.5,.25],[.6,.35],[.6,.65],[.5,.75],[.4,.65]]
        matte = object_wipe_matte({'object':'hexagon','points':points}, [.5,.5], 160, 90)
        assert matte[45,80] < matte[45,0]
        spec['matte_path'] = tmp_path/'object.png'
        assert cv2.imwrite(str(spec['matte_path']), matte)
    path, label = outgoing_boundary(scene,video,still,{'scene':2},spec,tmp_path,24)
    cap = cv2.VideoCapture(str(path))
    try:
        frames = []
        while True:
            ok, frame = cap.read()
            if not ok: break
            frames.append(frame)
    finally:
        cap.release()
    assert len(frames) == 48 and '1→2' in label
    assert all(f.mean() < 3 for f in frames[:19])
    assert frames[32].mean() > 8
    assert abs(frames[-1].mean() - 205) < 4
    if preset == 'object_wipe':
        assert frames[26][45,80].mean() > frames[26][2,2].mean() + 100
    if preset == 'color_dissolve':
        assert frames[32][:,:,2].mean() > frames[32][:,:,0].mean() + 100

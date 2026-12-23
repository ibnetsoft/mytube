"""Offline rig, BVH and registration contract checks."""
import numpy as np
import pytest
from worker import blender_capture as cap
from worker.blender_actor import library
from worker.blender_scene_render import validate


def test_ordered_rotations_and_translation(tmp_path):
    bvh=tmp_path/'motion.bvh'
    bvh.write_text("""HIERARCHY
ROOT Hips
{
 OFFSET 0 0 0
 CHANNELS 6 Xposition Yposition Zposition Zrotation Yrotation Xrotation
 JOINT LeftArm
 {
 OFFSET 1 0 0
 CHANNELS 3 Zrotation Yrotation Xrotation
 JOINT LeftHand
 {
 OFFSET 0 0 1
 CHANNELS 3 Zrotation Yrotation Xrotation
 }
 }
}
MOTION
Frames: 2
Frame Time: .0083333
2 0 0 90 0 0 0 90 0 0 0 0
0 2 0 0 0 0 0 0 0 0 0 0
""")
    pts=cap.read_bvh(bvh)
    assert np.allclose(pts['LeftHand'],[[2,2,0],[1,2,1]])
    with pytest.raises(ValueError):cap.verified(tmp_path,'Head.fbx')
    (tmp_path/'Head.fbx').write_bytes(b'wrong version')
    with pytest.raises(ValueError):cap.verified(tmp_path,'Head.fbx')


def test_capture_needs_cast_and_physics():
    with pytest.raises(ValueError,match='정밀'):
        validate(dict(contract='blender_scene/v1',settings=dict(template='script_3d',capture=True),clock={},size={}))


@pytest.mark.skipif(not (library()/'capture-v1').is_dir(),reason='Requires local actor data')
@pytest.mark.parametrize('length',[20,24,51,160])
def test_live_capture_retiming(length):
    folder=library()/'capture-v1'
    for key in cap.ASSETS:cap.verified(folder,key)
    events=[dict(start=1+i*length,move=m) for i,m in enumerate(cap.CLIPS)]
    data=cap.tracks(folder,events,3*length)
    assert len(data)==length*3
    for event in events:
        begin=event['start']
        contact=begin+min(16,(length-1)//2)
        hit=data[str(contact)]
        file,peak,_=cap.CLIPS[event['move']]
        assert (hit['clip'],hit['source'])==(file,peak)
        assert hit['weight']==1 and hit['drive']==pytest.approx(1)
        assert np.allclose(hit['arc'],0)
        assert data[str(begin)]['weight']==data[str(begin+length-1)]['weight']==0
        assert np.linalg.norm(data[str(contact-2)]['arc'])>.001
        assert np.linalg.norm(data[str(contact-2)]['pole'])>0
        assert all(np.isfinite(hit[k]).all() for k in ('root','lean','guard','twist'))

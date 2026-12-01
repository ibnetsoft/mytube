from pathlib import Path
import sys
import pytest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'worker'))
from whip_pan import bind_pan

@pytest.mark.parametrize('direction,horizontal,reverse',[
    ('left_right',True,False),('right_left',True,True),('up_down',False,False),('down_up',False,True),
])
@pytest.mark.parametrize('width,height',[(890,420),(1920,1080),(900,1950)])
@pytest.mark.parametrize('version,fps,move_frames',[(1,24,4),(2,24,24),(2,30,30)])
def test_pan_holds_edges_and_fills_every_frame(direction,horizontal,reverse,width,height,version,fps,move_frames):
    plan={'width':width,'height':height,'output':{'width':1920,'height':1080}}
    spec={'version':version,'direction':direction,'fps':fps,'start_frame':8,'move_frames':move_frames}
    bind_pan(plan,spec,2,fps)
    keys=plan['camera']
    axis='x' if horizontal else 'y'
    x_half=1920/(2*width*max(1920/width,1080/height)*keys[0]['scale'])
    y_half=1080/(2*height*max(1920/width,1080/height)*keys[0]['scale'])
    for k in keys:
        assert x_half-1e-9 <= k['x'] <= 1-x_half+1e-9
        assert y_half-1e-9 <= k['y'] <= 1-y_half+1e-9
        assert k['scale']==keys[0]['scale']
    assert keys[1]['t']==8/(2*fps) and keys[-2]['t']==(8+move_frames)/(2*fps)
    assert len(keys)==move_frames+3
    assert keys[0][axis]==keys[1][axis] and keys[-1][axis]==keys[-2][axis]
    assert (keys[0][axis]>keys[-1][axis])==reverse
    assert plan['fit']=='cover' and plan['continuous_editor_camera']

def test_motion_requires_a_destination_hold():
    plan={'width':890,'height':420,'output':{'width':1920,'height':1080}}
    with pytest.raises(ValueError,match='프레임'):
        bind_pan(plan,{'version':1,'direction':'up_down','fps':24,'start_frame':18,'move_frames':5},1,24)


@pytest.mark.parametrize('direction,axis,reverse',[
    ('left_right','x',False),('right_left','x',True),('up_down','y',False),('down_up','y',True),
])
def test_pan_and_zoom_share_one_clock_and_fill_each_frame(direction,axis,reverse):
    width,height=1672,941
    out_w,out_h=1920,1080
    base=max(out_w/width,out_h/height)
    plan={'width':width,'height':height,'output':{'width':out_w,'height':out_h}}
    spec={'version':3,'direction':direction,'fps':24,'start_frame':8,'move_frames':24,'zoom_end':1.06}
    bind_pan(plan,spec,2,24)
    keys=plan['camera']
    assert all(p[axis] > q[axis] if reverse else p[axis] < q[axis] for p,q in zip(keys[1:-2],keys[2:-1]))
    for key in keys:
        x_half=out_w/(2*width*base*key['scale'])
        y_half=out_h/(2*height*base*key['scale'])
        assert x_half-1e-9 <= key['x'] <= 1-x_half+1e-9
        assert y_half-1e-9 <= key['y'] <= 1-y_half+1e-9
    assert keys[0]['scale'] == keys[1]['scale']
    assert keys[13]['scale'] == pytest.approx(keys[0]['scale'] * 1.03)
    assert keys[-1]['scale'] == keys[-2]['scale'] == pytest.approx(keys[0]['scale'] * 1.06)


@pytest.mark.parametrize('zoom_end',[None,1,1.13,float('nan'),True])
def test_new_pan_rejects_invalid_zoom(zoom_end):
    plan={'width':1920,'height':1080,'output':{'width':1920,'height':1080}}
    with pytest.raises(ValueError,match='프레임'):
        bind_pan(plan,{'version':3,'direction':'left_right','fps':24,'start_frame':8,'move_frames':24,'zoom_end':zoom_end},2,24)

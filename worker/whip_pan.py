"""A single in-shot viewport move, frozen on the final picture clock."""
import math

DIRECTIONS = {'left_right':'좌 → 우','right_left':'우 → 좌','up_down':'위 → 아래','down_up':'아래 → 위'}

def bind_pan(plan, spec, duration, fps):
    version = spec.get('version')
    zoom_end = spec.get('zoom_end') if version == 3 else 1
    max_move_frames = 11 if version == 1 else fps
    if (version not in (1, 2, 3) or spec.get('fps') != fps or spec.get('direction') not in DIRECTIONS
            or type(zoom_end) not in (int, float) or not (1.02 if version == 3 else 1) <= zoom_end <= 1.12
            or type(spec.get('start_frame')) is not int or type(spec.get('move_frames')) is not int
            or spec['start_frame'] < 1 or not 2 <= spec['move_frames'] <= max_move_frames
            or spec['start_frame'] + spec['move_frames'] + 1 >= math.ceil(duration*fps)):
        raise ValueError('빠른 화면 이동의 방향 또는 씬 프레임 구간이 올바르지 않습니다.')
    width,height=plan['width'],plan['height']
    out_w,out_h=plan['output']['width'],plan['output']['height']
    direction=spec['direction']
    horizontal=direction in ('left_right','right_left')
    reverse=direction in ('right_left','down_up')
    base=max(out_w/width,out_h/height)
    # Match browser: travel no less than 20% of the viewport, and use the
    # full available edge-to-edge framing when the source is longer.
    start_scale = max(base, out_w*1.20/width if horizontal else out_h*1.20/height)
    def pose(t, amount):
        eased=amount*amount*(3-2*amount)
        zoom = start_scale * (1 + (zoom_end - 1) * eased)
        half = out_w/(2*width*zoom) if horizontal else out_h/(2*height*zoom)
        position=1-eased if reverse else eased
        center=half+(1-2*half)*position
        return {'t':t,'x':center if horizontal else .5,'y':.5 if horizontal else center,
                'scale':zoom/base,'rotation':0,'opacity':100}
    start,move=spec['start_frame'],spec['move_frames']
    plan['camera']=[pose(0,0),*[pose((start+frame)/(fps*duration),frame/move) for frame in range(move+1)],pose(1,1)]
    plan['fit']='cover'
    plan['continuous_editor_camera']=True
    plan['editor_whip_pan']=spec

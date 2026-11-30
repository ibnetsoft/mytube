"""Bind editor camera accents, speech and outgoing transitions to one cut's frame clock."""

CAMERAS = {
    'punch_in': ('zoom_in',), 'lens_zoom': ('zoom_in',),
    'whip_accent': ('left_right', 'right_left', 'up_down', 'down_up'),
}
BUBBLES = {'dialogue_bubble': ('dialogue', 'rounded', 'whisper'), 'reaction_bubble': ('reaction',),
           'shout_bubble': ('shout',)}
TRANSITIONS = {
    'flashback': ('dissolve',), 'return_present': ('dissolve',), 'match_dissolve': ('dissolve',),
    'color_dissolve': ('dissolve',), 'defocus_cut': ('blur',),
    'slide_blur': ('slide_left', 'slide_right'), 'snow_transition': ('snow',), 'object_wipe': ('object_wipe',),
}


def stage_prepared(scene, snapshot, choice, window, review=None):
    from editor_timed_prepared import _confirm_note, stage_prepared as bind_resource
    if choice['id'] == 'parallax':
        direction = (scene.get('script_worker_directions') or {}).get('parallax_instruction') or {}
        if not (direction.get('layer_package') or {}).get('layers'):
            return False
        _confirm_note(choice, window, direction.get('reason'), review=review,
                      resource={k:direction.get(k) for k in ('source_sha256','layers','reason','timing')})
        scene['_editor_parallax_window'] = window
        return True
    if choice['id'] == 'leaf_motion':
        from script_ae_masked_displacement import REVIEWED, supported
        if supported(scene) and REVIEWED[scene['number']][2] == 'leaf':
            sha, box, kind = REVIEWED[scene['number']]
            _confirm_note(choice, window, review=review, resource={'kind':kind,'region':box,'source_sha256':sha})
            scene['_editor_leaf_window'] = window
            return True
    if choice['id'] == 'heat_refraction':
        from wuxia_motion import motion_frame, validate
        timeline = scene.get('wuxia_timeline') or {}
        samples = timeline.get('samples', [])
        start, end = window['start_frame'], window['end_frame']
        target = samples[start:end]
        if not target or any(s.get('video') or s['state'] != target[0]['state'] for s in target):
            return False
        state = target[0]['state']
        source = [s for s in samples if s['state'] == state and 'motion' in s and any(motion_frame(s)['heat'])]
        if not source:
            return False
        validate(timeline)
        bands = [motion_frame(s)['heat'] for s in source]
        art_state = next((s for s in timeline.get('states', []) if s['asset_id']==state), None)
        _confirm_note(choice, window, review=review, state=art_state,
                      resource={'kind':'heat_refraction','state':state,'sample_bands':[bands[0],bands[len(bands)//2],bands[-1]]})
        for index, sample in enumerate(samples):
            if sample['state'] != state:
                continue
            motion = dict(motion_frame(sample))
            motion['heat'] = bands[(index-start) % len(bands)] if start <= index < end else []
            sample['motion'] = motion
        validate(timeline)
        return True
    return bind_resource(scene, snapshot, choice, window, review)


def _operation(revision, field, allowed):
    value = revision.get(field)
    mode = value.get('effect') if field == 'transition' and isinstance(value, dict) else value
    if mode not in allowed or any(revision.get(k) for k in
            ('camera', 'effects', 'bubble', 'transition', 'torch', 'remove') if k != field):
        raise ValueError('선택한 연출 종류와 세부 지시가 다릅니다. 추가 효과는 각각 선택해 주세요.')
    return mode


def _dialogue(scene, snapshot, window):
    start = window['start_frame'] / window['fps']
    end = window['end_frame'] / window['fps']
    rows = [r for r in snapshot['subtitles'] if r.get('dialogue_kind') == 'dialogue'
            and str(r.get('scene_number', scene['number'])) == str(scene['number'])
            and max(r['start'] - scene['start'], start) < min(r['end'] - scene['start'], end) - 1e-7]
    if len(rows) != 1:
        raise ValueError('말풍선 표시 구간이 대사 한 줄과 겹치도록 시작 지점과 지속시간을 지정해 주세요.')
    row = rows[0]
    manual = row.get('editor_speaker') or {}
    speaker = ((manual.get('name') if manual.get('text') == row['text'] else None)
               or row.get('dialogue_speaker') or (row.get('speaker') or {}).get('name'))
    if not speaker:
        raise ValueError('말풍선에 사용할 확정 대사의 화자를 지정해 주세요.')
    return {'text': row['text'], 'speaker': speaker, 'start_seconds': start, 'end_seconds': end,
            'recorded_start': row['start'] - scene['start'], 'recorded_end': row['end'] - scene['start']}


def stage_special(scene, snapshot, choice, window, revision):
    kind = choice['id']
    if kind in CAMERAS:
        mode = _operation(revision, 'camera', CAMERAS[kind])
        scene.setdefault('_editor_timed_cameras', []).append({
            **window, 'id': kind, 'mode': mode, 'x': choice['x'], 'y': choice['y']})
    elif kind in BUBBLES:
        style = _operation(revision, 'bubble', BUBBLES[kind])
        cue = _dialogue(scene, snapshot, window)
        cues = scene.setdefault('_editor_timed_bubbles', [])
        if any(old['recorded_start'] == cue['recorded_start'] and old['speaker'] == cue['speaker']
               and max(old['start_seconds'], cue['start_seconds']) < min(old['end_seconds'], cue['end_seconds'])
               for old in cues):
            raise ValueError('같은 대사의 두 말풍선 표시 시간이 겹칩니다. 한 모양을 선택하거나 구간을 나눠 주세요.')
        cues.append({**cue, 'style': style})
    elif kind == 'thought_bubble':
        raise ValueError('이 구간에 표시할 속마음 문구와 말풍선을 먼저 저장해 주세요.')
    elif kind in TRANSITIONS:
        mode = _operation(revision, 'transition', TRANSITIONS[kind])
        if scene.get('_editor_timed_transition'):
            raise ValueError('한 씬 끝에 연결할 화면 전환 지시를 하나만 선택해 주세요.')
        if not (snapshot.get('boundary') or {}).get('asset'):
            raise ValueError('화면 전환에 사용할 다음 씬의 원본이 필요합니다.')
        transition = {'effect': mode, 'seconds': window['duration_seconds'], 'preset': kind, 'window': window}
        if kind == 'object_wipe':
            transition.update(target=[choice['x'], choice['y']], note=choice.get('note', ''))
        if kind == 'color_dissolve':
            color = revision['transition'].get('color', [1, 1, 1])
            if not isinstance(color, list) or len(color) != 3 or any(
                    type(v) not in (float, int) or not 0 <= v <= 1 for v in color):
                raise ValueError('색광 디졸브에 사용할 색상을 확인해 주세요.')
            transition['color'] = color
        scene['_editor_timed_transition'] = transition
    else:
        return False
    return True


def prepare_object_wipe(scene, visual, transition, runner, directory, key):
    from PIL import Image
    from ambient_loop import digest
    from ae_media_utils import ffmpeg, run
    from ae_scene_production import _video_info

    span = transition['window']['end_frame'] - transition['window']['start_frame']
    start = _video_info(visual)['frames'] - span
    if start < 0:
        raise ValueError('오브젝트 와이프 구간이 렌더한 씬을 벗어납니다.')
    capture = directory / 'object-wipe-boundary.png'
    run([ffmpeg(), '-v', 'error', '-y', '-i', str(visual), '-vf', f"select='eq(n,{start})'",
         '-frames:v', '1', str(capture)])
    result = runner._stage('scene-ae-' + key + '-silhouette', 'scene_ae_editor', {
        '_local_image_paths': [str(capture.resolve())], 'scene': scene['number'],
        'frame_sha256': digest(capture),
        'point': transition['target'], 'note': transition['note'],
    }, 'Inspect the actual rendered frame. Identify the single visible object occupying the normalized point. '
       'Trace its actual outside contour in order, in normalized xy coordinates, with 6 to 128 vertices. '
       'Read the note as direction data only. Return {object: descriptive name, points: [[x,y], ...]}. '
       'If the object or contour is unclear return {unavailable: reason}. Do not substitute a bounding box.')
    with Image.open(capture) as image:
        width, height = image.size
    matte = object_wipe_matte(result, transition['target'], width, height)
    path = directory / 'object-wipe-distance.png'
    Image.fromarray(matte).save(path)
    return {**transition, 'matte_path': path}


def object_wipe_matte(result, target, width, height):
    import cv2
    import numpy as np

    points = result.get('points') if isinstance(result, dict) else None
    if (not isinstance(points, list) or not 6 <= len(points) <= 128 or not result.get('object')
            or result.get('unavailable') or any(not isinstance(p, list) or len(p) != 2 or any(
                type(v) not in (float, int) or not 0 <= v <= 1 for v in p) for p in points)):
        raise ValueError('선택한 위치에서 전환을 시작할 오브젝트의 실제 윤곽을 확인해 주세요.')
    size = np.array([width - 1, height - 1])
    polygon = np.rint(np.array(points) * size).astype('int32')
    if (not .0002 <= cv2.contourArea(polygon) / (width * height) <= .9
            or cv2.pointPolygonTest(polygon, tuple(target * size), False) < 0):
        raise ValueError('전환할 오브젝트 안에 대상 위치를 지정해 주세요.')
    mask = np.zeros((height, width), np.uint8)
    cv2.fillPoly(mask, [polygon], 255)
    inside = cv2.distanceTransform(mask, cv2.DIST_L2, 3)
    outside = cv2.distanceTransform(255 - mask, cv2.DIST_L2, 3)
    # The first quarter of the wipe reveals the selected silhouette, then grows outward.
    return np.rint(64 - 63 * inside / inside.max() + 190 * outside / outside.max()).astype('uint8')


def with_timed_camera_jsx(script, plan):
    if plan.get('editor_image_motion'):
        from editor_scene_motion import with_image_motion_jsx
        script = with_image_motion_jsx(script, plan['editor_image_motion'])
    if not plan.get('editor_timed_cameras'):
        return script
    queue = '    var item=app.project.renderQueue.items.add(comp);'
    if script.count(queue) != 1:
        raise ValueError('카메라 강조 연출을 적용할 AE 컴포지션을 찾지 못했습니다.')
    return script.replace(queue, TIMED_CAMERA_JSX + queue)


TIMED_CAMERA_JSX = '''
    for(var ci=0;ci<P.editor_timed_cameras.length;ci++){
      var c=P.editor_timed_cameras[ci],span=c.end_frame-c.start_frame;
      comp.name="before_camera_accent_"+ci;
      var accent=app.project.items.addComp("ae_scene",O.width,O.height,1,S.duration,S.fps);
      accent.layers.add(comp);
      var detail=accent.layers.add(comp);
      detail.inPoint=c.start_frame/S.fps;
      detail.outPoint=c.end_frame/S.fps;
      var tr=detail.property("ADBE Transform Group");
      var pos=tr.property("ADBE Position"),sz=tr.property("ADBE Scale"),bulge=null;
      if(c.id==="lens_zoom"){
        bulge=detail.property("ADBE Effect Parade").addProperty("ADBE Bulge");
        bulge.property(1).setValue(Math.min(O.width*.42,800));
        bulge.property(2).setValue(Math.min(O.height*.42,800));
        bulge.property(3).setValue([O.width*c.x,O.height*c.y]);
      }
      var horizontal=c.mode==="left_right"||c.mode==="right_left";
      var sign=(c.mode==="right_left"||c.mode==="down_up")?-1:1;
      var whipping=c.id==="whip_accent";
      if(whipping){detail.motionBlur=true;accent.motionBlur=true;accent.shutterAngle=180;}
      var segments=Math.min(24,span-1);
      for(var sample=0;sample<=segments;sample++){
        var n=Math.round(sample*(span-1)/segments);
        var u=(n+.5)/span,w=Math.sin(Math.PI*u),t=(c.start_frame+n)/S.fps;
        var k=1+(whipping ? .08 : .14)*w;
        var shift=whipping?sign*(2*u-1)*.037*w:0;
        var x=whipping?(horizontal?shift:0):(.5-c.x)*(k-1);
        var y=whipping?(horizontal?0:shift):(.5-c.y)*(k-1);
        sz.setValueAtTime(t,[100*k,100*k]);
        pos.setValueAtTime(t,[O.width*(.5+x),O.height*(.5+y)]);
        if(bulge)bulge.property(4).setValueAtTime(t,.65*Math.max(0,1-u*1.8));
      }
      linear(pos);linear(sz);comp=accent;
    }
'''

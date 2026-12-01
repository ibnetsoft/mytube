"""AE layers for an editor-selected mouth/dialogue or precisely timed blink."""
import hashlib
import json
import math
from pathlib import Path

from PIL import Image, ImageChops, ImageStat

from ae_mouth import amplitude_cues, decode_scene_audio, digest, normalize_patch

LABELS = {'editor_mouth_motion': '입모양 움직임', 'editor_eye_blink': '눈 깜빡임'}


def full_patch(source, base, box, directory, value, generator, fresh):
    directory.mkdir(parents=True, exist_ok=True)
    reference = directory / 'reference.png'
    rect = tuple(round(value * base.size[i % 2]) for i, value in enumerate(box))
    if min(rect[2] - rect[0], rect[3] - rect[1]) < 12:
        raise ValueError('입이나 눈 영역이 너무 작습니다. 원화를 확대해 주변 피부까지 다시 지정해 주세요.')
    cropped = base.crop(rect)
    scale = 512 / min(cropped.size)
    cropped.resize(tuple(round(edge * scale) for edge in cropped.size), Image.Resampling.LANCZOS).save(reference)
    fresh()
    raw = generator.generate(role='background', reference=reference, work_dir=directory / 'generate', prompt=(
        f'Edit only the photographed/illustrated cropped feature in the attached image to show {value}. '
        'Return the same aligned crop, preserving its framing, exact feature position, angle, identity, '
        'skin color, lighting and drawing style. Paint matching opaque skin over all old feature lines. '
        'Draw exactly one feature in the requested pose. No other facial parts or lettering. '
        'Full opacity, original proportions, and no additional margins.'))
    crop = directory / 'patch.png'
    normalize_patch(raw, crop, source, box)
    layer = Image.new('RGBA', base.size)
    with Image.open(crop) as pixels:
        layer.alpha_composite(pixels, dest=rect[:2])
    file = directory / 'layer.png'
    layer.save(file)
    return {'file': str(file.resolve()), 'patch_sha256': digest(file)}


def opacity_keys(cues, ranges, fps):
    """Make each state visible only on its confirmed dialogue frames."""
    indices = {round(cue['at_seconds'] * fps): cue['pose'] for cue in cues}
    first = min(r['start_frame'] for r in ranges)
    end = max(r['end_frame'] for r in ranges)
    keys = {pose: [] for pose in ('closed', 'half', 'open')}
    inside = {frame for r in ranges for frame in range(r['start_frame'], r['end_frame'])}
    pose, old = 'closed', None
    for frame in range(end + 1):
        pose = indices.get(frame, pose)
        current = pose if frame in inside else None
        if frame >= first and current != old:
            if old is not None:
                keys[old].append([frame / fps, 0])
            if current is not None:
                keys[current].append([frame / fps, 100])
            old = current
    if not (keys['half'] and keys['open']):
        raise ValueError('확정 대사 음성에서 입모양을 움직일 발화 프레임을 확인하지 못했습니다.')
    return keys


def prepare(value, source, voice, scene, directory, runner, fresh, fps, runtime=None, generator=None):
    from ae_media_utils import ffmpeg
    if value.get('version') != 1 or value.get('fps') != fps or not value.get('cues'):
        raise ValueError('저장된 입모양과 눈 깜빡임의 프레임 설정을 확인해 주세요.')
    state = None
    if runtime:
        state = next((item for item in runtime['states'] if item['asset_id'] == value['state_id']), None)
        if not state:
            raise ValueError('입과 눈을 지정할 때 사용한 자세 원화를 찾을 수 없습니다.')
        source = Path(state['file'])
    source_sha = digest(source)
    if (state or value.get('source_sha256')) and value['source_sha256'] != source_sha:
        raise ValueError('입과 눈을 지정할 때 사용한 원화가 변경되었습니다.')
    if generator is None:
        from manga_layer_generation import NativeCodexLayerGenerator
        generator = NativeCodexLayerGenerator(executable=runner.config.executable, model=runner.config.model, read_builtin_result=True)
    with Image.open(source) as image:
        if image.getexif().get(274, 1) != 1:
            raise ValueError('원본의 회전 방향을 적용해 저장한 스틸 원화를 사용해 주세요.')
        base = image.convert('RGBA')
    duration = scene['end'] - scene['start']
    frame_count = len(runtime['samples']) if runtime else math.ceil(duration * fps - 1e-7)
    samples = None
    patches, records, prepared = [], [], {}
    for cue in value['cues']:
        mode, boxes, ranges = cue['mode'], cue['boxes'], cue['ranges']
        if mode not in LABELS or not ranges or len(boxes) != (1 if mode == 'editor_mouth_motion' else 2):
            raise ValueError('입모양 또는 눈 깜빡임의 대상 영역을 확인해 주세요.')
        for span in ranges:
            start, end = span['start_frame'], span['end_frame']
            if not 0 <= start < end <= frame_count or end - start < 3:
                raise ValueError('입모양 또는 눈 깜빡임 구간이 씬을 벗어났습니다.')
            if state and any(frame['state'] != state['asset_id'] or frame.get('video') for frame in runtime['samples'][start:end]):
                raise ValueError('입모양 또는 눈 깜빡임 구간에 다른 원화나 영상이 포함되어 있습니다.')
        if mode == 'editor_mouth_motion':
            if samples is None:
                samples = decode_scene_audio(ffmpeg(), voice, scene['start'], duration)
            speech = cue.get('speech') or []
            if len(speech) != len(ranges) or any(
                    [math.floor((row['start'] - scene['start']) * fps + .5),
                     min(frame_count, math.floor((row['end'] - scene['start']) * fps + .5))]
                    != [span['start_frame'], span['end_frame']] for row, span in zip(speech, ranges)):
                raise ValueError('선택한 대사와 확정 음성 시간이 일치하지 않습니다.')
            poses = amplitude_cues(samples, speech, start=scene['start'], duration=duration, fps=fps)
            keys = opacity_keys(poses, ranges, fps)
            changes = [('naturally closed lips', boxes[0], keys['closed']),
                       ('slightly parted lips', boxes[0], keys['half']),
                       ('an open speaking mouth', boxes[0], keys['open'])]
            review_frame = round(keys['open'][0][0] * fps)
        else:
            keys = [[ranges[0]['start_frame'] / fps, 100], [ranges[0]['end_frame'] / fps, 0]]
            changes = [('a naturally closed eyelid', box, keys) for box in boxes]
            review_frame = (ranges[0]['start_frame'] + ranges[0]['end_frame'] - 1) // 2
        identity = hashlib.sha256(json.dumps([source_sha, mode, boxes], sort_keys=True).encode()).hexdigest()[:20]
        work = directory / 'face-motion' / identity
        if identity not in prepared:
            library = [full_patch(source, base, box, work / str(index), pose, generator, fresh)
                       for index, (pose, box, _) in enumerate(changes)]
            with Image.open(library[0]['file']) as first, Image.open(library[-1]['file']) as last:
                if mode == 'editor_mouth_motion':
                    rect = tuple(round(v * base.size[i % 2]) for i, v in enumerate(boxes[0]))
                    if sum(ImageStat.Stat(ImageChops.difference(first.crop(rect).convert('RGB'), last.crop(rect).convert('RGB'))).mean) < 3:
                        raise ValueError('생성된 입모양의 닫힌 상태와 열린 상태를 구별할 수 없습니다.')
            previews = []
            images = [library] if mode == 'editor_eye_blink' else [[item] for item in library]
            for index, combination in enumerate(images):
                composite = base.copy()
                for item in combination:
                    with Image.open(item['file']) as patch:
                        composite.alpha_composite(patch.convert('RGBA'))
                preview = work / f'review-{index}.png'
                composite.convert('RGB').save(preview)
                previews.append(str(preview.resolve()))
            fresh()
            review = runner._stage(directory.name + '-' + identity, 'scene_ae_editor', {
                '_local_image_paths': [str(source.resolve()), *previews], 'regions': boxes, 'mode': mode,
                'source_sha256': source_sha,
            }, (
                'Independently inspect the attached actual original and composite pixels. Confirm the selected region(s) '
                'are the named facial feature(s) on the SAME visible character. For mouth the composites in order must be '
                'closed, slightly parted, and open with a single correctly placed lip line/contour. For blink both eyes '
                'must close naturally on the same face. Reject hidden features, doubled eyes/lips, altered anatomy, '
                'pasted seams, drift, or unclear evidence. JSON only: {"passed":boolean,"reason":"visual evidence"}.'))
            if review.get('passed') is not True or not str(review.get('reason') or '').strip():
                raise ValueError('입 또는 눈 합성 검수에서 위치와 모양을 확인하지 못했습니다. ' + str(review.get('reason') or ''))
            prepared[identity] = library, review['reason']
        library, review_reason = prepared[identity]
        patches.extend({**item, 'layer_name': mode, 'keys': keys}
                       for item, (_, _, keys) in zip(library, changes) if keys)
        records.append({'mode': mode, 'character': cue['character'], 'ranges': ranges, 'source_sha256': source_sha,
                        'patches': [item['patch_sha256'] for item in library], 'review_frame': review_frame,
                        'patch_review': review_reason})
    if state:
        state['editor_face_motion'] = patches
    return patches, records


def verified_patches(patches):
    for patch in patches:
        if digest(Path(patch['file'])) != patch['patch_sha256']:
            raise ValueError('검수한 입 또는 눈 합성 레이어가 변경되었습니다.')
    return patches


def review_render(records, visual, directory, runner, fresh):
    import cv2
    capture = cv2.VideoCapture(str(visual))
    try:
        for index, record in enumerate(records):
            fresh()
            frame = record['review_frame']
            capture.set(cv2.CAP_PROP_POS_FRAMES, frame)
            ready, pixels = capture.read()
            if not ready:
                raise ValueError('입모양과 눈 깜빡임을 확인할 AE 출력 프레임을 읽을 수 없습니다.')
            path = directory / f'face-motion-render-{index}.jpg'
            Image.fromarray(cv2.cvtColor(pixels, cv2.COLOR_BGR2RGB)).save(path, quality=93)
            result = runner._stage(directory.name + '-face-motion-render-' + str(index), 'scene_ae_editor', {
                '_local_image_paths': [str(path.resolve())], 'mode': record['mode'], 'character': record['character'],
                'frame_number': frame,
            }, (
                'This is the final rendered AE frame during the named adjustment. Check whether the target visibly '
                'has an open speaking mouth or naturally closed eyes, as requested. Look for duplicate features, seams, '
                'detachment, or obstruction. Be explicit if the target/effect cannot be verified. '
                'Return JSON only: {"passed":boolean,"reason":"visual evidence"}.'))
            record['render_review'] = {'passed': result.get('passed') is True and bool(str(result.get('reason') or '').strip()),
                                       'reason': str(result.get('reason') or '검토 근거를 확인하지 못했습니다.'),
                                       'frame_sha256': digest(path)}
    finally:
        capture.release()
    return {'version': 1, 'cues': records}


def jsx(patches):
    data = json.dumps(verified_patches(patches), ensure_ascii=True)
    return f'''
    (function(comp, patches){{
      for(var i=0;i<patches.length;i++){{
        var p=patches[i],f=app.project.importFile(new ImportOptions(new File(p.file)));
        if(f.width!==comp.width||f.height!==comp.height)throw new Error("Face motion source size mismatch");
        var l=comp.layers.add(f),op=l.property("Opacity");
        l.name=p.layer_name;
        l.outPoint=S.duration;
        op.setValueAtTime(0,0);
        for(var k=0;k<p.keys.length;k++)op.setValueAtTime(p.keys[k][0],p.keys[k][1]);
        for(var j=1;j<=op.numKeys;j++)op.setInterpolationTypeAtKey(j,KeyframeInterpolationType.HOLD,KeyframeInterpolationType.HOLD);
      }}
    }})(source,{data});
'''

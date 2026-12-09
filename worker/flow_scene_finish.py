"""Finish an explicitly frozen, reviewed Flow download without another model run.

This is postprocessing, not a way to start the desktop app's private browser.
The caller supplies the real download, subtitle layout and reviewed source SHA.
"""
from __future__ import annotations

import argparse
from contextlib import contextmanager
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import uuid


CONTRACT = 'flow_scene_finish/v1'


def digest(path):
    h = hashlib.sha256()
    with Path(path).open('rb') as source:
        for block in iter(lambda: source.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def load_plan(path):
    path = Path(path).resolve()
    plan = json.loads(path.read_text(encoding='utf-8-sig'))
    if plan.get('contract') != CONTRACT:
        raise ValueError('지원하지 않는 Flow 후처리 입력입니다.')
    for key in ('project_id', 'direction_revision', 'source_prior_asset_id'):
        uuid.UUID(plan[key])
    if not isinstance(plan.get('owner_email'), str) or '@' not in plan['owner_email']:
        raise ValueError('작업을 맡긴 프로젝트 소유자가 필요합니다.')
    if not isinstance(plan['scene_number'], int) or plan['scene_number'] < 1:
        raise ValueError('씬 번호를 확인하세요.')
    clock = plan['clock']
    for key in ('width', 'height', 'frames', 'fps'):
        value = clock[key]
        if not isinstance(value, int) or isinstance(value, bool) or value <= 0:
            raise ValueError('고정된 씬 시계가 올바르지 않습니다.')
    if (clock['width'] % 2 or clock['height'] % 2 or clock['width'] > 7680 or clock['height'] > 4320
            or clock['fps'] > 120 or clock['frames'] / clock['fps'] > 600):
        raise ValueError('씬 출력 규격이 허용 범위를 벗어났습니다.')
    for key in ('raw_sha256', 'source_image_sha256', 'source_prior_sha256'):
        if len(plan[key]) != 64 or any(c not in '0123456789abcdef' for c in plan[key]):
            raise ValueError('원본 파일 해시를 확인하세요.')
    raw = Path(plan['raw_file']).resolve()
    if raw.suffix.lower() not in ('.mp4', '.webm', '.mov') or digest(raw) != plan['raw_sha256']:
        raise ValueError('검토한 Flow 다운로드와 실제 파일이 다릅니다.')
    review = plan.get('source_review') or {}
    if review.get('sha256') != plan['raw_sha256'] or not str(review.get('notes') or '').strip():
        raise ValueError('실제 생성 영상에 연결된 검토 기록이 필요합니다.')
    for row in plan.get('subtitles', []):
        if not (isinstance(row['start_frame'], int) and isinstance(row['end_frame'], int)
                and 0 <= row['start_frame'] < row['end_frame'] <= clock['frames']):
            raise ValueError('자막 프레임이 고정된 씬 시계를 벗어났습니다.')
        if not row.get('text') or not Path(row['font_file']).is_file():
            raise ValueError('기존 자막 문구와 실제 글꼴이 필요합니다.')
        if not 1 <= row['font_size'] <= 500 or len(row['text']) > 2000:
            raise ValueError('고정 자막 설정이 허용 범위를 벗어났습니다.')
    transition = plan.get('transition')
    if transition:
        if transition.get('type') not in ('dissolve','wipe-left') or not 1 <= transition['frames'] <= min(12, clock['frames']):
            raise ValueError('지원하지 않는 고정 전환입니다.')
        progress=transition.get('progress')
        if progress is not None and (len(progress)!=transition['frames'] or
                any(not isinstance(v,(int,float)) or not math.isfinite(v) or not 0<=v<=1 for v in progress)
                or list(progress)!=sorted(progress)):
            raise ValueError('고정 전환의 실제 진행 표본을 확인하세요.')
        if digest(transition['image_file']) != transition['sha256']:
            raise ValueError('전환에 사용할 다음 씬의 고정 프레임이 바뀌었습니다.')
    fingerprint = hashlib.sha256(json.dumps(plan, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    return plan, raw, fingerprint


@contextmanager
def delivery_lock(path):
    """An OS-owned lock survives the filename and releases if the caller crashes."""
    with (Path(path).parent / '.flow-finish.lock').open('a+b') as file:
        file.seek(0, 2)
        if file.tell() == 0:
            file.write(b'0'); file.flush()
        file.seek(0)
        try:
            if os.name == 'nt':
                import msvcrt
                msvcrt.locking(file.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as error:
            raise ValueError('같은 Flow 후처리가 실행 중입니다. 중복 실행하지 않았습니다.') from error
        try:
            yield
        finally:
            file.seek(0)
            if os.name == 'nt':
                msvcrt.locking(file.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(file, fcntl.LOCK_UN)


def finish(path, *, register=False, web_root=None):
    with delivery_lock(Path(path).resolve()):
        return _finish(path, register=register, web_root=web_root)


def _finish(path, *, register=False, web_root=None):
    import cv2
    import imageio_ffmpeg
    import numpy as np
    from PIL import Image, ImageDraw, ImageFont

    path = Path(path).resolve()
    plan_file_sha = digest(path)
    plan, raw, fingerprint = load_plan(path)
    if digest(path) != plan_file_sha:
        raise ValueError('후처리 입력이 읽는 중 변경되었습니다.')
    output = path.parent / ('flow-finished-' + fingerprint[:16] + '.mp4')
    receipt_path = path.parent / ('flow-finished-' + fingerprint[:16] + '.json')
    if receipt_path.exists():
        receipt = json.loads(receipt_path.read_text(encoding='utf-8'))
        reusable = (receipt.get('input_sha256') == fingerprint and output.is_file()
                    and digest(output) == receipt.get('sha256'))
    else:
        reusable = False
    if not reusable:
        clock = plan['clock']; width, height, fps, frames = (clock[k] for k in ('width', 'height', 'fps', 'frames'))
        capture = cv2.VideoCapture(str(raw))
        source_fps = capture.get(cv2.CAP_PROP_FPS)
        source_frames = int(capture.get(cv2.CAP_PROP_FRAME_COUNT))
        if not math.isfinite(source_fps) or source_fps <= 0 or source_frames / source_fps + .001 < frames / fps:
            capture.release()
            raise ValueError('생성 영상이 고정된 씬 길이보다 짧습니다. 반복·늘리기로 대체하지 않았습니다.')
        fonts = {row['font_file'] + ':' + str(row['font_size']): ImageFont.truetype(row['font_file'], row['font_size'])
                 for row in plan.get('subtitles', [])}
        transition = plan.get('transition'); next_image = None
        if transition:
            with Image.open(transition['image_file']) as image:
                if image.size != (width, height):
                    raise ValueError('다음 씬 고정 프레임의 크기가 다릅니다.')
                next_image = np.asarray(image.convert('RGB'), dtype=np.float32)
        ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
        temp = output.with_suffix('.working.mp4')
        command = [ffmpeg, '-hide_banner', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
                   '-s', f'{width}x{height}', '-r', str(fps), '-i', '-', '-an', '-c:v', 'libx264',
                   '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(temp)]
        # A file avoids a full stderr pipe blocking the encoder while frames are written.
        with output.with_suffix('.ffmpeg.log').open('wb') as log:
            process = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=log,
                                       creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
            try:
                previous_index = -1; source = None
                for number in range(frames):
                    target_index = min(source_frames - 1, int(number * source_fps / fps))
                    while previous_index < target_index:
                        ok, source = capture.read(); previous_index += 1
                        if not ok:
                            raise ValueError('생성 영상 디코딩이 중간에 실패했습니다.')
                    source_h, source_w = source.shape[:2]
                    scale = min(width / source_w, height / source_h)
                    size = (round(source_w * scale), round(source_h * scale))
                    resized = cv2.resize(cv2.cvtColor(source, cv2.COLOR_BGR2RGB), size, interpolation=cv2.INTER_LANCZOS4)
                    canvas = Image.new('RGBA', (width, height), 'black')
                    canvas.paste(Image.fromarray(resized), ((width - size[0]) // 2, (height - size[1]) // 2))
                    for row in plan.get('subtitles', []):
                        if not row['start_frame'] <= number < row['end_frame']:
                            continue
                        layer = Image.new('RGBA', canvas.size); draw = ImageDraw.Draw(layer)
                        if row.get('band'):
                            draw.rectangle(row['band']['rect'], fill=tuple(row['band']['rgba']))
                        draw.text((row['x'], row['baseline']), row['text'],
                                  font=fonts[row['font_file'] + ':' + str(row['font_size'])], anchor='ms', fill='white',
                                  stroke_width=row.get('stroke_width', 1), stroke_fill=tuple(row.get('stroke_rgb', [6, 13, 23])))
                        canvas = Image.alpha_composite(canvas, layer)
                    pixels = np.array(canvas.convert('RGB'),copy=True)
                    if transition and number >= frames - transition['frames']:
                        index=number - (frames - transition['frames'])
                        weight = (transition['progress'][index] if transition.get('progress') is not None
                                  else (index+1)/(transition['frames']+1))
                        if transition['type']=='wipe-left':
                            edge=round(width*(1-weight))
                            pixels[:,edge:]=next_image[:,edge:].astype('uint8')
                        else:
                            pixels = np.clip(pixels * (1 - weight) + next_image * weight, 0, 255).astype('uint8')
                    process.stdin.write(pixels.tobytes())
                process.stdin.close()
                if process.wait(timeout=120):
                    raise ValueError('Flow 후처리 인코딩에 실패했습니다.')
                subprocess.run([ffmpeg, '-v', 'error', '-i', str(temp), '-f', 'null', '-'],
                               check=True, timeout=120, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
                decoded = cv2.VideoCapture(str(temp))
                actual = (int(decoded.get(cv2.CAP_PROP_FRAME_COUNT)), decoded.get(cv2.CAP_PROP_FPS),
                          int(decoded.get(cv2.CAP_PROP_FRAME_WIDTH)), int(decoded.get(cv2.CAP_PROP_FRAME_HEIGHT)))
                decoded.release()
                if actual != (frames, fps, width, height):
                    raise ValueError('후처리한 영상의 실제 프레임·크기·FPS가 다릅니다.')
                if digest(path) != plan_file_sha or digest(raw) != plan['raw_sha256']:
                    raise ValueError('합성 중 후처리 입력 또는 생성 원본이 변경되었습니다.')
                temp.replace(output)
            finally:
                capture.release()
                if process.poll() is None:
                    process.terminate(); process.wait(timeout=10)
                if process.stdin and not process.stdin.closed:
                    try:process.stdin.close()
                    except OSError:pass
                temp.unlink(missing_ok=True)
        receipt = {'contract': CONTRACT, 'input_sha256': fingerprint, 'file': str(output), 'sha256': digest(output),
                   'clock': clock, 'full_decode_passed': True, 'generated_audio_used': False, 'source_plan': str(path),
                   'plan_file_sha256': plan_file_sha}
        receipt_path.write_text(json.dumps(receipt, ensure_ascii=False, indent=2), encoding='utf-8')
    if register:
        if web_root is None:
            raise ValueError('등록에는 현재 웹 코드의 루트 --web-root가 필요합니다.')
        root = Path(web_root).resolve()
        script = Path(__file__).with_name('flow_scene_register.cjs')
        subprocess.run(['node', str(script), str(path), str(receipt_path)], cwd=root, check=True, timeout=180)
    return json.loads(receipt_path.read_text(encoding='utf-8'))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('plan', type=Path)
    parser.add_argument('--register', action='store_true')
    parser.add_argument('--web-root', type=Path)
    args = parser.parse_args()
    print(json.dumps(finish(args.plan, register=args.register, web_root=args.web_root), ensure_ascii=False))


if __name__ == '__main__':
    main()

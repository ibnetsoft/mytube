"""Stream-decode the 900-second output; retain bounded ROI/reference evidence only."""
from pathlib import Path
import base64
import gzip
import json
import sys
import time

import cv2
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(sys.argv[1]).resolve()
if not OUT.is_relative_to(Path(__file__).resolve().parents[1] / 'output'):
    raise ValueError('Dedicated checkout output scope required')
OLD = ROOT / 'output/air-motion-007r-20261204/final'
started = time.monotonic()
ys = np.linspace(10, 1069, 54).astype(int)
xs = np.linspace(10, 1909, 96).astype(int)


def grid(rgb):
    return rgb[ys[:, None], xs[None, :]]


def probe(rgb, p):
    x, y, w, h = p['rect']
    gw, gh = p['grid']
    xx = x + np.floor((np.arange(gw) + .5) / gw * (w - 1) + .5).astype(int)
    yy = y + np.floor((np.arange(gh) + .5) / gh * (h - 1) + .5).astype(int)
    return rgb[yy[:, None], xx[None, :]].reshape(-1).astype(float)


def vector(p, name='expected'):
    return np.frombuffer(base64.b64decode(p[name]), dtype=np.uint8).astype(float)


cap = cv2.VideoCapture(str(ROOT / 'output/air-motion-006-20261204/worker-native-60s.mp4'))
references = []
while True:
    ok, bgr = cap.read()
    if not ok:
        break
    references.append(grid(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)))
cap.release()
assert len(references) == 1440
references = np.array(references)
with gzip.open(OLD / 'expected-E-combined.jsonl.gz', 'rt', encoding='utf-8') as f:
    expected = [json.loads(line) for line in f]
assert len(expected) == 240
mouths = {pose: vector(expected[i]['probes']['mouth']) for i, pose in [(0, 'closed'), (24, 'half'), (48, 'open')]}
eyes = {state: vector(expected[i]['probes']['eyes']) for i, state in [(0, 'open'), (24, 'closed')]}
schedule = json.loads((OLD / 'test-schedule.json').read_text(encoding='utf-8'))['pose_schedule']
plan = json.loads((OUT / 'plan-long.json').read_text(encoding='utf-8'))
cap = cv2.VideoCapture(str(OUT / 'motion007r2-long-900s.mp4'))
assert int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) == 21600
assert cap.get(cv2.CAP_PROP_FPS) == 24
assert [cap.get(cv2.CAP_PROP_FRAME_WIDTH), cap.get(cv2.CAP_PROP_FRAME_HEIGHT)] == [1920, 1080]
counts = {'closed': 0, 'half': 0, 'open': 0, 'blink_closed': 0}
cycles = [{'technical_frames': 0, 'character_frames': 0, 'technical_mae_sum': 0., 'technical_mae_max': 0., 'face_max_mae': 0.} for _ in range(10)]
motion = {k: dict(xx=0., xy=0., yy=0., samples=0) for k in ['hair', 'cloth']}
mismatches, contacts, source_changes = [], [], []
boundaries = set(plan['ledger']['boundaries'][1:-1])
count = 0
previous = None
while True:
    ok, bgr = cap.read()
    if not ok:
        break
    i = count
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    cycle, local = divmod(i, 2160)
    current = grid(rgb)
    c = cycles[cycle]
    if local < 1440:
        c['technical_frames'] += 1
        # Reference is the existing encoded M006 output, so this includes codec error.
        # Later cycles intentionally omit its first mouth cue (the voice is not repeated).
        mae = float(abs(current.astype(float) - references[local].astype(float)).mean())
        c['technical_mae_sum'] += mae
        c['technical_mae_max'] = max(c['technical_mae_max'], mae)
        if mae > 4:
            mismatches.append({'frame': i, 'kind': 'technical_reference', 'mae': mae})
    else:
        c['character_frames'] += 1
        frame = (local - 1440) % 240
        row = expected[frame]
        values = {k: probe(rgb, p) for k, p in row['probes'].items()}
        for key, actual in values.items():
            p = row['probes'][key]
            mae = float(abs(actual - vector(p)).mean())
            c['face_max_mae'] = max(c['face_max_mae'], mae)
            if mae > 4:
                mismatches.append({'frame': i, 'kind': key, 'mae': mae})
            if key in motion:
                delta = vector(p) - vector(p, 'static')
                active = abs(delta) > 6
                x, y = delta[active], (actual - vector(p, 'static'))[active]
                v = motion[key]
                v['xx'] += float(x @ x)
                v['xy'] += float(x @ y)
                v['yy'] += float(y @ y)
                v['samples'] += len(x)
        mouth = min(mouths, key=lambda k: np.mean((values['mouth'] - mouths[k]) ** 2))
        eye = min(eyes, key=lambda k: np.mean((values['eyes'] - eyes[k]) ** 2))
        closed = any(start <= frame < start + 5 for start in [24, 72, 120, 168, 216])
        counts[mouth] += 1
        counts['blink_closed'] += int(eye == 'closed')
        if mouth != schedule[frame // 24] or (eye == 'closed') != closed:
            mismatches.append({'frame': i, 'kind': 'pose', 'mouth': mouth, 'eye': eye})
    if i in boundaries:
        source_changes.append({'frame': i, 'decoded_grid_step': float(abs(current.astype(float) - previous.astype(float)).mean())})
    if local in [24, 750, 1465, 1728, 2148]:
        thumb = Image.fromarray(rgb)
        thumb.thumbnail((320, 180))
        contacts.append((i, thumb))
    previous = current.copy()
    count += 1
    if count % 2160 == 0:
        print('Decoded', count, '/ 21600', flush=True)
cap.release()
for v in motion.values():
    v['gain'] = v['xy'] / v['xx'] if v['xx'] else None
    v['correlation'] = v['xy'] / (v['xx'] * v['yy']) ** .5 if v['xx'] * v['yy'] else None
for c in cycles:
    c['technical_mae_mean'] = c.pop('technical_mae_sum') / max(c['technical_frames'], 1)
sheet = Image.new('RGB', (1600, 10 * 205), '#202020')
draw = ImageDraw.Draw(sheet)
for index, (frame, image) in enumerate(contacts):
    x, y = index % 5 * 320, index // 5 * 205
    sheet.paste(image, (x, y + 22))
    draw.text((x + 5, y + 5), f'frame {frame} / {frame / 24:.3f}s', fill='white')
sheet.save(OUT / 'long-decoded-review.jpg', quality=95)
result = {'decoded_frames': count, 'expected_frames': 21600, 'frame_drift': count - 21600,
          'cycles': cycles, 'character_pose_counts': counts, 'source_bound_motion': motion,
          'decoded_cut_boundaries': source_changes, 'mismatch_count': len(mismatches), 'first_mismatches': mismatches[:20],
          'decode_qa_seconds': time.monotonic() - started,
          'reference_scope': 'M006 sparse decoded reference grids; 007R all-frame Canvas ROI, pose and movement references; not whole-frame perceptual or artwork approval',
          'actual_dialogue_lipsync': False, 'full_visual_approval': False}
(OUT / 'long-media-qa.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
assert count == 21600 and not mismatches, result['first_mismatches']
assert len(source_changes) == 89
assert counts == {'closed': 2880, 'half': 2160, 'open': 2160, 'blink_closed': 750}, counts
for k, v in motion.items():
    assert v['samples'] > 1000 and .5 < v['gain'] < 1.5 and v['correlation'] > .7, (k, v)
print('PASS full 21600-frame decode, repeated effects, face poses, motion and 89 boundaries', flush=True)

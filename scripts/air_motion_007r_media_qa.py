"""Decode all five real MP4s and compare bounded ROI grids with Canvas output."""
from pathlib import Path
import base64
import gzip
import hashlib
import json
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

OUT = Path(sys.argv[1]).resolve()
REVIEW = Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else OUT
if not REVIEW.is_relative_to(Path(__file__).resolve().parents[1] / 'output'):
    raise ValueError('Dedicated checkout output scope required')
REVIEW.mkdir(parents=True, exist_ok=True)
NAMES = ['A-blink', 'B-three-poses', 'C-hair', 'D-shoulder', 'E-combined']


def references(name):
    with gzip.open(OUT / ('expected-' + name + '.jsonl.gz'), 'rt', encoding='utf-8') as stream:
        for line in stream:
            yield json.loads(line)


def vector(probe, field='expected'):
    return np.frombuffer(base64.b64decode(probe[field]), dtype=np.uint8).astype(float)


def sample(rgb, probe):
    x, y, w, h = probe['rect']
    gw, gh = probe['grid']
    xs = x + np.floor((np.arange(gw) + .5) / gw * (w - 1) + .5).astype(int)
    ys = y + np.floor((np.arange(gh) + .5) / gh * (h - 1) + .5).astype(int)
    return rgb[ys[:, None], xs[None, :]].reshape(-1).astype(float)


mouth_templates = {}
eye_templates = {}
for row in references('B-three-poses'):
    if row['frame'] in [0, 24, 48]:
        mouth_templates[{0: 'closed', 24: 'half', 48: 'open'}[row['frame']]] = vector(row['probes']['mouth'])
for row in references('A-blink'):
    if row['frame'] in [0, 24]:
        eye_templates['open' if row['frame'] == 0 else 'closed'] = vector(row['probes']['eyes'])
schedule = json.loads((OUT / 'test-schedule.json').read_text(encoding='utf-8'))['pose_schedule']
results, benchmarks, contacts, region_contacts = {}, [], [], []
for name in NAMES:
    video = OUT / ('motion007r-' + name + '.mp4')
    cap = cv2.VideoCapture(str(video))
    assert int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) == 240 and cap.get(cv2.CAP_PROP_FPS) == 24
    assert [cap.get(cv2.CAP_PROP_FRAME_WIDTH), cap.get(cv2.CAP_PROP_FRAME_HEIGHT)] == [1920, 1080]
    sums, maxima, expected_static, actual_rows, expected_rows = {}, {}, {}, {}, {}
    mismatches, count, counts, first, first_actual = [], 0, {'blink_closed': 0, 'closed': 0, 'half': 0, 'open': 0}, {}, {}
    movement = {r: {'xx': 0., 'xy': 0., 'yy': 0., 'count': 0} for r in ['hair', 'cloth']}
    for row in references(name):
        i = row['frame']
        ok, bgr = cap.read()
        assert ok
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        values = {}
        for key, probe in row['probes'].items():
            expected, static, actual = vector(probe), vector(probe, 'static'), sample(rgb, probe)
            values[key] = actual
            mae = float(np.mean(abs(expected - actual)))
            sums[key] = sums.get(key, 0.) + mae
            maxima[key] = max(maxima.get(key, 0.), mae)
            expected_static[key] = max(expected_static.get(key, 0.), float(np.mean(abs(expected - static))))
            if i == 0:
                first[key], first_actual[key] = expected.copy(), actual.copy()
            if key in movement:
                delta = expected - (static if name == 'E-combined' else first[key])
                actual_delta = actual - (static if name == 'E-combined' else first_actual[key])
                active = abs(delta) > 6
                x, y = delta[active], actual_delta[active]
                movement[key]['xx'] += float(x @ x)
                movement[key]['xy'] += float(x @ y)
                movement[key]['yy'] += float(y @ y)
                movement[key]['count'] += len(x)
                expected_rows.setdefault(key, []).append(expected)
                actual_rows.setdefault(key, []).append(actual)
        mouth = min(mouth_templates, key=lambda p: np.mean((values['mouth'] - mouth_templates[p]) ** 2))
        wanted = schedule[i // 24] if name in ['B-three-poses', 'E-combined'] else 'closed'
        counts[mouth] += 1
        if mouth != wanted:
            mismatches.append({'frame': i, 'kind': 'mouth', 'expected': wanted, 'actual': mouth})
        eyes = min(eye_templates, key=lambda p: np.mean((values['eyes'] - eye_templates[p]) ** 2))
        closed = name in ['A-blink', 'E-combined'] and any(start <= i < start + 5 for start in [24, 72, 120, 168, 216])
        counts['blink_closed'] += int(eyes == 'closed')
        if (eyes == 'closed') != closed:
            mismatches.append({'frame': i, 'kind': 'blink', 'expected': closed, 'actual': eyes})
        if i in [0, 25, 48, 84, 132, 180, 228]:
            crop = Image.fromarray(rgb).crop((640, 250, 1300, 735))
            crop.thumbnail((220, 180))
            contacts.append((name, i, crop))
        if name in ['C-hair', 'D-shoulder', 'E-combined'] and i in [0, 12, 36, 48, 60, 84, 239]:
            region_contacts.append((name, i, Image.fromarray(rgb).crop((615, 485, 760, 675)) if name == 'C-hair'
                                    else Image.fromarray(rgb).crop((1185, 805, 1380, 945))))
        if name == 'E-combined' and i in [0, 25, 48, 120, 168, 216, 239]:
            Image.fromarray(rgb).save(REVIEW / f'decoded-E-{i:03d}.png')
        count += 1
    assert not cap.read()[0]
    cap.release()
    for role, v in movement.items():
        v['gain'] = v['xy'] / v['xx'] if v['xx'] else None
        v['correlation'] = v['xy'] / (v['xx'] * v['yy']) ** .5 if v['xx'] * v['yy'] else None
    boundary = {}
    for role in ['hair', 'cloth']:
        e, a = np.array(expected_rows[role]), np.array(actual_rows[role])
        steps = abs(np.diff(a, axis=0)).mean(axis=1)
        boundary[role] = {'max_decoded_adjacent_grid_mae': float(max(steps)),
                          'cycle_boundary_adjacent_mae': [float(steps[i]) for f in [48, 96, 144, 192] for i in [f - 2, f - 1]],
                          'last_to_first_expected_mae_without_camera_compensation': float(abs(e[-1] - e[0]).mean())}
    results[name] = {'decoded_frames': count, 'pose_counts': counts, 'pose_mismatches': mismatches,
                     'roi_mean_mae': {k: v / count for k, v in sums.items()}, 'roi_max_frame_mae': maxima,
                     'canvas_vs_static_max_roi_mae': expected_static, 'movement_evidence': movement,
                     'cycle_boundary': boundary, 'full_visual_quality_approved': False}
    browser = json.loads((OUT / 'browser-evidence.json').read_text(encoding='utf-8'))[name]
    scratch = Path(browser['scratch'])
    receipt = json.loads((scratch / 'receipt.json').read_text(encoding='utf-8'))
    render = json.loads((scratch / 'render-result.json').read_text(encoding='utf-8'))
    metrics = json.loads((scratch / 'worker-metrics.json').read_text(encoding='utf-8'))
    assert receipt['decode']['passed'] and receipt['decode']['frame_count'] == 240
    assert receipt['decode']['sync_offset_samples'] == 0
    resources = render['stats'].get('resources', [])
    benchmarks.append({'name': name, 'file': str(video), 'sha256': hashlib.sha256(video.read_bytes()).hexdigest(),
                       'bytes': video.stat().st_size, 'encoder': render['encoder'], 'render_stats': render['stats'],
                       'worker_metrics': metrics, 'decode': receipt['decode'], 'actual_dialogue_lip_sync': False})
    print(name, count, 'frames', 'pose-errors', len(mismatches), 'worst-roi-mae', max(maxima.values()), flush=True)
font = ImageFont.truetype('C:/Windows/Fonts/malgun.ttf', 17)
sheet = Image.new('RGB', (7 * 220, 5 * 225), '#202020')
draw = ImageDraw.Draw(sheet)
for index, (name, frame, image) in enumerate(contacts):
    x, y = index % 7 * 220, index // 7 * 225
    sheet.paste(image, (x, y + 30)); draw.text((x + 3, y + 4), name + ' / ' + str(frame), font=font, fill='white')
sheet.save(REVIEW / 'decoded-faces-review.jpg', quality=96)
sheet = Image.new('RGB', (7 * 220, 3 * 240), '#202020'); draw = ImageDraw.Draw(sheet)
for index, (name, frame, image) in enumerate(region_contacts):
    image.thumbnail((215, 200)); x, y = index % 7 * 220, index // 7 * 240
    sheet.paste(image, (x, y + 30)); draw.text((x + 3, y + 4), name + ' / ' + str(frame), font=font, fill='white')
sheet.save(REVIEW / 'decoded-regions-review.jpg', quality=96)
(REVIEW / 'media-qa.json').write_text(json.dumps(results, indent=2), encoding='utf-8')
(REVIEW / 'benchmarks.json').write_text(json.dumps(benchmarks, indent=2), encoding='utf-8')
assert all(not v['pose_mismatches'] for v in results.values()), 'Decoded face pose mismatch'
assert all(max(v['roi_max_frame_mae'].values()) < 4 for v in results.values()), 'Decoded ROI fidelity error'
for name, roles in [('C-hair', ['hair']), ('D-shoulder', ['cloth']), ('E-combined', ['hair', 'cloth'])]:
    for role in roles:
        v = results[name]['movement_evidence'][role]
        assert v['count'] > 50 and .5 < v['gain'] < 1.5 and v['correlation'] > .7, (name, role, v)
print('PASS actual five MP4s: 1200 decoded frames, poses, source-bound motion and audio')

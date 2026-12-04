"""Local-test-only source preparation using the CTO-authorized extracted masks."""
from pathlib import Path
import hashlib
import json
import sys
import shutil

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.io import wavfile
from scipy.ndimage import binary_fill_holes, distance_transform_edt, label as connected_components

ROOT = Path(__file__).resolve().parents[1]


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def main():
    out = Path(sys.argv[1]).resolve()
    if not out.is_relative_to(ROOT / 'output'):
        raise ValueError('Local output scope required')
    out.mkdir(exist_ok=True)
    dest = out / 'assets'
    dest.mkdir(exist_ok=False)
    previous = ROOT / 'output/air-motion-007-source-prep-20261204/candidates'
    old = json.loads((previous / 'manifest.json').read_text(encoding='utf-8'))
    assert all(sha(previous / e['file']) == e['sha256'] for e in old['files'])
    for name in ['source-artwork.png', 'mouth-closed.png', 'mouth-half.png', 'mouth-open.png',
                 'eye-left-closed.png', 'eye-right-closed.png', 'hair-mask.png', 'cloth-mask.png',
                 'hair-layer.png', 'cloth-layer.png', 'protected-face-hand-book.png',
                 'original-audio-stereo48k.wav']:
        shutil.copyfile(previous / name, dest / name)
    base = np.array(Image.open(dest / 'source-artwork.png').convert('RGB'))
    masks = {r: np.array(Image.open(dest / (r + '-mask.png'))) for r in ['hair', 'cloth']}
    protected = np.array(Image.open(dest / 'protected-face-hand-book.png'))
    assert not any(np.any((m > 0) & (protected > 0)) for m in masks.values())
    repaired = {}
    # Keep the interior hair boundary dark. Filling the whole cutout with wall
    # exposed a bright seam when this partial hair region moved in revision 1.
    # Extend nearest *observed hair* at internal edges; only the real outer
    # silhouette's 2.5px reveal band uses already visible adjacent wall pixels.
    ys, xs = np.nonzero(masks['hair'])
    hair = base.copy()
    dark = np.max(base, axis=2) < 130
    scope = np.zeros_like(dark)
    scope[325:450, 425:525] = True
    components, _ = connected_components(dark & scope)
    silhouette = binary_fill_holes(components == components[400, 460])
    donor = silhouette & (masks['hair'] == 0)
    _, nearest = distance_transform_edt(~donor, return_indices=True)
    hair[ys, xs] = base[nearest[0, ys, xs], nearest[1, ys, xs]]
    outer = distance_transform_edt(silhouette)[ys, xs] <= 2.5
    wall_x = 420 + (xs - xs.min()) % 10
    hair[ys[outer], xs[outer]] = base[ys[outer], wall_x[outer]]
    Image.fromarray((silhouette * 255).astype(np.uint8)).save(dest / 'source-hair-silhouette-qc.png')
    repaired['hair'] = hair
    # The removed shoulder texture sits over plain cloth. Robust local colour
    # planes avoid the old diffusion fill's black blotches/duplicated creases.
    cloth = base.copy()
    yy, xx = np.mgrid[548:617, 800:950]
    rgb = base[548:617, 800:950].astype(float)
    gradient = np.max(np.abs(cv2.Laplacian(rgb.astype(np.float32), cv2.CV_32F)), axis=2)
    allowed = ((rgb[:, :, 0] > 40) & (rgb[:, :, 0] < 125) & (rgb[:, :, 1] > 25)
               & (rgb[:, :, 1] < 95) & (rgb[:, :, 2] > 40) & (rgb[:, :, 2] < 130)
               & (gradient < 8) & (masks['cloth'][548:617, 800:950] == 0))
    assert np.count_nonzero(allowed) > 100
    design = np.stack([np.ones_like(xx), (xx - 850) / 100, (yy - 580) / 100], axis=-1)
    coefficients = np.linalg.lstsq(design[allowed], rgb[allowed], rcond=None)[0]
    ys, xs = np.nonzero(masks['cloth'])
    fill = np.stack([np.ones_like(xs), (xs - 850) / 100, (ys - 580) / 100], axis=-1) @ coefficients
    cloth[ys, xs] = np.clip(np.round(fill), 0, 255).astype(np.uint8)
    repaired['cloth'] = cloth
    both = base.copy()
    for role in ['hair', 'cloth']:
        mask = masks[role]
        both[mask > 0] = repaired[role][mask > 0]
        Image.fromarray(repaired[role]).save(dest / ('plate-' + role + '.png'))
        # Existing region proof compares alpha, not grayscale luminance.
        rgba = Image.new('RGBA', (1280, 720), 'white')
        rgba.putalpha(Image.fromarray(mask))
        rgba.save(dest / (role + '-mask-rgba.png'))
    Image.fromarray(both).save(dest / 'plate-both.png')
    union = (masks['hair'] > 0) | (masks['cloth'] > 0)
    assert not np.any(np.any(both != base, axis=2) & (~union | (protected > 0)))
    for roles, plate in [(['hair'], repaired['hair']), (['cloth'], repaired['cloth']), (['hair', 'cloth'], both)]:
        composite = Image.fromarray(plate).convert('RGBA')
        for role in roles:
            composite.alpha_composite(Image.open(dest / (role + '-layer.png')).convert('RGBA'))
        assert np.array_equal(np.asarray(composite)[:, :, :3], base)
    source_pcm = np.fromfile(previous / 'original-audio-mono48k.f32le', dtype='<f4')
    assert len(source_pcm) == 481280
    # Exact source-video interval. The complete 10.026667s stereo original is
    # kept separately; this explicit mono test derivative is not a new voice.
    pcm = source_pcm[:480000].copy()
    pcm.tofile(dest / 'test-mixed-audio-10s-mono48k.f32le')
    wavfile.write(dest / 'test-mixed-audio-10s-mono48k.wav', 48000, pcm)
    approval = {'scope': 'MOTION-007R local technical test only', 'authority': 'CTO user instruction following fb2ce055',
                'production_approved': False, 'work_quality_approved': False, 'source_sha256': old['source_sha256'],
                'preserved_source_mp4_sha256': old['input_sha256'], 'authorized': ['source_frame_48', 'mouth_closed_half_open',
                    'both_blink_eyes', 'pink_hair_mask', 'green_shoulder_cloth_mask', 'yellow_anchors'],
                'speech_confirmed': False, 'mouth_test': 'Explicit pose sequence, not dialogue or amplitude-driven lip sync'}
    (out / 'local-test-authorization.json').write_text(json.dumps(approval, indent=2), encoding='utf-8')
    manifest = {'source': old, 'audio': {'original_stereo': str(dest / 'original-audio-stereo48k.wav'),
                'original_samples': 481280, 'test_samples': 480000, 'test_duration': 10,
                'source_interval': [0, 10], 'excluded_from_derivative_seconds': 1280 / 48000,
                'complete_original_preserved': True, 'speech_confirmed': False},
                'plate_methods': {'hair': 'Nearest observed hair at interior edges; adjacent wall x420:430 only within2.5px of the real outer silhouette',
                                 'cloth': 'Robust local RGB plane from existing unmasked cloth pixels'},
                'rest_reconstruction_pixel_errors': 0, 'protected_source_pixel_changes': 0,
                'files': {p.stem: {'file': str(p), 'sha256': sha(p)} for p in dest.iterdir() if p.is_file()}}
    (out / 'preparation.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    font = ImageFont.truetype('C:/Windows/Fonts/malgun.ttf', 20)
    old_plate = Image.open(previous / 'clean-plate-draft.png').convert('RGB')
    sheet = Image.new('RGB', (1200, 450), '#202020')
    draw = ImageDraw.Draw(sheet)
    for row, (label, box) in enumerate([('머리', (410, 325, 505, 450)), ('어깨 옷감', (780, 535, 930, 625))]):
        for col, (title, img) in enumerate([('기준 원화', Image.fromarray(base)), ('이전 번짐 초안', old_plate),
                                          ('보완 복원판', Image.fromarray(both))]):
            crop = img.crop(box)
            crop = crop.resize((crop.width * 2, crop.height * 2))
            crop.thumbnail((370, 175))
            x, y = col * 400 + 15, row * 225
            sheet.paste(crop, (x, y + 40))
            draw.text((x, y + 5), label + ' · ' + title, font=font, fill='white')
    sheet.save(out / 'plate-repair-review.jpg', quality=96)
    print('Prepared actual local-test source/patch/masks and corrected plates; no production approval')


if __name__ == '__main__':
    main()

"""Independent semantic negative control: no wall-colour holes inside dark hair."""
from pathlib import Path
import gzip
import json
import sys

import cv2
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt

root = Path(sys.argv[1]).resolve()
final = root / 'final'
mask = np.array(Image.open(final / 'assets/hair-mask.png')) > 0
silhouette = np.array(Image.open(final / 'assets/source-hair-silhouette-qc.png')) > 0
inside = (distance_transform_edt(silhouette) >= 6) & (cv2.dilate(mask.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0)
ys, xs = np.nonzero(inside)
assert len(xs) > 100
result = {}
for label, folder, name in [('before_C', root, 'C-hair'), ('final_C', final, 'C-hair'), ('final_E', final, 'E-combined')]:
    cap = cv2.VideoCapture(str(folder / ('motion007r-' + name + '.mp4')))
    geometry = None
    if label == 'final_E':
        with gzip.open(folder / ('expected-' + name + '.jsonl.gz'), 'rt', encoding='utf-8') as stream:
            geometry = [json.loads(line) for line in stream]
    counts = []
    for frame in range(240):
        ok, image = cap.read()
        assert ok
        cam = geometry[frame]['camera'] if geometry else {'x': .5, 'y': .5}
        fit = geometry[frame]['fit'] if geometry else 1.5
        px = np.floor((xs + .5 - cam['x'] * 1280) * fit + 960).astype(int)
        py = np.floor((ys + .5 - cam['y'] * 720) * fit + 540).astype(int)
        # Reference is >6 source pixels inside the original dark silhouette.
        # Bright wall/beige there is a source defect, even if Canvas and MP4 match.
        counts.append(int(np.count_nonzero(np.max(image[py, px], axis=1) > 150)))
    cap.release()
    result[label] = {'tested_frames': 240, 'probe_pixels_per_frame': len(xs), 'max_bright_gap_pixels': max(counts),
                     'frames_with_bright_gap': sum(v > 0 for v in counts), 'counts': counts}
destination = Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else root / 'hair-gap-negative-control.json'
if not destination.is_relative_to(Path(__file__).resolve().parents[1] / 'output'):
    raise ValueError('Dedicated checkout output scope required')
destination.parent.mkdir(parents=True, exist_ok=True)
destination.write_text(json.dumps(result, indent=2), encoding='utf-8')
assert result['before_C']['max_bright_gap_pixels'] > 10, 'Negative control did not detect the observed defect'
assert result['final_C']['max_bright_gap_pixels'] == 0
assert result['final_E']['max_bright_gap_pixels'] == 0
print('PASS negative control found original hair seam; final C/E have zero bright gaps in interior hair probes')

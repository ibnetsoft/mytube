"""Summarize measured Worker phases/resources and independently decode all AAC samples."""
from pathlib import Path
import csv
import hashlib
import json
import math
import os
import subprocess
import sys
import time

import imageio_ffmpeg
import numpy as np

OUT = Path(sys.argv[1]).resolve()
if not OUT.is_relative_to(Path(__file__).resolve().parents[1] / 'output'):
    raise ValueError('Dedicated checkout output scope required')
directory = next((OUT / 'worker-home/temp/air-motion').iterdir())
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8'))
plan, render = read(OUT / 'plan-long.json'), read(directory / 'render-result.json')
metrics, receipt = read(directory / 'worker-metrics.json'), read(directory / 'receipt.json')
job = read(OUT / 'job-result.json')
s = render['stats']
samples = s['resources']
memory = []
cpu = {}
gpus = []
gpu_timed = []
for row in samples:
    processes = row['processes']
    if isinstance(processes, dict):
        processes = [processes]
    memory.append({'seconds': row['atMs'] / 1000,
                   'ownedMiB': sum(p.get('WorkingSet64', 0) for p in processes) / 1024**2})
    for p in processes:
        cpu[p['Id']] = max(cpu.get(p['Id'], 0), p.get('CPU') or 0)
    if row.get('deviceGpuCsv'):
        for g in csv.reader(row['deviceGpuCsv'].splitlines()):
            try:
                values = [float(x.strip()) for x in g[1:]]
                gpus.append(values)
                gpu_timed.append([row['atMs'] / 1000, *values])
            except ValueError:
                pass
quarters = []
duration = s['totalMs'] / 1000
for q in range(4):
    values = [r['ownedMiB'] for r in memory if duration * q / 4 <= r['seconds'] < duration * (q + 1) / 4]
    quarters.append({'quarter': q + 1, 'samples': len(values), 'minMiB': min(values) if values else None,
                     'maxMiB': max(values) if values else None})
    vram = [r[3] for r in gpu_timed if duration * q / 4 <= r[0] < duration * (q + 1) / 4]
    quarters[-1]['device_VRAM_MiB_min_max'] = [min(vram), max(vram)] if vram else None
with (OUT / 'resource-history.csv').open('w', encoding='utf-8', newline='') as f:
    writer = csv.writer(f)
    writer.writerow(['seconds', 'owned_working_set_MiB', 'device_GPU_percent', 'device_encoder_percent', 'device_VRAM_MiB'])
    for m, g in zip(memory, gpu_timed):
        writer.writerow([m['seconds'], m['ownedMiB'], *g[1:4]])
late = [r for r in memory if r['seconds'] > 30]
slope = float(np.polyfit([r['seconds'] / 60 for r in late], [r['ownedMiB'] for r in late], 1)[0]) if len(late) > 1 else None
video = OUT / 'motion007r2-long-900s.mp4'
audio_start = time.monotonic()
with (OUT / 'full-audio-decode.stderr.log').open('wb') as error:
    child = subprocess.Popen([imageio_ffmpeg.get_ffmpeg_exe(), '-v', 'error', '-i', str(video), '-map', '0:a:0',
        '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1'], stdout=subprocess.PIPE, stderr=error,
        creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    byte_count = 0
    peak = 0.
    while True:
        b = child.stdout.read(192000)
        if not b:
            break
        x = np.frombuffer(b, dtype='<f4')
        if byte_count >= 480000 * 4 and len(x):
            peak = max(peak, float(abs(x).max()))
        byte_count += len(b)
    code = child.wait()
audio_samples = byte_count // 4
extra = audio_samples - plan['ledger']['outputSampleCount']
assert code == 0 and (OUT / 'full-audio-decode.stderr.log').stat().st_size == 0
assert 0 <= extra < 1024 and peak < 1e-5, (extra, peak)
fractional_errors = [b / 24 - float(c['start']) for b, c in zip(plan['ledger']['boundaries'], plan['cuts'])]
assert all(-1e-8 <= d < 1 / 24 + 1e-8 for d in fractional_errors)
assert plan['ledger']['boundaries'][-1] == 21600
independent = sum(math.ceil(round((c['end'] - c['start']) * 24, 8)) for c in plan['cuts'])
watch_file = OUT / 'python-worker-disk-samples.jsonl'
watch = [json.loads(line) for line in watch_file.read_text(encoding='utf-8-sig').splitlines()] if watch_file.exists() else []
gpu = np.array(gpus)
probe_file = OUT / 'timing-probe/timing-comparison.json'
probe = read(probe_file) if probe_file.exists() else None
with video.open('rb') as f:
    digest = hashlib.file_digest(f, 'sha256').hexdigest()
result = {'contract': 'motion007r2_benchmark/v1', 'qualification': 'technical_not_actual_work',
    'video': {'path': str(video), 'bytes': video.stat().st_size, 'sha256': digest,
              'frames': 21600, 'width': 1920, 'height': 1080, 'fps': '24/1', 'duration': 900},
    'encoder': render['encoder'], 'render_fps': s['totalFps'], 'frame_loop_fps': 21600 / (s['frameLoopMs'] / 1000),
    'job_created_to_completed_seconds_including_failed_attempt_and_repair_wait': job['completed_at'] - job['created_at'],
    'retry_count': job['retry_count'],
    'worker_fps_before_upload': 21600 / metrics['total_before_upload_seconds'],
    'phases': {'asset_prepare_seconds': metrics['asset_prepare_seconds'],
        'plan_validation_seconds': metrics['plan_validation_wall_seconds'],
        'worker_render_seconds': metrics['render_seconds'], 'node_render_seconds': s['totalMs'] / 1000,
        'chromium_ready_seconds': s['chromiumReadyMs'] / 1000,
        'canvas_seconds': s['canvasMs'] / 1000, 'readback_seconds': s['readbackMs'] / 1000,
        'bridge_cumulative_seconds': s['bridgeMs'] / 1000, 'encoder_backpressure_seconds': s['encoderBackpressureMs'] / 1000,
        'frame_loop_seconds': s['frameLoopMs'] / 1000, 'verification_seconds': metrics['verification_seconds'],
        'total_before_upload_seconds': metrics['total_before_upload_seconds'], 'upload_seconds': metrics.get('upload_seconds')},
    'overlap_note': 'Canvas/readback overlap with HTTP transport and NVENC; phase sums are not total wall time.',
    'memory': {'node_peak_MiB': s['nodeRssPeak'] / 1024**2,
        'owned_sampled_peak_MiB': s['ownedWorkingSetPeak'] / 1024**2,
        'first_owned_MiB': memory[0]['ownedMiB'], 'last_owned_MiB': memory[-1]['ownedMiB'],
        'after_30s_OLS_MiB_per_minute': slope, 'quarters': quarters,
        'raw_resource_samples_total': s['resourceSamplesTotal'], 'retained_bounded_samples': len(samples),
        'python_worker_observed_peak_MiB': max((r['peakWorkingSet'] for r in watch), default=0) / 1024**2,
        'python_watch_scope': 'Separate Python parent/disk watcher started partway through rendering; Node/Chrome/encoder history starts at initialization.'},
    'cpu': {'owned_cumulative_core_seconds_lower_bound': sum(cpu.values()),
        'average_owned_logical_cores_lower_bound': sum(cpu.values()) / duration,
        'logical_processors': os.cpu_count(),
        'scope': 'Owned Node/Chrome/FFmpeg CPU counters at retained samples; not whole-machine utilization or final CPU totals.'},
    'gpu': {'scope': 'Whole RTX device including other applications, not per-job VRAM',
        'utilization_percent_min_max': [float(gpu[:, 0].min()), float(gpu[:, 0].max())] if len(gpu) else None,
        'encoder_percent_min_max': [float(gpu[:, 1].min()), float(gpu[:, 1].max())] if len(gpu) else None,
        'VRAM_MiB_min_max': [float(gpu[:, 2].min()), float(gpu[:, 2].max())] if len(gpu) else None},
    'disk': {'worker_scratch_bytes_before_delivery': metrics['disk_bytes'],
        'watch_free_bytes_min': min((r['driveFreeBytes'] for r in watch), default=None),
        'watch_scratch_bytes_max': max((r['scratchBytes'] for r in watch), default=None),
        'no_raw_frame_spool': True},
    'backpressure': {'producer_peak': s['producerPeak'], 'receiver_pending_peak': s['maxPendingFrames'], 'accepted_frames': s['acceptedFrames']},
    'timing': {'global_final_frame': 21600, 'max_cut_start_quantization_seconds': max(fractional_errors),
        'independent_per_cut_ceil_frames_not_used': independent, 'avoided_per_cut_ceil_drift_frames': independent - 21600},
    'audio': {'source_samples': 220107, 'source_sample_rate': 48000, 'source_seconds': 220107 / 48000,
        'output_presentation_samples': 43200000, 'decoded_AAC_samples_including_tail_padding': audio_samples,
        'extra_AAC_decode_padding_samples': extra, 'after_10s_decoded_peak': peak,
        'full_audio_decode_seconds': time.monotonic() - audio_start,
        'sync_offset_samples': receipt['decode']['sync_offset_samples'], 'full_15min_real_dialogue': False},
    'full_video_worker_verification': receipt['decode'], 'pixel_decode': read(OUT / 'long-media-qa.json'),
    'A_timing_probe': probe, 'first_attempt': {'status': 'FAILED_AND_RETRIED',
        'reason': 'Fixed 600-second Runtime.evaluate timeout while frames were still advancing', 'wall_seconds': 608.3666609000065},
    'afterEffectsLaunches': s['afterEffectsLaunches'], 'paidApiCalls': s['paidApiCalls'], 'new_TTS': 0}
(OUT / 'benchmarks.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
assert s['acceptedFrames'] == 21600 and s['producerPeak'] <= 2 and s['maxPendingFrames'] <= 1
print('PASS benchmark/audio/ledger summary', result['render_fps'], 'render fps;', audio_samples, 'decoded audio samples', flush=True)

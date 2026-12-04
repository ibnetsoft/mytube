"""Repeat the exact 007R A bundle, with timers only, in a separate local Worker home."""
from pathlib import Path
import hashlib
import json
import os
import shutil
import sys
import time
import zipfile

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(sys.argv[1]).resolve()
if not OUT.is_relative_to(Path(__file__).resolve().parents[1] / 'output'):
    raise ValueError('Dedicated checkout output scope required')
OUT.mkdir(parents=True, exist_ok=False)
home = OUT / 'worker-home'
os.environ.update(AIRWORKER_PROJECT_ROOT=str(ROOT), AIRWORKER_HOME=str(home),
    AIR_WORKER_SCRATCH_DIR=str(home / 'scratch'), AIR_WORKER_LOG_DIR=str(home / 'logs'),
    AIR_WORKER_TEMP_DIR=str(home / 'temp'), AIR_WORKER_OUTPUT_DIR=str(home / 'output'),
    AIRWORKER_CENTRAL_SERVER_URL='http://127.0.0.1:9', AIR_MOTION_ISOLATED_TEST='1',
    AIR_MOTION_TEST_INPUT_ROOT=str(OUT),
    AIR_MOTION_FFPROBE='C:/Projects/에어스튜디오/LongformGenerator/_dev/vendor/ffprobe/ffprobe.exe')
sys.path.insert(0, str(ROOT / 'worker'))
import air_motion_native as native
import job_store
import render_worker
import upload_adapter

original = ROOT / 'output/air-motion-007r-20261204/final/input-A-blink.zip'
archive = OUT / original.name
shutil.copy2(original, archive)
with zipfile.ZipFile(archive) as z:
    plan = json.loads(z.read('motion-input.json'))['plan']
sha = hashlib.sha256(archive.read_bytes()).hexdigest()
assert sha == hashlib.sha256(original.read_bytes()).hexdigest()
payload = {'contract': 'air_motion_job/v1', 'renderer': 'air_worker_canvas_ffmpeg',
    'project_id': plan['projectId'], 'plan_sha256': plan['planHash'], 'bundle_sha256': sha,
    'bundle': {'local_path': str(archive)}, 'qualification': 'technical_fixture'}
job_id = native.submit(payload)
job = job_store.claim_next_job(['render_air_motion'], os.getpid())
assert job and job['job_id'] == job_id
start = time.monotonic()
render_worker.process_one_job(job, upload_adapter.LocalCopyUploadAdapter(OUT / 'delivered'))
result = job_store.get_job(job_id)
(OUT / 'job-result.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
assert result['status'] == 'COMPLETED', result.get('error_message')
shutil.copy2(result['output_path'], OUT / 'motion007r2-A-timing-probe.mp4')
directory = next((home / 'temp/air-motion').iterdir())
render = json.loads((directory / 'render-result.json').read_text(encoding='utf-8'))
prior = json.loads((ROOT / 'output/air-motion-007r-20261204/final/benchmarks.json').read_text(encoding='utf-8'))[0]
identical = render['stats']['frameHashes'] == prior['render_stats']['frameHashes']
evidence = {'source_bundle': str(original), 'source_bundle_sha256': sha,
    'identical_plan_hash': plan['planHash'] == result['payload']['native_result']['plan_sha256'],
    'sampled_RGBA_identical': identical, 'probe_worker_seconds': time.monotonic() - start,
    'prior': prior, 'probe': render,
    'worker_metrics': json.loads((directory / 'worker-metrics.json').read_text(encoding='utf-8')),
    'qualification': 'same input timing probe; OS load/caches not controlled, not proof of optimization'}
evidence['encoded_mp4_sha256'] = hashlib.sha256(Path(result['output_path']).read_bytes()).hexdigest()
evidence['encoded_mp4_identical_to_prior'] = evidence['encoded_mp4_sha256'] == prior['sha256']
(OUT / 'timing-comparison.json').write_text(json.dumps(evidence, indent=2), encoding='utf-8')
assert identical, 'Timers must not change the sampled rendered frames'
print('PASS exact A input timing repeat; three sampled pre-encode RGBA hashes unchanged', flush=True)

"""Run five authorized local character tests through the existing AIR Worker."""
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
if not OUT.is_relative_to(ROOT / 'output'):
    raise ValueError('Local output scope required')
HOME = OUT / 'worker-home'
os.environ.update(AIRWORKER_PROJECT_ROOT=str(ROOT), AIRWORKER_HOME=str(HOME),
                  AIR_WORKER_SCRATCH_DIR=str(HOME / 'scratch'), AIR_WORKER_LOG_DIR=str(HOME / 'logs'),
                  AIR_WORKER_TEMP_DIR=str(HOME / 'temp'), AIR_WORKER_OUTPUT_DIR=str(HOME / 'output'),
                  AIR_MOTION_ISOLATED_TEST='1', AIRWORKER_CENTRAL_SERVER_URL='http://127.0.0.1:9',
                  AIR_MOTION_TEST_INPUT_ROOT=str(OUT), PYTHONUTF8='1',
                  AIR_MOTION_FFPROBE='C:/Projects/에어스튜디오/LongformGenerator/_dev/vendor/ffprobe/ffprobe.exe')
sys.path.insert(0, str(ROOT / 'worker'))
import job_store
import render_worker
import air_motion_native as native
import upload_adapter


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


files = json.loads((OUT / 'asset-map.json').read_text(encoding='utf-8'))
names = sys.argv[2:] or ['A-blink', 'B-three-poses', 'C-hair', 'D-shoulder', 'E-combined']
for name in names:
    plan = json.loads((OUT / ('plan-' + name + '.json')).read_text(encoding='utf-8'))
    archive = OUT / ('input-' + name + '.zip')
    if not archive.exists():
        assets = [{'id': a['id'], 'sha256': a['sha256'], 'file': 'assets/' + a['id'] + '.png'} for a in plan['assets']]
        manifest = {'contract': 'air_motion_bundle/v1', 'qualification': 'technical_fixture', 'plan': plan,
                    'assets': assets, 'audio': {'file': 'audio/mixed-test.wav', 'sha256': plan['audio']['sha256']},
                    'pcm': {'file': 'audio/mono48k.f32le', 'sha256': plan['audio']['pcm']['sha256']}}
        with zipfile.ZipFile(archive, 'x', compression=zipfile.ZIP_DEFLATED) as target:
            target.writestr('motion-input.json', json.dumps(manifest))
            for asset in assets:
                target.write(files[asset['id']], asset['file'])
            target.write(OUT / 'assets/test-mixed-audio-10s-mono48k.wav', manifest['audio']['file'])
            target.write(OUT / 'assets/test-mixed-audio-10s-mono48k.f32le', manifest['pcm']['file'])
    payload = {'contract': 'air_motion_job/v1', 'renderer': 'air_worker_canvas_ffmpeg',
               'project_id': plan['projectId'], 'plan_sha256': plan['planHash'], 'bundle_sha256': sha(archive),
               'bundle': {'local_path': str(archive)}, 'qualification': 'technical_fixture'}
    job_id = native.submit(payload)
    start = time.monotonic()
    current = job_store.get_job(job_id)
    if current['status'] != job_store.COMPLETED:
        job = job_store.claim_next_job(['render_air_motion'], os.getpid())
        if not job or job['job_id'] != job_id:
            raise RuntimeError('Unexpected local test claim; do not consume another job')
        render_worker.process_one_job(job, upload_adapter.LocalCopyUploadAdapter(OUT / 'delivered'))
    result = job_store.get_job(job_id)
    (OUT / ('job-' + name + '.json')).write_text(json.dumps(result, indent=2), encoding='utf-8')
    print(name, result['status'], round(time.monotonic() - start, 3), result.get('error_message', ''), flush=True)
    if result['status'] != job_store.COMPLETED:
        raise RuntimeError('Native test did not complete; preserve failure evidence')
    destination = OUT / ('motion007r-' + name + '.mp4')
    if destination.exists() and sha(destination) != sha(result['output_path']):
        raise RuntimeError('Do not overwrite an existing different test output')
    shutil.copy2(result['output_path'], destination)

"""Cancel one real isolated native job; verify only its owned children/partial files."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import sys
import threading
import time
import zipfile

import subprocess

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(sys.argv[1]).resolve()
if not OUT.is_relative_to(ROOT / 'output'): raise ValueError('Dedicated output required')
OUT.mkdir(parents=True, exist_ok=False)
home = OUT / 'worker-home'
os.environ.update(AIRWORKER_PROJECT_ROOT=str(ROOT), AIRWORKER_HOME=str(home),
    AIR_WORKER_SCRATCH_DIR=str(home/'scratch'), AIR_WORKER_TEMP_DIR=str(home/'temp'),
    AIR_WORKER_OUTPUT_DIR=str(home/'output'), AIR_WORKER_LOG_DIR=str(home/'logs'),
    AIRWORKER_CENTRAL_SERVER_URL='http://127.0.0.1:9', AIR_MOTION_ISOLATED_TEST='1',
    AIR_MOTION_TEST_INPUT_ROOT=str(OUT),
    AIR_MOTION_FFPROBE='C:/Projects/에어스튜디오/LongformGenerator/_dev/vendor/ffprobe/ffprobe.exe')
sys.path.insert(0, str(ROOT/'worker'))
import air_motion_native as native
import job_store
import render_worker
import upload_adapter

original = ROOT/'output/air-motion-007r-20261204/final/input-A-blink.zip'
original_sha = native.digest(original)
archive = OUT/'input-cancel.zip'
shutil.copy2(original, archive)
with zipfile.ZipFile(archive, 'a') as z:
    z.comment = b'motion007r3b-isolated-cancellation'
    plan = json.loads(z.read('motion-input.json'))['plan']
payload = {'contract':'air_motion_job/v1','renderer':'air_worker_canvas_ffmpeg',
    'project_id':plan['projectId'],'plan_sha256':plan['planHash'],
    'bundle_sha256':native.digest(archive),'bundle':{'local_path':str(archive)},'qualification':'technical_fixture'}
job_id = native.submit(payload)
job = job_store.claim_next_job([native.JOB_TYPE], os.getpid())
assert job and job['job_id'] == job_id
observed, errors, requested = [], [], threading.Event()
done = threading.Event()

def process_snapshot(owned_only=False):
    code = '$items=Get-CimInstance Win32_Process; '
    if owned_only:
        code += '$owned=[Collections.Generic.HashSet[int]]::new(); [void]$owned.Add(' + str(os.getpid()) + '); '
        code += 'do {$changed=$false; foreach($p in $items){if($owned.Contains([int]$p.ParentProcessId) -and $owned.Add([int]$p.ProcessId)){$changed=$true}}} while($changed); '
        code += '$items=$items | Where-Object {$owned.Contains([int]$_.ProcessId) -and $_.ProcessId -ne ' + str(os.getpid()) + '}; '
    code += '@($items | ForEach-Object {@{pid=[int]$_.ProcessId;name=$_.Name;created=$_.CreationDate.ToUniversalTime().ToString("o")}}) | ConvertTo-Json -Compress'
    rows = json.loads(subprocess.check_output(['powershell','-NoProfile','-Command',code],
        text=True,encoding='utf-8',creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)))
    return rows if isinstance(rows,list) else [rows]


def cancel_after_frames():
    try:
        deadline = time.monotonic()+120
        while time.monotonic()<deadline and not done.is_set():
            for log in (home/'temp/air-motion').glob('*/render.log'):
                events = [json.loads(line) for line in log.read_text(encoding='utf-8').splitlines() if line.startswith('{')]
                if any(e.get('frame',0)>=25 for e in events):
                    observed.extend(process_snapshot(owned_only=True))
                    job_store.transition(job_id,job_store.CANCELED,reason='R3B controlled cancellation after actual frames')
                    requested.set()
                    return
            time.sleep(.05)
        raise TimeoutError('No actual frame cancellation point reached')
    except Exception as exc: errors.append(repr(exc))

watcher = threading.Thread(target=cancel_after_frames)
watcher.start()
try:
    render_worker.process_one_job(job,upload_adapter.LocalCopyUploadAdapter(OUT/'delivered'))
finally:
    done.set()
    watcher.join(timeout=125)
result = job_store.get_job(job_id)
assert not watcher.is_alive() and not errors and requested.is_set(), errors
assert result['status'] == job_store.CANCELED and not result['output_path'], result
assert not list(home.glob('temp/air-motion/*/*.partial.mp4'))
assert not list(home.glob('temp/air-motion/*/output.mp4'))
running = {(row['pid'],row['created']) for row in process_snapshot()}
alive = [row for row in observed if (row['pid'],row['created']) in running]
assert not alive, alive
assert native.digest(original)==original_sha
record = {'passed':True,'actual_frame_threshold':25,'job':result,'owned_children':observed,
          'owned_children_alive':alive,'partial_files':[],'original_preserved_sha256':original_sha}
(OUT/'cancel-evidence.json').write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
print('PASS actual native frame cancellation, no completion, partial files or owned children',flush=True)

"""One real existing render Worker attempt against the owned API harness only."""
from pathlib import Path
import json,os,sys,time
import types
from urllib.parse import urlsplit
# Test boundary: never load the workstation's dotenv secrets or use a cloud socket.
dotenv=types.ModuleType('dotenv');dotenv.load_dotenv=lambda *a,**k:False;dotenv.dotenv_values=lambda *a,**k:{}
sys.modules['dotenv']=dotenv
def guard(event,args):
    if event in ('socket.connect','socket.getaddrinfo'):
        address=args[1] if event=='socket.connect' else args[0]
        host=address[0] if isinstance(address,tuple) else address
        if host and str(host).lower() not in ('localhost','::1') and not str(host).startswith('127.'):
            raise PermissionError('Bridge QA forbids external network access')
sys.addaudithook(guard)
assert urlsplit(os.environ['AIRWORKER_CENTRAL_SERVER_URL']).hostname=='127.0.0.1'
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'worker'))
import central_client,job_store,render_worker,upload_adapter
central_client.MAX_RETRIES=1
central_client.BACKOFF_BASE_SECONDS=0
job=render_worker._try_remote_claim()
if not job:raise RuntimeError('Actual central API did not grant a native job')
started=time.monotonic()
render_worker.process_one_job(job,upload_adapter.LocalCopyUploadAdapter(Path(os.environ['AIR_WORKER_OUTPUT_DIR'])/'unused'))
current=job_store.get_job(job['job_id'])
before=current['remote_ack_status']
render_worker._flush_pending_remote_acks()
current=job_store.get_job(job['job_id'])
expected='CANCELED' if os.environ.get('AIR_MOTION_BRIDGE_EXPECT')=='cancel' else 'COMPLETED'
if current['status']!=expected:raise RuntimeError('Unexpected native terminal state '+str({k:current.get(k)for k in ['status','error_code','error_message']}))
proof={k:current.get(k)for k in ['job_id','remote_job_id','status','remote_ack_status','lease_id','lease_expires_at','output_path','error_code']}
proof.update(wall_seconds=time.monotonic()-started,ack_before_flush=before,source='existing render_worker + actual production API contracts in owned isolation')
Path(os.environ['AIRWORKER_HOME'],'attempt-proof.json').write_text(json.dumps(proof,indent=2),encoding='utf-8')
print('PASS actual Worker '+expected)

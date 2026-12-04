"""Loopback-only central protocol harness; no operational queue/DB/credentials."""
from pathlib import Path
import json,os,sys,time,threading,uuid,secrets,socket
from http.server import ThreadingHTTPServer,BaseHTTPRequestHandler
root=Path.cwd();out=root/'output/air-motion-006-20261204';home=out/'central-home'
os.environ.update(AIRWORKER_PROJECT_ROOT=str(root),AIRWORKER_HOME=str(home),AIR_WORKER_SCRATCH_DIR=str(home/'scratch'),AIR_WORKER_LOG_DIR=str(home/'logs'),AIR_WORKER_TEMP_DIR=str(home/'temp'),AIR_WORKER_OUTPUT_DIR=str(home/'output'),AIR_MOTION_ISOLATED_TEST='1',AIRWORKER_CENTRAL_SERVER_URL='http://127.0.0.1:9',AIR_MOTION_TEST_INPUT_ROOT=str(out),AIR_MOTION_FFPROBE='C:/Projects/에어스튜디오/LongformGenerator/_dev/vendor/ffprobe/ffprobe.exe',PYTHONUTF8='1')
sys.path.insert(0,str(root/'worker'));import central_client,job_store,render_worker,air_motion_native,upload_adapter
job_input=json.loads((out/'job-b.json').read_text(encoding='utf-8'));token=secrets.token_urlsafe(32);guard=threading.Lock();remote={'id':str(uuid.uuid5(uuid.NAMESPACE_URL,'motion006-central-b')),'status':'pending','claims':0,'completed_once':0,'events':[],'registered':False};drop=True
class Handler(BaseHTTPRequestHandler):
 def log_message(self,*a):pass
 def send(self,status,value):
  data=json.dumps(value).encode();self.send_response(status);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
 def do_POST(self):
  global drop
  if self.headers.get('Host')!=f'127.0.0.1:{self.server.server_port}'or self.headers.get('Authorization')!='Bearer '+token:return self.send(401,{'error':'unauthorized'})
  body=json.loads(self.rfile.read(int(self.headers.get('Content-Length',0))));path=self.path.replace('/api/internal/worker','/api/worker-central')
  with guard:
   if path.endswith('/register'):remote['registered']=True;return self.send(200,{'worker_id':'isolated'})
   if path.endswith('/claim'):
    cap=body.get('capabilities',{}).get('air_motion',{})
    if remote['status']!='pending'or cap!=air_motion_native.capabilities().get('air_motion')or air_motion_native.JOB_TYPE not in body.get('allowed_job_types',[]):return self.send(200,{'job':None})
    remote.update(status='rendering',lease_id=str(uuid.uuid4()),instance=body['worker_instance_id']);remote['claims']+=1
    return self.send(200,{'job_id':remote['id'],'job_type':air_motion_native.JOB_TYPE,'priority':100,'tenant_id':'local-isolated','payload':{'metadata':{'air_motion':job_input}},'lease_id':remote['lease_id'],'lease_expires_at':time.time()+300,'attempt_number':1})
   if body.get('lease_id')!=remote.get('lease_id')or body.get('worker_instance_id')!=remote.get('instance'):return self.send(409,{'error':'lease_conflict'})
   if path.endswith('/renew'):return self.send(200,{'lease_expires_at':time.time()+300})
   if path.endswith('/progress'):remote['events'].append({'state':body['worker_status'],'phase':body.get('message'),'progress':body['progress']});return self.send(200,{})
   if path.endswith('/complete'):
    receipt=body['result_payload'];assert receipt['contract']=='air_motion_output/v1'and receipt['decode']['passed']is True and receipt['quality_review']['state']=='pending_actual_review'
    if remote['status']!='completed':remote['status']='completed';remote['completed_once']+=1;remote['receipt']=receipt;remote['output_ref']=body['output_ref'];remote['idempotency_key']=self.headers['Idempotency-Key']
    else:assert remote['idempotency_key']==self.headers['Idempotency-Key']and remote['output_ref']==body['output_ref']
    if drop:drop=False;self.connection.shutdown(socket.SHUT_RDWR);self.connection.close();return
    return self.send(200,{'outcome':'completed','http_status':200})
   if path.endswith('/fail'):remote['failure']=body;return self.send(200,{'outcome':'failed','http_status':200})
   return self.send(404,{})
server=ThreadingHTTPServer(('127.0.0.1',0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start();central_client.CENTRAL_SERVER_URL=f'http://127.0.0.1:{server.server_port}';central_client.WORKER_TOKEN=token;central_client.MAX_RETRIES=1;central_client.BACKOFF_BASE_SECONDS=0
try:
 central_client.register(render_worker.WORKER_ID,render_worker.WORKER_INSTANCE_ID,render_worker.SUPPORTED_JOB_TYPES)
 # Old process/token profile cannot claim the new type.
 old=central_client._request('POST','/api/internal/worker/jobs/claim',{'worker_instance_id':'old','allowed_job_types':['render_video']});assert not old.get('job_id')
 claimed=render_worker._try_remote_claim();assert claimed and claimed['source']=='central_server';start=time.monotonic();render_worker.process_one_job(claimed,upload_adapter.LocalCopyUploadAdapter(out/'central-delivered'));current=job_store.get_job(claimed['job_id']);assert current['status']=='COMPLETED',current
 assert current['remote_ack_status']=='pending';assert remote['completed_once']==1
 render_worker._flush_pending_remote_acks();assert job_store.get_job(claimed['job_id'])['remote_ack_status']=='acked';assert remote['completed_once']==1 and remote['claims']==1
 remote['worker_wall_seconds']=time.monotonic()-start;remote['local_job']=job_store.get_job(claimed['job_id']);remote['mode']='isolated loopback central protocol + actual existing AIR Worker; real cloud DB not used';(out/'central-b-evidence.json').write_text(json.dumps(remote,indent=2),encoding='utf-8');print('PASS central register/claim/renew/render/decode/upload/lost completion response/outbox replay, one result')
finally:server.shutdown();server.server_close()

"""Source-bound, cancelable preparation queue. Never claims submitted media jobs."""
from __future__ import annotations
import copy,hashlib,json,os,threading,uuid
from pathlib import Path
import worker_config
from video_toon_preparation import CONTRACT,NeedsRepair,prepare,sha

ROOT=Path(__file__).resolve().parents[1]
class Stale(RuntimeError):pass
class LeaseLost(RuntimeError):pass

def process_one(job_id=None):
    import ae_highlight_worker as ae
    from workflow_roles import PREPARATION,asset_query,belongs
    from ae_scene_preparation import claimable_filter
    from codex_content_runner import CodexStagedContentRunner
    from manga_layer_generation import NativeCodexLayerGenerator
    base,headers=ae._supabase();url=base+'/rest/v1/std_project_assets'
    claimable=claimable_filter().replace('metadata->>state.eq.processing','metadata->>state.in.(processing,prepared)')
    params=asset_query(PREPARATION,{'select':'*','metadata->>kind':'eq.video_toon_preparation','metadata->>enabled':'eq.true','or':claimable,'order':'created_at.asc','limit':1,'and':'(or(metadata->>retry_after.is.null,metadata->>retry_after.lte.'+ae._now()+'))'})
    if job_id:params['id']='eq.'+job_id
    jobs=ae._request('GET',url,headers,params=params).json()
    if not jobs:return False
    job=jobs[0]
    if not belongs(job,PREPARATION):return False
    meta=copy.deepcopy(job['metadata']);lease=uuid.uuid4().hex
    claimed=ae._request('PATCH',url,{**headers,'Prefer':'return=representation'},params={'id':'eq.'+job['id'],'updated_at':'eq.'+job['updated_at'],'metadata->>enabled':'eq.true'},json={'metadata':{**meta,'state':'processing','worker_token':lease,'heartbeat_at':ae._now(),'progress':'연기 준비 원본 확인','error':None},'updated_at':ae._now()}).json()
    if not claimed:return False
    meta=claimed[0]['metadata'];stop=threading.Event();lost=threading.Event();guard=threading.Lock()
    def save(**changes):
        with guard:
            if lost.is_set():raise LeaseLost('자동 준비가 취소되었거나 소유권이 변경됐습니다.')
            value={**meta,**changes,'heartbeat_at':ae._now()}
            rows=ae._request('PATCH',url,{**headers,'Prefer':'return=representation'},params={'id':'eq.'+job['id'],'metadata->>worker_token':'eq.'+lease,'metadata->>enabled':'eq.true'},json={'metadata':value,'updated_at':ae._now()}).json()
            if not rows:lost.set();raise LeaseLost('자동 준비 소유권이 변경됐습니다.')
            meta.update(value)
    def current(allow_adoption=False):
        if lost.is_set():raise LeaseLost('자동 준비가 취소됐습니다.')
        from worker.scene_tool_binding import current as request_current
        if not request_current(meta.get('scene_tool_request'),job['project_id'],job['scene_number'],
            lambda params:ae._request('GET',base+'/rest/v1/std_ai_chat_requests',headers,params=params).json()):
            raise Stale('연기 원화를 요청한 씬 작업이 취소되거나 실행 회차가 변경됐습니다.')
        projects=ae._request('GET',base+'/rest/v1/std_projects',headers,params={'id':'eq.'+job['project_id'],'select':'id,status,submitted_at,updated_at'}).json()
        if not projects or projects[0]['submitted_at'] or projects[0]['status'] in ('approved','completed','paid','canceled','cancelled') or (not allow_adoption and projects[0]['updated_at']!=snapshot['expected_updated_at']):raise Stale('편집·제출 상태가 변경되어 새 원화를 자동 적용하지 않았습니다. 후보와 기존 자산은 보존됩니다.')
        active=ae._request('GET',url,headers,params={'id':'eq.'+job['id'],'select':'id','metadata->>worker_token':'eq.'+lease,'metadata->>enabled':'eq.true'}).json()
        if not active:lost.set();raise LeaseLost('자동 준비가 취소됐습니다.')
    def pulse():
        while not stop.wait(15):
            try:save()
            except Exception:lost.set();return
    heartbeat=threading.Thread(target=pulse,daemon=True);heartbeat.start()
    try:
        raw=meta.get('input_json','');snapshot=json.loads(raw)
        if hashlib.sha256(raw.encode()).hexdigest()!=meta.get('fingerprint') or snapshot.get('contract')!=CONTRACT or snapshot.get('project_id')!=job['project_id']:raise NeedsRepair('원화 자동 준비 입력 검증값이 다릅니다.')
        recovered=meta.get('result',{}).get('status')=='prepared'
        current(recovered);directory=ROOT/'output/codex-local-console/video-toon-preparation'/job['id'];directory.mkdir(parents=True,exist_ok=True)
        runner=CodexStagedContentRunner();runner.cancel_check=current
        generator=NativeCodexLayerGenerator(read_builtin_result=True);generator.cancel_check=current
        def download(a,path):ae._download_gcs_file(ae.GcsRef(a['gcs_bucket'],a['gcs_path']),path)
        def register(metadata,path):
            current()
            if Path(path).stat().st_size>4*1024*1024:raise NeedsRepair('생성 원화가 등록 크기 한도를 초과했습니다. 원본은 보존됩니다.')
            id=str(uuid.uuid5(uuid.UUID(job['id']),metadata['local_key']));checksum=sha(path)
            bucket,key,_=ae._upload_gcs_file(path,f'std-video-toon/{job["project_id"]}/{job["id"]}/{checksum}.png','image/png')
            current();m={k:v for k,v in metadata.items() if k!='local_key'}
            m.update(kind='video_toon_library',sha256=checksum,gcs_bucket=bucket,gcs_path=key,
                preparation={**metadata['preparation'],'job_id':job['id']},review={**metadata['review'],'sha256':checksum,'reviewed_by':meta['owner_id'],'reviewed_at':ae._now()})
            row=dict(id=id,project_id=job['project_id'],asset_type='other',status='uploaded',file_name=metadata['local_key']+'.png',mime_type='image/png',file_size=Path(path).stat().st_size,metadata=m)
            prior=ae._request('GET',url,headers,params={'id':'eq.'+id,'select':'id,metadata'}).json()
            if prior:
                if prior[0]['metadata'].get('sha256')!=checksum:raise NeedsRepair('이전 생성 버전과 파일이 다릅니다. 원본을 덮어쓰지 않았습니다.')
            else:ae._request('POST',url,headers,json=row)
            return id
        result=meta['result'] if recovered else prepare(snapshot,directory,runner,generator,download,register,current,lambda message:save(progress=message))
        (directory/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
        current(recovered)
        if result['status']=='not_required':save(state='not_required',progress='추가 연기 원화 불필요 · '+result['reason'],result=result);return True
        save(state='prepared',progress='검수한 원화와 연기 시각을 웹 구성에 연결',result=result,quality_notes=result['quality_notes'])
        # The web's existing scene validator, archive and project CAS are authoritative.
        from urllib.parse import urlsplit
        import requests
        origin=os.getenv('AIR_WEB_BASE_URL','https://studio.airing.work').rstrip('/');host=urlsplit(origin)
        if origin!='https://studio.airing.work' and not (host.scheme=='http' and host.hostname in ('127.0.0.1','localhost') and not host.username and not host.password and not host.path and not host.query and not host.fragment):raise NeedsRepair('허용된 AIR Studio 웹 주소를 확인하세요.')
        current(True)
        adopted=requests.post(origin+'/api/worker/video-toon-preparation',headers={'Authorization':'Bearer '+(os.getenv('WEBTOON_REVIEW_WORKER_TOKEN') or os.getenv('SUPABASE_SERVICE_ROLE_KEY','')).strip()},json={'job_id':job['id'],'worker_token':lease},timeout=120)
        response=adopted.json()
        if adopted.status_code==409:raise Stale(str(response.get('error','연기 원화 적용 버전이 변경됐습니다.')))
        adopted.raise_for_status()
        (directory/'adoption.json').write_text(json.dumps(response,ensure_ascii=False,indent=2),encoding='utf-8')
        if response.get('applied') is not True:raise Stale('검수 원화의 웹 적용 응답을 확인하지 못했습니다.')
        save(state='applied',progress='연기 원화 검수·자동 연결 완료',applied_updated_at=response['updated_at'],error=None)
    except LeaseLost:pass
    except Exception as error:
        attempts=int(meta.get('attempts',0))+1
        terminal=isinstance(error,(NeedsRepair,FileExistsError,Stale)) or 'safety' in str(error).lower() or 'refus' in str(error).lower()
        state='stale' if isinstance(error,Stale) else 'needs_repair' if terminal else 'failed' if attempts>=3 else 'queued'
        from datetime import datetime,timezone,timedelta
        notes=[]
        if 'directory' in locals():
            for path in sorted(directory.rglob('review.json')):
                notes.append(dict(candidate_sha256=sha(path.parent/'pose.png'),review=json.loads(path.read_text(encoding='utf-8'))))
        try:save(state=state,attempts=attempts,error=str(error)[:1600],quality_notes=notes,progress='원화 자동 준비 · '+('재시도 대기' if state=='queued' else '확인 필요'),retry_after=(datetime.now(timezone.utc)+timedelta(seconds=min(900,60*2**attempts))).isoformat())
        except LeaseLost:pass
    finally:stop.set();heartbeat.join(timeout=2)
    return True

if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser();parser.add_argument('--job-id');args=parser.parse_args()
    print(json.dumps({'worked':process_one(args.job_id)}))

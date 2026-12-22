"""Release only a source-bound, acknowledged cancelled shopping reservation."""
import time,uuid


def reconcile_cancelled_reservation(store,job,record):
    worker=job.get('worker_id');owner=str(record.get('owner_email','')).lower()
    if not worker or not owner:return False
    rows,_=store.request('GET','script_worker_jobs',params={'select':'id,job_record','worker_id':'eq.'+worker,'status':'in.(queued,running)','limit':'1'})
    if not rows or rows[0]['id']==job['id']:return False
    prior=rows[0];source=prior.get('job_record') or {};rid=source.get('ai_chat_request_id');attempt=source.get('ai_chat_attempt')
    if str(source.get('ai_chat_owner','')).lower()!=owner or type(attempt) is not int:return False
    try:
        expected=uuid.uuid5(uuid.UUID(rid),'shopping-plan').hex
    except (ValueError,TypeError,AttributeError):return False
    if prior['id']!=expected:return False
    requests,_=store.request('GET','std_ai_chat_requests',params={'select':'state,attempt,runtime','id':'eq.'+rid,'owner_email':'eq.'+owner,'limit':'1'})
    if not requests:return False
    request=requests[0];task=((request.get('runtime') or {}).get('tasks') or {}).get(rid) or {}
    if request.get('state')!='cancelled' or request.get('attempt')!=attempt or task.get('_execution_stopped') is not True:return False
    bundle=store.get(expected);current=bundle['job']
    if (current.get('ai_chat_request_id')!=rid or current.get('ai_chat_attempt')!=attempt or str(current.get('ai_chat_owner','')).lower()!=owner
            or current.get('worker_id')!=worker or current.get('status') not in ('running','queued') or current.get('sync_conflict') or current.get('sync_status')=='conflict'):return False
    current.update(status='interrupted',stage='취소된 쇼핑 대본 종료 확인 · 부분 결과 보존',updated_at=time.time())
    current['storage_revision']=store.save(bundle)
    return True

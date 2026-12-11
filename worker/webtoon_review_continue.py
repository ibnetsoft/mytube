"""Continue a persisted user-started review run independently of the browser."""
import os
import time

_next_check = 0

def process_one(ae, base, headers):
    global _next_check
    if time.monotonic() < _next_check: return False
    _next_check=time.monotonic()+15
    rows=ae._request('GET',base+'/rest/v1/std_project_assets',headers,params={
        'select':'id,project_id,updated_at,metadata','metadata->>kind':'eq.webtoon_review_run',
        'metadata->>state':'in.(planning,submitting)','metadata->>enabled':'eq.true','order':'created_at.asc','limit':1}).json()
    if not rows: return False
    row=rows[0]
    try:
        import requests
        origin=(os.getenv('AIR_USER_WEB_ORIGIN') or 'https://studio.airing.work').rstrip('/')
        token=(os.getenv('WEBTOON_REVIEW_WORKER_TOKEN') or os.environ['SUPABASE_SERVICE_ROLE_KEY']).strip()
        response=requests.post(origin+'/api/worker/webtoon-review',headers={'Authorization':'Bearer '+token},json={'run_id':row['id']},timeout=125)
        if not response.ok: raise ValueError(str(response.json().get('error') or response.status_code))
        state=response.json()['state']
        return state not in ('planning','submitting')
    except Exception as error:
        # Keep the saved intent and scene files. A later preparation tick retries connectivity.
        ae._request('PATCH',base+'/rest/v1/std_project_assets',headers,params={'id':'eq.'+row['id'],'updated_at':'eq.'+row['updated_at']},json={
            'metadata':{**row['metadata'],'connection_error':'자동 제출 연결 재시도 중: '+str(error)[:500]},'updated_at':ae._now()})
        return False

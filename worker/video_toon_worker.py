"""Scoped video-toon preparation and v1/v2 AE consumer; preserves other queues."""
import argparse
import json
import sys
import time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path[:0]=[str(ROOT),str(ROOT/'worker')]

def pending():
    import worker_config  # Existing workstation credentials/settings; never print them.
    import ae_highlight_worker as ae
    from ae_scene_preparation import claimable_filter
    from worker.workflow_roles import POSTPRODUCTION,asset_query
    base,headers=ae._supabase()
    params=asset_query(POSTPRODUCTION,{'select':'id','metadata->>kind':'eq.motion_automation','metadata->>required_worker_contract':'in.(video_toon/v1,video_toon/v2)','metadata->>enabled':'eq.true','or':claimable_filter(),'order':'created_at.asc','limit':1,'and':'(or(metadata->>retry_after.is.null,metadata->>retry_after.lte.'+ae._now()+'))'})
    return ae._request('GET',base+'/rest/v1/std_project_assets',headers,params=params).json()

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--loop',action='store_true');parser.add_argument('--interval',type=int,default=30);args=parser.parse_args()
    stop=ROOT/'.codex-temp/video-toon-worker.stop';failures=0
    while not stop.exists():
        try:
            from video_toon_preparation_worker import process_one as prepare_one
            if prepare_one():
                failures=0
                if not args.loop:return
                continue
            jobs=pending()
            if not isinstance(jobs,list):raise ValueError('Unexpected scoped queue response')
            if jobs:
                from motion_automation_worker import process_one
                print(json.dumps({'event':'video_toon_job','id':jobs[0]['id']}),flush=True)
                process_one('ae',job_id=jobs[0]['id'])
            elif not args.loop:print(json.dumps({'event':'video_toon_queue_ready','pending':0}),flush=True)
            failures=0
        except Exception as e:
            failures+=1;print(json.dumps({'event':'video_toon_worker_error','error':str(e)[:600]},ensure_ascii=True),flush=True)
            if not args.loop:raise
        if not args.loop:return
        time.sleep(min(300,max(5,args.interval)*2**min(failures,3)))

if __name__=='__main__':main()

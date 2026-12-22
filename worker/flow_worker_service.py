"""Interactive-user entry point; never a SYSTEM/headless browser service."""
from __future__ import annotations
import argparse,os,sys
from pathlib import Path

def load_shopping_storage(store):
    """Use the same four existing GCS settings as the web; never log secrets."""
    keys={
        'sys_api_gcs_bucket_name':'GCS_BUCKET_NAME',
        'sys_api_gcs_project_id':'GCS_PROJECT_ID',
        'sys_api_gcs_client_email':'GCS_CLIENT_EMAIL',
        'sys_api_gcs_private_key':'GCS_PRIVATE_KEY',
    }
    rows,_=store.request('GET','global_settings',params={
        'select':'key,value','key':'in.('+','.join(keys)+')','limit':4})
    for row in rows:
        if row.get('key') in keys and str(row.get('value') or '').strip():
            os.environ[keys[row['key']]]=str(row['value']).strip()

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--project-root',type=Path,default=Path(__file__).resolve().parents[1])
    parser.add_argument('--env-file',type=Path)
    parser.add_argument('--once',action='store_true')
    parser.add_argument('--apparel-only',action='store_true')
    args=parser.parse_args()
    os.environ['AIRWORKER_PROJECT_ROOT']=str(args.project_root.resolve())
    if args.env_file:os.environ['AIR_WORKER_ENV_FILE']=str(args.env_file.resolve())
    from worker.scene_video_prompt_worker import main as consume
    if args.apparel_only:
        import worker_config  # Load the selected server env before querying settings.
        from worker.script_worker_store import ScriptStore
        load_shopping_storage(ScriptStore())
    portrait_stop=None
    if args.apparel_only and not args.once and args.env_file:
        import threading
        from worker.portrait_render_lifecycle import supervise
        portrait_stop=threading.Event()
        threading.Thread(target=supervise,args=(args.project_root,args.env_file,portrait_stop),daemon=True).start()
    sys.argv=['flow-worker','--provider','flow','--script-root',str(args.project_root.resolve()),
        *(['--apparel-only'] if args.apparel_only else []),*([] if args.once else ['--loop'])]
    try:consume()
    finally:
        if portrait_stop is not None:portrait_stop.set()

if __name__=='__main__':main()

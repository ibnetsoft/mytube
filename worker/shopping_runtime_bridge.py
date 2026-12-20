"""Trusted local routing for fresh shopping children; no shared-worker restart."""
import json
import os
from pathlib import Path
import subprocess
import sys


def applies(record):
    receipt=record.get('receipt') or {}
    if record.get('mode')=='script_generate':
        return ((receipt.get('settings') or {}).get('shopping') or {}).get('contract')=='shopping_video_settings/v1'
    if record.get('mode')!='image_generate' or receipt.get('contract')!='ai_chat_image_source/v1' or (record.get('context') or {}).get('shopping_automation') is not True:return False
    from worker.script_worker_store import ScriptStore
    rows,_=ScriptStore().request('GET','std_ai_chat_requests',params={'select':'receipt,mode,state',
        'id':'eq.'+str(receipt.get('source_script_request_id')),'owner_email':'eq.'+record['owner_email'],'limit':'1'})
    row=rows[0] if rows else {}
    return row.get('mode')=='script_generate' and row.get('state')=='completed' and (((row.get('receipt') or {}).get('settings') or {}).get('shopping') or {}).get('contract')=='shopping_video_settings/v1'


def route(file, payload):
    if os.environ.get('AIR_SHOPPING_BRIDGE_ACTIVE')=='1':
        payload['workspace']=str(Path(__file__).resolve().parents[1])
        return False
    config=Path(__file__).resolve().parents[1]/'output/shopping-automation-runtime.json'
    if not config.is_file() or not applies(payload['record']):return False
    target=json.loads(config.read_text(encoding='utf-8'))
    if target.get('contract')!='shopping_runtime_source/v1':raise ValueError('Invalid shopping runtime binding')
    root=Path(target['root']).resolve()
    if root==Path(__file__).resolve().parents[1]:return False
    if not (root/'worker/shopping_automatic.py').is_file() or not (root/'auth-web/lib/stdShoppingSettings.ts').is_file():raise ValueError('Shopping runtime unavailable')
    result=subprocess.run([sys.executable,'-u','-m','worker.unified_server.job',str(Path(file).resolve())],cwd=root,
        env={**os.environ,'AIR_SHOPPING_BRIDGE_ACTIVE':'1','AIRWORKER_PROJECT_ROOT':str(root)},
        creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    if result.returncode:raise RuntimeError('Shopping child stopped: '+str(result.returncode))
    return True

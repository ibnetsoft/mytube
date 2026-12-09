"""Bind a verified local patch handoff to the current worker lease, then register."""
import json
import subprocess
from pathlib import Path
from worker.scene_mouth_patch import digest


def prepare(directory, record, baseline):
    directory=Path(directory).resolve();file=directory/'scene-local-finish-plan.json'
    if not file.is_file():return None
    plan=json.loads(file.read_text(encoding='utf-8-sig'))
    if plan.get('contract')!='scene_local_finish/v1':raise ValueError('Invalid local patch handoff')
    for key,value in {'project_id':record['context']['project_id'],'scene_number':record['context']['scene_number'],
        'direction_revision':record['receipt']['draft_revision'],'source_prior_asset_id':baseline['asset_id'],
        'source_prior_sha256':baseline['sha256']}.items():
        if plan.get(key)!=value:raise ValueError('Local patch binding changed: '+key)
    receipt_file=Path(plan['render_receipt']).resolve()
    if not receipt_file.is_relative_to(directory):raise ValueError('Local patch receipt outside this attempt')
    receipt=json.loads(receipt_file.read_text(encoding='utf-8-sig'));output=Path(receipt['file']).resolve()
    if not output.is_relative_to(directory) or digest(output)!=receipt.get('sha256') or not receipt.get('full_decode_passed'):
        raise ValueError('Unverified local output')
    if receipt.get('clock')!=plan.get('clock') or plan.get('reviewed_sha256')!=receipt['sha256'] or not plan.get('review_notes','').strip():
        raise ValueError('Review the actual local output and fixed clock')
    if plan.get('source_image_sha256')!=(baseline.get('preview') or {}).get('source_image_sha256'):
        raise ValueError('Original scene artwork binding changed')
    if receipt.get('contract')!='scene_mouth_patch/v1':raise ValueError('Unsupported local renderer')
    # Recheck the actual rendering inputs, not a model-written success flag.
    from worker.scene_mouth_patch import load
    render_plan=Path(plan['render_plan']).resolve()
    if not render_plan.is_relative_to(directory) or digest(render_plan)!=receipt.get('plan_file_sha256') or load(render_plan)[3]!=receipt.get('input_sha256'):
        raise ValueError('Local render inputs changed')
    rp=json.loads(render_plan.read_text(encoding='utf-8-sig'))
    if rp['video']['sha256']!=baseline['sha256']:raise ValueError('Local patch used a different baseline')
    plan['owner_email']=record['owner_email'];plan['request']={k:record[k] for k in ['id','attempt','attempt_id','lease_token']}
    plan['scene_source_image_sha256']=baseline.get('_scene_source_sha256')
    frozen=directory/'scene-local-register-plan.json';frozen.write_text(json.dumps(plan,ensure_ascii=False,indent=2),encoding='utf-8')
    receipt={**receipt,'contract':plan['contract'],'plan_file_sha256':digest(frozen)}
    registration=directory/'scene-local-register-receipt.json';registration.write_text(json.dumps(receipt,indent=2),encoding='utf-8')
    return frozen,registration


def finish(directory,record,baseline,web_root):
    prepared=prepare(directory,record,baseline)
    if prepared is None:return None
    plan,receipt=prepared
    subprocess.run(['node',str(Path(__file__).with_name('flow_scene_register.cjs')),str(plan),str(receipt)],cwd=web_root,check=True,timeout=180)
    return json.loads(receipt.read_text(encoding='utf-8'))

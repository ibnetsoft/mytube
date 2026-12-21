"""Bind the actual selected first wearing asset, scoped to this owned script."""
import hashlib
from pathlib import Path
import re
from PIL import Image


def requests_exact_reuse(prompt, first_cut_id):
    return bool(first_cut_id and first_cut_id in prompt and (
        re.search(r'(?:이미지|파일)(?:를|을)?\s*그대로 재사용',prompt)
        or re.search(r'\breuse\b.{0,50}\b(?:same (?:image|file)|byte.identical|without regeneration)\b',prompt,re.I)))


def bind_wearing_source(executor, result, bundle, handoff):
    current=result['shopping_handoff']
    if current.get('shot_role')!='on_model_front':return
    record=executor.record;store=executor.store;owner=record['owner_email'];script=result['script_request_id']
    def read(table,params):
        rows,_=store.request('GET',table,params={**params,'limit':'1'})
        return rows[0] if rows else None
    link=read('std_ai_chat_project_links',{'select':'project_id','source_request_id':'eq.'+script,'owner_email':'eq.'+owner})
    project=(record.get('context') or {}).get('project_id')
    if not link or link['project_id']!=project:raise ValueError('첫 착장과 현재 프로젝트의 소유 연결이 다릅니다.')
    scene=read('std_project_scenes',{'select':'id,metadata,updated_at','project_id':'eq.'+project,'scene_number':'eq.1'})
    meta=(scene or {}).get('metadata') or {};selected=meta.get('ai_chat_image_selection') or {}
    # The initial cut has no wearing asset yet. A versioned repair of that same
    # cut must use its already selected image as an identity reference as well.
    if result['scene_number']==1 and not selected:return
    if meta.get('ai_chat_source_request_id')!=script or not selected.get('asset_id') or meta.get('image_asset_id')!=selected['asset_id']:
        raise ValueError('검수·선택된 첫 착장 이미지가 필요합니다.')
    registered=read('std_ai_chat_image_links',{'select':'asset_id,artifact_id,sha256','request_id':'eq.'+selected['request_id'],
        'attempt':'eq.'+str(selected['attempt']),'owner_email':'eq.'+owner,'project_id':'eq.'+project,'scene_number':'eq.1'})
    first=read('std_ai_chat_requests',{'select':'mode,state,receipt,progress','id':'eq.'+selected['request_id'],'owner_email':'eq.'+owner})
    if not registered or registered['asset_id']!=selected['asset_id'] or registered['sha256']!=selected.get('sha256') or not first or first['mode']!='image_generate' or first['state']!='completed' or first['receipt'].get('source_script_request_id')!=script or first['receipt'].get('source_scene_number')!=1 or first['progress'].get('result',{}).get('sha256')!=selected.get('sha256'):
        raise ValueError('첫 착장의 실제 생성·등록 기록이 다릅니다.')
    asset=read('std_project_assets',{'select':'id,status,asset_type,metadata','id':'eq.'+selected['asset_id'],'project_id':'eq.'+project,'scene_number':'eq.1'})
    m=(asset or {}).get('metadata') or {}
    if not asset or asset['status'] not in ('uploaded','assigned') or asset['asset_type']!='image' or m.get('sha256')!=selected.get('sha256'):
        raise ValueError('첫 착장의 선택 파일·해시가 다릅니다.')
    artifact=read('std_ai_chat_artifacts',{'select':'id,sha256,bucket,object_path','request_id':'eq.'+selected['request_id'],
        'attempt':'eq.'+str(selected['attempt']),'owner_email':'eq.'+owner})
    if not artifact or artifact['id']!=registered.get('artifact_id') or artifact['id']!=first['progress']['result'].get('artifact_id') or artifact['id']!=m.get('ai_chat_artifact_id') or artifact['sha256']!=selected['sha256'] or artifact['bucket']!=m.get('gcs_bucket') or artifact['object_path']!=m.get('gcs_path'):
        raise ValueError('첫 착장의 검증된 저장소 연결이 다릅니다.')
    from worker.cowork_scene_assets import _download_gcs_bytes
    executor.check_cancel()
    raw=_download_gcs_bytes(m['gcs_bucket'],m['gcs_path'])
    sha=hashlib.sha256(raw).hexdigest()
    if sha!=selected['sha256']:raise ValueError('첫 착장 저장소의 실제 파일 해시가 다릅니다.')
    directory=executor.workspace/'output/codex-local-console'/('shopping-wearing-'+script)
    directory.mkdir(parents=True,exist_ok=True);path=directory/(sha+'.png');path.write_bytes(raw)
    with Image.open(path) as image:
        image.load()
        if image.size!=(1080,1920):raise ValueError('첫 착장의 세로 규격이 다릅니다.')
    cuts=bundle['candidate'].get('structure',{}).get('manual_image_prompts',{}).get('cuts',[])
    first_cut=cuts[0]['cut_id'] if cuts else ''
    current['referenced_image_paths']=[str(path.resolve()),*current['referenced_image_paths']]
    current['wearing_source']={'asset_id':asset['id'],'source_scene_id':scene['id'],'source_scene_revision':scene['updated_at'],
        'source_script_request_id':script,'source_request_id':selected['request_id'],'source_attempt':selected['attempt'],
        'source_sha256':sha,'local_file':str(path.resolve()),'model_id':bundle['request']['shopping_asset_plan']['model']['id'],
        'product_fingerprint':bundle['request']['shopping_asset_plan']['product_fingerprint'],
        'review_notes':first['progress']['result'].get('review_notes','')}
    current['exact_wearing_reuse']=(requests_exact_reuse(handoff['image_prompt'],first_cut)
        or requests_exact_reuse(record.get('message',''),first_cut))


def prepare_reuse(executor, source, directory):
    handoff=source.get('shopping_handoff') or {};ref=handoff.get('wearing_source') or {}
    if (executor.record.get('context') or {}).get('shopping_automation') is not True or handoff.get('exact_wearing_reuse') is not True:
        raise ValueError('동일 착장 자산 재사용 범위가 아닙니다.')
    path=Path(ref.get('local_file','')).resolve();root=(executor.workspace/'output/codex-local-console').resolve()
    if not path.is_relative_to(root) or not path.is_file():raise ValueError('검수된 착장 기준 파일이 필요합니다.')
    raw=path.read_bytes();sha=hashlib.sha256(raw).hexdigest()
    if sha!=ref.get('source_sha256') or not ref.get('review_notes'):raise ValueError('착장 기준의 실제 파일·검수 기록이 다릅니다.')
    with Image.open(path) as image:
        image.load();width,height=image.size
        if (width,height)!=(1080,1920):raise ValueError('착장 기준의 세로 규격이 다릅니다.')
    executor.check_cancel();out=directory/'reviewed-wearing-reuse.png';out.write_bytes(raw)
    return out,{'sha256':sha,'width':width,'height':height,'file_size':len(raw),'mime_type':'image/png',
        'generation_tool':'reviewed_asset_reuse','source_reuse':{k:v for k,v in ref.items() if k!='local_file'},
        'review_notes':ref['review_notes']+' · 첫 씬의 실제 검수·선택 자산과 바이트가 동일한 착장 재사용입니다. 새 AI 생성이 아닙니다.'}

"""One bounded scene/neighbor snapshot, with source-SHA media cache."""
import importlib.util
import hashlib
import json
import re
import sys
from pathlib import Path


def scene_fingerprint(scene):
    metadata={k:v for k,v in (scene.get('metadata') or {}).items() if k not in
        ['scene_ae_draft','video_asset_id','video_url','director_visual_preview','scene_video_version_history']}
    return hashlib.sha256(json.dumps({'scene_text':scene.get('scene_text'),'metadata':metadata},sort_keys=True,ensure_ascii=False).encode()).hexdigest()


def stage(store, task, directory, cache_root=None, runtime_root=None, recipes_root=None):
    """Never expand a project payload. Do not turn this snapshot into approval."""
    context=task['context'];number=context['scene_number'];directory=Path(directory)
    numbers=[n for n in (number-1,number,number+1) if n>0]
    rows,_=store.request('GET','std_project_scenes',params={
        'select':'id,scene_number,scene_text,metadata,updated_at',
        'project_id':'eq.'+context['project_id'],'scene_number':'in.('+','.join(map(str,numbers))+')','limit':'3'})
    target=next((s for s in rows if s['scene_number']==number),None)
    if not target or ((target.get('metadata') or {}).get('scene_ae_draft') or {}).get('revision')!=task['receipt']['draft_revision']:
        raise ValueError('씬 지시가 변경되었습니다. 후속 편집을 보존했습니다.')
    meta=target['metadata'];baseline=task.get('_baseline') or {}
    if meta.get('video_asset_id')!=baseline.get('asset_id') or (meta.get('director_visual_preview') or {}).get('sha256')!=baseline.get('sha256'):
        raise ValueError('선택 영상이 변경되었습니다. 기존 수정 기준을 덮어쓰지 않았습니다.')
    directory.mkdir(parents=True,exist_ok=True)
    (directory/'scene-snapshot.json').write_text(json.dumps(rows,ensure_ascii=False),encoding='utf-8')
    compact={'contract':'scene_repair_context/v1','project_id':context['project_id'],'scene_number':number,
        'direction_revision':task['receipt']['draft_revision'],'source_asset_id':baseline.get('asset_id'),
        'source_sha256':baseline.get('sha256'),'source_preview':baseline.get('preview'),
        'scene_source_image_sha256':(meta.get('cowork_image_asset') or {}).get('sha256'),
        'cache_root':str(Path(cache_root or directory/'source-cache').resolve()),
        'scenes':[{'number':s['scene_number'],'scene_text':s.get('scene_text'),
            'direction':((s.get('metadata') or {}).get('scene_ae_draft') or {}).get('direction'),
            'video_asset_id':(s.get('metadata') or {}).get('video_asset_id'),
            'preview':(s.get('metadata') or {}).get('director_visual_preview')} for s in rows],
        'dependencies':{m:importlib.util.find_spec(m) is not None for m in ['cv2','numpy','PIL','imageio_ffmpeg']},
        'dependencies_scope':'worker process; CLI must use the separate workspace runtime below',
        'python_executable':sys.executable,
        'snapshot_file':str((directory/'scene-snapshot.json').resolve()),
        'note':'Current target and adjacent scenes only. Snapshot is not actual media review. Do not install working dependencies again.'}
    runtime=Path(runtime_root or Path(__file__).resolve().parents[1]/'.runtime/scene-repair')
    if (runtime/'runtime.json').is_file():
        descriptor=json.loads((runtime/'runtime.json').read_text(encoding='utf-8'))
        requirements=runtime.parents[1]/'requirements-scene-repair.txt'
        valid=requirements.is_file() and hashlib.sha256(requirements.read_bytes()).hexdigest()==descriptor.get('requirements_sha256')
        if valid and Path(descriptor['python']).is_file():
            compact['python_executable']=descriptor['python'];compact['runtime_ready']=True
            compact['runtime_versions']=descriptor['versions']
    if not compact.get('runtime_ready'):
        compact['runtime_ready']=False;compact['runtime_notice']='Shared workspace runtime not provisioned. Do not install a private copy per scene; operator must run scripts/prepare_scene_repair_runtime.py once.'
    if recipes_root:
        index=Path(recipes_root)/context['project_id']/(str(number)+'.json')
        if index.is_file():
            recipe=json.loads(index.read_text(encoding='utf-8'))
            if (recipe.get('project_id')==context['project_id'] and recipe.get('scene_number')==number
                and recipe.get('video_sha256')==baseline.get('sha256') and recipe.get('scene_fingerprint')==scene_fingerprint(target)):
                from worker.scene_mouth_patch import load
                try:
                    plan,_,_,_=load(recipe['plan_file'])
                    if plan['video']['sha256']==baseline['sha256']:
                        compact['matching_mouth_recipe']={'plan_file':recipe['plan_file'],'note':'Same exact source/video/audio/story bindings. Copy into this attempt, revise only requested geometry, and preview. Never apply coordinates to a different source.'}
                except (OSError,ValueError,KeyError,StopIteration):pass
    path=directory/'scene-repair-context.json';path.write_text(json.dumps(compact,ensure_ascii=False,indent=2),encoding='utf-8')
    return path


def cache_sources(context_file, check_cancel=lambda:None):
    import requests
    from urllib.parse import quote
    from worker.scene_mouth_patch import digest
    from worker.gcs_media_storage import _gcs_credentials
    context_file=Path(context_file).resolve();context=json.loads(context_file.read_text(encoding='utf-8'))
    results=[];credentials=None
    for scene in context['scenes']:
        check_cancel();media=scene.get('preview') or {};sha=media.get('sha256','')
        if not re.fullmatch('[a-f0-9]{64}',sha) or not media.get('gcs_bucket') or not media.get('gcs_path'):continue
        cache=Path(context.get('cache_root') or context_file.parent/'source-cache');cache.mkdir(parents=True,exist_ok=True);output=cache/(sha+'.mp4')
        reused=output.is_file() and digest(output)==sha
        if not reused:
            if credentials is None:credentials,_=_gcs_credentials()
            url='https://storage.googleapis.com/storage/v1/b/'+quote(media['gcs_bucket'],safe='')+'/o/'+quote(media['gcs_path'],safe='')+'?alt=media'
            import uuid
            temp=output.with_suffix('.'+uuid.uuid4().hex+'.partial')
            try:
                size=0
                with requests.get(url,headers={'Authorization':'Bearer '+credentials.token},stream=True,timeout=(10,30)) as response:
                    response.raise_for_status()
                    with temp.open('wb') as file:
                        for block in response.iter_content(1024*1024):
                            check_cancel();size+=len(block)
                            if size>256*1024*1024:raise ValueError('Scene source exceeds compact repair cache limit')
                            file.write(block)
                if digest(temp)!=sha:raise ValueError('Scene source SHA mismatch')
                temp.replace(output)
            finally:temp.unlink(missing_ok=True)
        results.append({'scene_number':scene['number'],'asset_id':scene['video_asset_id'],'sha256':sha,'file':str(output),'reused':reused})
    path=context_file.parent/'scene-repair-sources.json';path.write_text(json.dumps(results,indent=2),encoding='utf-8');return results


if __name__=='__main__':
    import argparse
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('context_file',type=Path);a=p.parse_args()
    print(json.dumps(cache_sources(a.context_file),ensure_ascii=False))

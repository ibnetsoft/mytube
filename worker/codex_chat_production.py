"""Owned child process using the existing local script worker production pipeline.
The supervisor owns this complete Python -> Codex process tree for cancellation.
"""
import hashlib
import json
import os
from pathlib import Path
import socket
import sys
import time
import uuid


def emit(value):
    print(json.dumps(value, ensure_ascii=False), flush=True)


def script(request, root):
    from worker.script_start_request import StartRequest
    from worker.script_worker_store import ScriptStore, StoreRevisionConflict
    from worker.codex_local_workflow import produce
    from worker.script_manual_workflow import digest, state_summary
    settings=request['receipt']['settings']
    if request['receipt'].get('confirmed') is not True:raise ValueError('Settings confirmation required')
    settings={**settings,'mode':'new','settings_confirmed':True,'manual_stages':True,
              'generate_publish_package':False,'generate_bgm_prompt':False,'web_brief':{'ai_chat_request':request['message'],'source':'ai_chat'}}
    from worker.shopping_automatic import settings_for, complete_plans, CONTRACT as SHOPPING
    automatic=(settings.get('shopping') or {}).get('contract')==SHOPPING
    if automatic:settings=settings_for(settings,request['message'],owner=request['owner_email'])
    for key in ('image_layer_scene_start','image_layer_scene_end','character_state_scene_start','character_state_scene_end'):
        if not settings.get(key):settings[key]=None
    parsed=StartRequest.model_validate(settings)
    identity=uuid.uuid5(uuid.UUID(request['id']),'shopping-plan' if automatic else str(request['attempt'])).hex
    directory=root/'output/codex-local-console'/identity
    directory.mkdir(parents=True,exist_ok=True)
    worker=os.getenv('AIR_SCRIPT_WORKER_ID') or hashlib.sha256((socket.gethostname()+str(root)).encode()).hexdigest()[:24]
    store=ScriptStore()
    now=time.time()
    bundle={'job':{'id':identity,'worker_id':worker,'mode':'new','title':parsed.title,'status':'running','stage':'대본 생성 시작',
                   'created_at':now,'updated_at':now,'published':False,'ai_chat_request_id':request['id'],'ai_chat_attempt':request['attempt'],
                   'ai_chat_owner':request['owner_email']},'request':parsed.model_dump(),'source':{},'candidate':{},'references':[]}
    resumed=None
    if automatic and (directory/'candidate.json').is_file() and (directory/'request.json').is_file():
        previous=json.loads((directory/'request.json').read_text(encoding='utf-8'))
        if (previous.get('web_brief') or {}).get('shopping_automation')!=settings['shopping']:raise ValueError('자동 쇼핑쇼츠의 확정 설정이 바뀌었습니다.')
        resumed=json.loads((directory/'candidate.json').read_text(encoding='utf-8'))
        bundle['request']=previous;bundle['candidate']=resumed
    def persist_local():
        for key,name in (('job','job'),('request','request'),('candidate','candidate')):
            target=directory/(name+'.json');temp=target.with_suffix('.tmp')
            temp.write_text(json.dumps(bundle[key],ensure_ascii=False),encoding='utf-8');temp.replace(target)
    def save(stage=None):
        if stage:bundle['job'].update(stage=stage,updated_at=time.time())
        try:
            revision=store.save(bundle);bundle['job']['storage_revision']=revision
        except StoreRevisionConflict as exc:
            from worker.script_store_recovery import preserve_conflict
            bundle['job'].update(sync_status='conflict',sync_error=str(exc),sync_conflict=exc.details)
            if not bundle['job'].get('sync_conflict_snapshot') or exc.remote_row is not None:
                bundle['job']['sync_conflict_snapshot']=preserve_conflict(directory,bundle,exc.remote_row)
            persist_local()
            raise
        persist_local()
        if stage:emit({'type':'production.stage','detail':stage})
    if automatic:
        from worker.shopping_automatic import restore_storage_revision
        from worker.shopping_cancel_recovery import reconcile_cancelled_reservation
        reconcile_cancelled_reservation(store,bundle['job'],request)
        restore_storage_revision(store,bundle,request)
    save('대본워커 · 확정 설정으로 대본 생성')
    try:
        effective=bundle['request'] if resumed else parsed.model_dump()
        candidate=resumed or produce(identity,effective,None,directory,lambda stage:save(stage))
        if automatic:
            def checkpoint_candidate(value):
                bundle['candidate']=value
                bundle['request']=effective
                save('쇼핑쇼츠 · 생성·독립 검토를 마친 기획 단계 저장')
            candidate=complete_plans(candidate,effective,identity,lambda stage:save(stage),checkpoint_candidate)
            bundle['request']=effective
        script_text=candidate.get('action_script') or candidate.get('script')
        if not isinstance(script_text,str) or not script_text.strip():raise ValueError('Generated script is empty')
        if parsed.production_mode == 'flow_all_scenes':
            # The existing delivery RPC reads request_data. Persist the real count
            # only after the confirmed script exists; no sentinel or schema change.
            bundle['request']['required_video_scene_count'] = len(candidate['structure']['scenes'])
        bundle['candidate']=candidate
        # Legacy chat supervisor's source receipt uses this status. Automatic
        # stage approvals are source-bound in the workflow, not a user wait gate.
        bundle['job'].update(status='awaiting_approval',candidate_hash=digest(candidate),manual_workflow=state_summary(candidate['manual_workflow']))
        save('쇼핑쇼츠 대본·제작 지침 저장 완료 · 이미지 제작 연결' if automatic else '대본 초안 저장·검토 완료 · 다음 단계는 별도 요청')
        (directory/'candidate.md').write_text(script_text,encoding='utf-8')
        result={'contract':'ai_chat_script_result/v1','request_id':request['id'],'attempt':request['attempt'],
                'job_id':identity,'script':script_text,'quality_notes':candidate.get('quality_notes',[]),'sha256':hashlib.sha256(script_text.encode()).hexdigest()}
        emit({'type':'production.result','result':result})
    except Exception as exc:
        bundle['job']['status']='failed'
        save('대본 실행 또는 검증 실패 · 같은 요청으로 재시도 가능')
        if automatic:emit({'type':'production.error','detail':str(exc)[:1000] or '쇼핑쇼츠 대본·원본 확인에 실패했습니다.'})
        raise


def main():
    # Windows worker pipes must preserve Korean/Japanese requests and generated text.
    sys.stdin.reconfigure(encoding='utf-8')
    sys.stdout.reconfigure(encoding='utf-8')
    sys.stderr.reconfigure(encoding='utf-8')
    root=Path(__file__).resolve().parents[1]
    sys.path.insert(0,str(root/'worker'))
    from dotenv import load_dotenv
    for path in (root/'.env',root/'.env.local',root/'auth-web/.env.local'):load_dotenv(path,override=False)
    request=json.loads(sys.stdin.read())
    if request.get('mode')!='script_generate':raise ValueError('Unsupported production mode')
    script(request,root)

if __name__=='__main__':main()

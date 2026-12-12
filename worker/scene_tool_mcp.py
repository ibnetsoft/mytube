"""Per-attempt stdio tools for the existing owned scene production executor."""
import argparse
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from worker.scene_tool_orchestrator import SceneOrchestrator, direction_prompt


def release_root(workspace):
    root=Path(workspace).resolve();descriptor=root/'.runtime/scene-tools-release.json'
    if descriptor.is_file():
        value=json.loads(descriptor.read_text(encoding='utf-8'))
        if value.get('contract')!='scene_tool_release/v1':raise ValueError('Invalid scene tool release descriptor')
        code=Path(value['checkout']).resolve()
        revision=subprocess.check_output(['git','-C',str(code),'rev-parse','HEAD'],text=True,timeout=10).strip()
        if revision!=value.get('revision'):raise ValueError('씬 연출 도구의 검증된 코드 버전이 변경됐습니다.')
    else:code=root
    if not (code/'auth-web/lib/stdSceneToolServer.ts').is_file() or not (code/'auth-web/node_modules/typescript').is_dir():
        raise ValueError('씬 도구의 검증된 웹 실행 코드를 연결해야 합니다.')
    return code


def tool_arguments(workspace,execution_file,code_root=None):
    code=Path(code_root or Path(__file__).resolve().parents[1]).resolve()
    return ['-c','mcp_servers.air_scene_tools_v1.command='+json.dumps(Path(sys.executable).as_posix()),
            '-c','mcp_servers.air_scene_tools_v1.args='+json.dumps(['-X','utf8',(code/'worker/scene_tool_mcp.py').as_posix(),
                '--workspace',Path(workspace).resolve().as_posix(),'--code-root',code.as_posix(),'--execution',Path(execution_file).resolve().as_posix()],ensure_ascii=False),
            '-c','mcp_servers.air_scene_tools_v1.startup_timeout_sec=15',
            '-c','mcp_servers.air_scene_tools_v1.tool_timeout_sec=360',
            '-c','mcp_servers.air_scene_tools_v1.enabled_tools='+json.dumps([tool['name'] for tool in TOOLS]),
            *[arg for tool in TOOLS for arg in ('-c','mcp_servers.air_scene_tools_v1.tools.'+tool['name']+'.approval_mode="approve"')]]


def stage(executor,directory):
    directory=Path(directory).resolve();row=executor.record
    code=release_root(executor.workspace)
    file=directory/'scene-tool-execution.private.json'
    file.write_text(json.dumps({'id':row['id'],'worker_id':executor.worker_id,'lease_token':row['lease_token'],'attempt':row['attempt']},ensure_ascii=False),encoding='utf-8')
    (directory/'scene-tool-context.json').write_text(json.dumps({'contract':'scene_tool_orchestration/v1',
        'project_id':row['context']['project_id'],'scene_number':row['context']['scene_number'],
        'source_context':'scene-repair-context.json','instructions':'Call scene_catalog and scene_context to read actual current tools, inputs, clock, source SHA and neighboring scenes. Then submit the structured plan before production.'},ensure_ascii=False),encoding='utf-8')
    executor.task['_scene_tool_plan_file']=str(directory/'scene-tool-plan.json')
    executor.save()
    # Engine workers acquire AE/GPU only while producing a queued job.
    # A director waiting on that queue must not occupy its engine slot.
    executor.queued_scene_tools=True
    return tool_arguments(executor.workspace,file,code),direction_prompt(directory)+'\nAE/Adobe 실행은 scene_run의 기존 렌더 큐로만 제출하라. 이 연출 프로세스에서 Adobe를 직접 실행하지 마라. 엔진 워커가 실제 작업 동안 공유 자원을 소유한다.'


def sync(executor,directory):
    file=Path(directory)/'scene-tool-plan.json'
    if not file.is_file():return
    graph=SceneOrchestrator(directory,lambda *args:None)
    status=graph.status();fingerprint=json.dumps(status,sort_keys=True,ensure_ascii=False)
    if executor.task.get('_scene_tool_progress_hash')==fingerprint:return
    # Model-authored journals cannot rotate the authoritative request receipt.
    rows,_=executor.store.request('GET','std_ai_chat_requests',params={'select':'receipt,attempt,lease_token',
        'id':'eq.'+executor.record['id'],'owner_email':'eq.'+executor.record['owner_email'],'limit':'1'})
    current=rows[0] if rows else {}
    if current.get('attempt')!=executor.record['attempt'] or current.get('lease_token')!=executor.record['lease_token']:
        raise ValueError('복합 연출 작업의 실행 회차가 변경됐습니다.')
    executor.record['receipt']=current['receipt'];executor.task['receipt']=current['receipt']
    executor.task.update(scene_director=status,_scene_tool_progress_hash=fingerprint)
    executor.save()


def cancel_children(executor):
    row=executor.record
    result,_=executor.store.request('POST','rpc/std_scene_tool_cancel',body={
        'p_request':row['id'],'p_worker':executor.worker_id,'p_lease':row['lease_token'],'p_attempt':row['attempt']})
    if not result or not result.get('success'):raise ValueError('복합 연출의 후속 작업 취소를 확인하지 못했습니다.')
    file=Path(executor.task['_scene_tool_plan_file'])
    if file.is_file():
        graph=SceneOrchestrator(file.parent,lambda *args:None);state=graph.read()
        for entry in state['steps'].values():
            if entry['state'] not in ('complete','not_required'):entry.update(state='canceled',detail='소유 채팅 요청 취소 · 기존 완료 자산 보존')
        graph.save(state);executor.task['scene_director']=graph.status()


def schema(properties,required=()):return {'type':'object','properties':properties,'required':list(required),'additionalProperties':False}
TOOLS=[
 {'name':'scene_catalog','description':'Discover the actual 2D toon, AIR Motion, AE, source/pose/layer, camera, face, typography, sound and final review tools, existing effect choices, prerequisites and implementation entrypoints. Native recipes require actual execution, never a fabricated result.','inputSchema':schema({})},
 {'name':'scene_context','description':'Read the exact owner/lease-bound target, previous/next scenes, source asset SHA, saved direction, dialogue, clock and available rendering modes. Target overrides are not accepted.','inputSchema':schema({})},
 {'name':'scene_plan','description':'Save a source-bound dependency graph before production. plan: {contract:"scene_tool_orchestration/v1",revision:scene_context.revision,purpose,incoming,outgoing,decisions:{bubbles,background,acting,camera,shots,depth,lighting,action,sound,transition: {state:"use|omit|prepare|repair",reason}},steps:[{id,tool,depends_on:[],reason,target,verification,frames?:[start,endExclusive],inputs:{}}]}. Include actual source review, all selected preparation dependencies before render, and final actual output review. No effect-count quota.','inputSchema':schema({'plan':{'type':'object'}},['plan'])},
 {'name':'scene_run','description':'Execute one ready planned step through the existing source/version/ownership checked production path. Web inputs: ae_effect {choice:existing effect choice}; ae_draft {bubble_choices?,effect_texts?,whip_pan?}; toon_scene {scene:existing ToonScene}; toon_prepare {direction?}; motion_prepare/render/apply {}; ae_render {}; sfx_generate {prompt,duration_seconds}. Native recipes return their existing implementation and require actual production plus scene_record evidence. Never resubmit a waiting operation.','inputSchema':schema({'step_id':{'type':'string'}},['step_id'])},
 {'name':'scene_poll','description':'Reconcile the exact previously admitted queue job; waiting is not completion. Does not enqueue a second render.','inputSchema':schema({'step_id':{'type':'string'}},['step_id'])},
 {'name':'scene_record','description':'Record a native recipe execution or actual source/final review, after using its real production tools. Evidence {notes, files:[{file:absolutePath,sha256}], actual_frames_reviewed?,actual_audio_reviewed?}. Files must exist with identical bytes. Only actual observation permits review booleans. This is not final media registration or authenticated web playback.','inputSchema':schema({'step_id':{'type':'string'},'evidence':{'type':'object'}},['step_id','evidence'])},
 {'name':'scene_status','description':'Read persisted plan, selected/excluded decisions, each actual tool state and next ready steps. steps_finished is workflow evidence, not media delivery.','inputSchema':schema({})},
 {'name':'scene_fetch','description':'Download this exact completed AE/AIR Motion step output to the current attempt, verifying its producer/request identity and actual bytes SHA before real frame/audio review. Does not approve or apply the result.','inputSchema':schema({'step_id':{'type':'string'}},['step_id'])},
]
for tool in TOOLS:
    tool['annotations']={'readOnlyHint':tool['name'] in ('scene_catalog','scene_context','scene_status'),
        'destructiveHint':False,'idempotentHint':tool['name']!='scene_run','openWorldHint':True}


class SceneTools:
    def __init__(self,workspace,execution,code_root=None):
        self.workspace=Path(workspace).resolve();self.execution=Path(execution).resolve();self.directory=self.execution.parent
        self.code_root=Path(code_root or workspace).resolve()
        if self.execution.name!='scene-tool-execution.private.json':raise ValueError('Invalid execution descriptor')
        self.graph=SceneOrchestrator(self.directory,self.bridge,native=self.native)

    def native(self,tool,args,context):
        from worker.scene_mouth_patch import load,preview,render
        file=Path(args.get('plan_file','')).resolve()
        if not file.is_relative_to(self.directory) or not file.is_file():raise ValueError('입 합성 계획은 현재 실행 폴더에 있어야 합니다.')
        plan=load(file)[0]
        source=(context['scene'].get('metadata') or {}).get('director_visual_preview') or {}
        if plan['video']['sha256']!=source.get('sha256'):raise ValueError('현재 씬의 실제 영상과 입 합성 원본 SHA가 다릅니다.')
        if tool=='mouth_preview':return preview(file)
        if not args.get('review_notes','').strip():raise ValueError('실제 대표 발음·전환 접촉표 검토를 기록하세요.')
        return render(file,args.get('reviewed_preview_sha256',''))

    def bridge(self,action,args):
        execution=json.loads(self.execution.read_text(encoding='utf-8'))
        command=['node',str(self.code_root/'worker/scene_tool_bridge.cjs')]
        result=subprocess.run(command,input=json.dumps({'execution':execution,'action':action,'args':args},ensure_ascii=False),
            cwd=self.code_root,encoding='utf-8',stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=330)
        # Worker libraries may log diagnostics to stdout; only accept the exact
        # final JSON document, never echo environment/diagnostic output.
        try:value=json.loads(result.stdout)
        except ValueError:raise ValueError('씬 도구 실행 응답을 확인하지 못했습니다. 기존 작업 상태를 확인하고 중복 제출하지 마세요.') from None
        if not value.get('ok'):raise ValueError(value.get('error') or '씬 도구 실행 실패')
        return value['value']

    def call(self,name,args):
        if not isinstance(args,dict):raise ValueError('도구 입력은 JSON 객체여야 합니다.')
        if name=='scene_catalog':return self.bridge('catalog',{})
        if name=='scene_context':return self.graph.context()
        if name=='scene_plan':return self.graph.plan(args['plan'])
        if name=='scene_status':self.graph.context();return self.graph.status()
        if name=='scene_run':return self.graph.run(args['step_id'])
        if name=='scene_poll':return self.graph.run(args['step_id'],poll=True)
        if name=='scene_record':return self.graph.record(args['step_id'],args['evidence'])
        if name=='scene_fetch':return self.fetch(args['step_id'])
        raise ValueError('지원하지 않는 씬 도구입니다.')

    def fetch(self,identity):
        from worker.scene_tool_orchestrator import digest
        state,step,entry=self.graph.require_step(identity)
        if entry['state']!='complete':raise ValueError('완료한 렌더 단계만 다운로드할 수 있습니다.')
        ref=self.bridge('media',{'tool':step['tool'],'previous':entry.get('result')})
        import requests
        from urllib.parse import quote
        from worker.gcs_media_storage import _gcs_credentials
        output=self.directory/('render-'+ref['sha256']+'.mp4')
        if output.is_file() and digest(output)==ref['sha256']:return {'file':str(output),'sha256':ref['sha256'],'reused':True}
        # MCP children inherit a reduced environment. Reuse the ordinary
        # worker's local credential loader, without putting secrets in tool
        # arguments, config overrides or model-visible results.
        from worker import worker_config
        worker_config._load_worker_env()
        credentials,_=_gcs_credentials();temporary=output.with_suffix('.partial');size=0
        try:
            url='https://storage.googleapis.com/storage/v1/b/'+quote(ref['gcs_bucket'],safe='')+'/o/'+quote(ref['gcs_path'],safe='')+'?alt=media'
            with requests.get(url,headers={'Authorization':'Bearer '+credentials.token},stream=True,timeout=(10,60)) as response:
                response.raise_for_status()
                with temporary.open('wb') as stream:
                    for block in response.iter_content(1024*1024):
                        size+=len(block)
                        if size>500*1024*1024:raise ValueError('씬 출력이 다운로드 검토 범위를 초과했습니다.')
                        stream.write(block)
            if not size or digest(temporary)!=ref['sha256']:raise ValueError('실제 출력 파일 SHA가 제작 결과와 다릅니다.')
            temporary.replace(output)
            return {'file':str(output),'sha256':ref['sha256'],'bytes':size,'review':'pending_actual_frames_and_audio'}
        finally:temporary.unlink(missing_ok=True)


def serve(workspace,execution,code_root=None):
    tools=SceneTools(workspace,execution,code_root)
    for line in sys.stdin:
        if len(line)>1000000:continue
        try:
            req=json.loads(line);identity=req.get('id');method=req.get('method');params=req.get('params') or {}
            if identity is None:continue
            if method=='initialize':result={'protocolVersion':params.get('protocolVersion','2025-06-18'),'capabilities':{'tools':{}},'serverInfo':{'name':'air_scene_tools','version':'1.0'}}
            elif method=='ping':result={}
            elif method=='tools/list':result={'tools':TOOLS}
            elif method=='tools/call':
                try:
                    value=tools.call(params['name'],params.get('arguments') or {})
                    result={'content':[{'type':'text','text':json.dumps(value,ensure_ascii=False,allow_nan=False)}]}
                except Exception as error:
                    result={'isError':True,'content':[{'type':'text','text':str(error) if isinstance(error,ValueError) else '씬 도구 실행 또는 결과 확인에 실패했습니다. 기존 작업과 파일은 보존됩니다.'}]}
            else:
                print(json.dumps({'jsonrpc':'2.0','id':identity,'error':{'code':-32601,'message':'Method not found'}}),flush=True);continue
            print(json.dumps({'jsonrpc':'2.0','id':identity,'result':result},ensure_ascii=False),flush=True)
        except (ValueError,TypeError,KeyError):continue


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--workspace',required=True);parser.add_argument('--code-root');parser.add_argument('--execution',required=True)
    args=parser.parse_args();serve(args.workspace,args.execution,args.code_root)

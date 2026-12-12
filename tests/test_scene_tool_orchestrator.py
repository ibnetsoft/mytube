import copy
import hashlib
import json
import pytest
from worker.scene_tool_orchestrator import CONTRACT,DECISIONS,SceneOrchestrator,validate_plan
from worker.scene_tool_binding import current


CATALOG={'tools':[
 {'id':'source_review','executor':'native','phase':'prepare','requires':[]},
 {'id':'toon_prepare','executor':'web','phase':'prepare','requires':['source_review']},
 {'id':'ae_effect','executor':'web','phase':'compose','requires':['source_review']},
 {'id':'ae_render','executor':'web','phase':'render','requires':['source_review']},
 {'id':'output_review','executor':'native','phase':'verify','requires':[]}]}


def step(identity,tool,depends=()):return {'id':identity,'tool':tool,'reason':'장면의 정보 공개를 위한 선택','target':'현재 씬의 인물과 실제 소품','verification':'사건 전후 프레임과 원음 대조','depends_on':list(depends),'inputs':{}}
def plan():return {'contract':CONTRACT,'revision':'source-1','purpose':'질문을 받은 인물의 망설임에서 결심으로 전환','incoming':'직전 질문을 이어받음','outgoing':'결심한 행동으로 연결',
 'decisions':{key:{'state':'omit','reason':'이번 씬의 사건에 필요하지 않음'} for key in DECISIONS},
 'steps':[step('review','source_review'),step('draw','toon_prepare',['review']),step('light','ae_effect',['draw']),step('render','ae_render',['light']),step('qa','output_review',['render'])]}


class Bridge:
 def __init__(self):self.calls=[];self.ctx={'revision':'source-1','clock':{'frames':48},'assets':[],'scene':{}};self.wait=True
 def __call__(self,action,args):
  self.calls.append((action,copy.deepcopy(args)))
  if action=='catalog':return CATALOG
  if action=='context':return copy.deepcopy(self.ctx)
  if action=='execute' and args['tool']=='toon_prepare':return {'state':'waiting','result':{'job_id':'real-admission-id'}}
  if action=='poll':
   assert args['previous']['job_id']=='real-admission-id'
   return {'state':'waiting' if self.wait else 'complete','result':args['previous']}
  return {'state':'complete','result':{'saved':True,'sha256':self.ctx['assets'][0]['sha256'] if self.ctx['assets'] else None},'context':copy.deepcopy(self.ctx)}


def reviewed(graph,bridge,tmp_path):
 source=tmp_path/'source.png';source.write_bytes(b'actual fixture source bytes')
 sha=hashlib.sha256(source.read_bytes()).hexdigest();bridge.ctx['assets']=[{'sha256':sha}]
 graph.plan(plan());graph.record('review',{'notes':'실제 기술용 fixture 원본을 확인; 사람 해부학/연기 검수 아님','files':[{'file':str(source),'sha256':sha}]})
 return source,sha


def test_composite_graph_runs_preparation_then_effect_then_render_without_duplicate_admission(tmp_path):
 bridge=Bridge();graph=SceneOrchestrator(tmp_path,bridge);source,sha=reviewed(graph,bridge,tmp_path)
 assert graph.status()['ready']==['draw']
 graph.run('draw')
 with pytest.raises(ValueError,match='선행'):graph.run('light')
 with pytest.raises(ValueError,match='다시 제출'):graph.run('draw')
 graph.run('draw',poll=True);assert graph.status()['ready']==[]
 bridge.wait=False;graph.run('draw',poll=True)
 graph.run('light');graph.run('render')
 assert [args['tool'] for op,args in bridge.calls if op=='execute']==['toon_prepare','ae_effect','ae_render']
 assert graph.status()['ready']==['qa']
 with pytest.raises(ValueError,match='실제 프레임'):graph.record('qa',{'notes':'기술 검사만 수행','files':[{'file':str(source),'sha256':sha}]})
 graph.record('qa',{'notes':'기술용 fixture의 실제 프레임·소리 검토 범위','files':[{'file':str(source),'sha256':sha}],'actual_frames_reviewed':True,'actual_audio_reviewed':True})
 assert graph.status()['state']=='steps_finished'  # never media-delivered
 restored=SceneOrchestrator(tmp_path,bridge)
 assert restored.status()==graph.status()
 assert 'result' not in restored.status()['steps'][0]  # no local paths in web progress


def test_failed_producer_can_be_reconciled_after_operator_recovery_without_resubmission(tmp_path):
 bridge=Bridge();graph=SceneOrchestrator(tmp_path,bridge);reviewed(graph,bridge,tmp_path)
 graph.run('draw');state=graph.read();state['steps']['draw']['state']='failed';graph.save(state)
 bridge.wait=False;assert graph.run('draw',poll=True)['state']=='complete'
 assert len([c for c in bridge.calls if c[0]=='execute' and c[1]['tool']=='toon_prepare'])==1


@pytest.mark.parametrize('mutation',[
 lambda p:p['steps'][1]['depends_on'].append('absent'),
 lambda p:p['steps'][0]['depends_on'].append('render'),
 lambda p:p['steps'][3].update(depends_on=['review']),
 lambda p:p['decisions'].pop('sound'),
 lambda p:p.update(revision='old-source'),
 lambda p:p['steps'].append(copy.deepcopy(p['steps'][0])),
 lambda p:p['steps'][1].update(tool='invented_renderer'),
 lambda p:p['steps'][2].update(frames=[0,49]),
 lambda p:p['steps'][-1].update(depends_on=['review']),
])
def test_invalid_plans_cannot_skip_dependencies_source_or_actual_review(mutation):
 p=plan();mutation(p)
 with pytest.raises(ValueError):validate_plan(p,CATALOG,{'revision':'source-1','clock':{'frames':48}})


def test_review_rejects_stale_sources_unbound_files_and_changed_bytes(tmp_path):
 bridge=Bridge();graph=SceneOrchestrator(tmp_path,bridge);source,sha=reviewed(graph,bridge,tmp_path)
 bridge.ctx['revision']='changed'
 with pytest.raises(ValueError,match='소스가 바뀌'):graph.record('review',{'notes':'검토','files':[{'file':str(source),'sha256':sha}]})
 bridge.ctx['revision']='source-1';source.write_bytes(b'changed pixels')
 with pytest.raises(ValueError,match='SHA'):graph.record('review',{'notes':'검토','files':[{'file':str(source),'sha256':sha}]})
 other=tmp_path/'unrelated.png';other.write_bytes(b'other')
 with pytest.raises(ValueError,match='원본 SHA'):graph.record('review',{'notes':'검토','files':[{'file':str(other),'sha256':hashlib.sha256(other.read_bytes()).hexdigest()}]})


def test_unknown_admission_preserved_for_polling_not_resubmitted(tmp_path):
 bridge=Bridge();graph=SceneOrchestrator(tmp_path,bridge);reviewed(graph,bridge,tmp_path)
 def uncertain(action,args):
  if action=='execute':raise ValueError('HTTP response lost after admission')
  return bridge(action,args)
 graph.bridge=uncertain
 with pytest.raises(ValueError,match='response lost'):graph.run('draw')
 with pytest.raises(ValueError,match='다시 제출'):graph.run('draw')
 assert graph.read()['steps']['draw']['state']=='waiting'


def test_parent_cancellation_or_other_attempt_prevents_child_production():
 binding={'id':'request','attempt':2,'attempt_id':'attempt-2'}
 row={'mode':'scene_edit','state':'working','attempt':2,'attempt_id':'attempt-2','context':{'project_id':'owned','scene_number':18}}
 assert current(binding,'owned',18,lambda args:[row])
 for patch in ({'cancel_requested':True},{'attempt':3},{'attempt_id':'other'},{'state':'completed'},{'context':{'project_id':'other','scene_number':18}}):
  assert not current(binding,'owned',18,lambda args:[{**row,**patch}])
 assert current(None,'owned',18,lambda args:pytest.fail('Legacy jobs must remain unchanged'))


def test_mcp_starts_with_real_tool_schemas_without_exposing_execution_credentials(tmp_path):
 import subprocess,sys
 from pathlib import Path
 private=tmp_path/'scene-tool-execution.private.json';private.write_text(json.dumps({'id':'fixture','lease_token':'never-publish-this'}),encoding='utf-8')
 root=Path(__file__).resolve().parents[1]
 messages=[{'jsonrpc':'2.0','id':1,'method':'initialize','params':{'protocolVersion':'2025-06-18'}},{'jsonrpc':'2.0','id':2,'method':'tools/list'}]
 result=subprocess.run([sys.executable,'-X','utf8',str(root/'worker/scene_tool_mcp.py'),'--workspace',str(root),'--execution',str(private)],input='\n'.join(json.dumps(m) for m in messages)+'\n',capture_output=True,encoding='utf-8',timeout=15,check=True)
 output=[json.loads(line) for line in result.stdout.splitlines()]
 assert output[0]['result']['serverInfo']['name']=='air_scene_tools'
 names={t['name'] for t in output[1]['result']['tools']}
 assert {'scene_catalog','scene_context','scene_plan','scene_run','scene_poll','scene_fetch','scene_record','scene_status'}<=names
 assert 'never-publish-this' not in result.stdout


def test_final_delivery_cannot_use_an_intermediate_render_or_skip_actual_review(tmp_path):
 from worker.codex_chat_result import verify_result
 identity='11111111-1111-4111-a111-111111111111'
 folder=tmp_path/'chat/execution'/identity/'1';folder.mkdir(parents=True)
 file=folder/'scene-tool-plan.json'
 graph={'contract':CONTRACT,'plan':{'final_output':'final','steps':[{'id':'qa','tool':'output_review'}]},'steps':{
  'first':{'state':'complete','result':{'sha256':'a'*64}},'final':{'state':'complete','result':{'sha256':'b'*64}},
  'qa':{'state':'complete','result':{'files':[{'sha256':'a'*64}],'actual_frames_reviewed':True,'actual_audio_reviewed':True}}}}
 file.write_text(json.dumps(graph),encoding='utf-8')
 task={'id':identity,'attempt':1,'_scene_tool_plan_file':str(file)}
 with pytest.raises(ValueError,match='중간 출력'):verify_result(task,{'sha256':'a'*64},tmp_path,output_root=tmp_path)
 graph['steps']['qa']['result']['actual_audio_reviewed']=False;file.write_text(json.dumps(graph),encoding='utf-8')
 with pytest.raises(ValueError,match='화면·청취'):verify_result(task,{'sha256':'a'*64},tmp_path,output_root=tmp_path)


def test_runtime_release_is_pinned_without_restoring_removed_user_workspace_web_files(tmp_path,monkeypatch):
 from worker.scene_tool_mcp import release_root,tool_arguments
 workspace=tmp_path/'user-workspace';code=tmp_path/'reviewed-code';(workspace/'.runtime').mkdir(parents=True)
 (code/'auth-web/lib').mkdir(parents=True);(code/'auth-web/lib/stdSceneToolServer.ts').write_text('// fixture',encoding='utf-8')
 (code/'auth-web/node_modules/typescript').mkdir(parents=True)
 (workspace/'.runtime/scene-tools-release.json').write_text(json.dumps({'contract':'scene_tool_release/v1','checkout':str(code),'revision':'reviewed-sha'}),encoding='utf-8')
 monkeypatch.setattr('subprocess.check_output',lambda *args,**kwargs:'reviewed-sha\n')
 assert release_root(workspace)==code
 arguments=tool_arguments(workspace,tmp_path/'execution.json',code)
 assert '--code-root' in ' '.join(arguments) and (code/'worker/scene_tool_mcp.py').as_posix() in ' '.join(arguments)
 monkeypatch.setattr('subprocess.check_output',lambda *args,**kwargs:'changed-sha\n')
 with pytest.raises(ValueError,match='버전이 변경'):release_root(workspace)


def test_windows_journal_contention_retries_the_atomic_write_without_repeating_a_tool(tmp_path,monkeypatch):
 from pathlib import Path
 original=Path.replace;attempts=[]
 def replace(self,target):
  attempts.append(1)
  if len(attempts)<3:raise PermissionError('synthetic Windows sharing contention')
  return original(self,target)
 monkeypatch.setattr(Path,'replace',replace)
 graph=SceneOrchestrator(tmp_path,Bridge());graph.plan(plan())
 assert len(attempts)==3 and graph.read()['plan']['purpose']==plan()['purpose']


def test_scene_tools_preapproval_is_only_for_the_exact_request_bound_inventory(tmp_path):
 from worker.scene_tool_mcp import tool_arguments,TOOLS
 args=tool_arguments(tmp_path,tmp_path/'scene-tool-execution.private.json',tmp_path)
 values=[args[i+1] for i,value in enumerate(args[:-1]) if value=='-c']
 prefix='mcp_servers.air_scene_tools_v1.'
 allowed=json.loads(next(value.split('=',1)[1] for value in values if value.startswith(prefix+'enabled_tools=')))
 assert allowed==[tool['name'] for tool in TOOLS]
 policies=[value for value in values if '.approval_mode=' in value]
 assert set(policies)=={prefix+'tools.'+name+'.approval_mode="approve"' for name in allowed}
 assert all(value.startswith(prefix) for value in values)
 assert not any(value.startswith(('approval_policy','sandbox','apps.')) for value in values)
 assert all(tool['annotations']['readOnlyHint']==(tool['name'] in ('scene_catalog','scene_context','scene_status')) for tool in TOOLS)


def test_generic_composite_request_is_not_forced_into_legacy_flow_handoff():
 from worker.scene_tool_binding import use_flow_handoff
 assert not use_flow_handoff('복합 연출 도구로 실제 생성·등록·재생',True,True)
 assert use_flow_handoff('Python Flow로 이 씬을 생성해줘',True,True)
 assert use_flow_handoff('기존 영상 생성 작업',True,False)
 assert not use_flow_handoff('Python Flow 영상',False,True)

"""Source-bound scene tool graph. The director chooses; existing tools execute.

No effect count or fixed renderer is imposed. Journals survive CLI restarts;
pending queue admissions are never mistaken for completed media.
"""
import copy
import hashlib
import json
import re
import time
import uuid
from pathlib import Path

CONTRACT = 'scene_tool_orchestration/v1'
DECISIONS = ('bubbles','background','acting','camera','shots','depth','lighting','action','sound','transition')
DONE = {'complete','not_required'}


def digest(file):
    result=hashlib.sha256()
    with Path(file).open('rb') as stream:
        for block in iter(lambda:stream.read(1024*1024),b''):result.update(block)
    return result.hexdigest()


def validate_plan(raw, catalog, context):
    if not isinstance(raw,dict) or raw.get('contract')!=CONTRACT:
        raise ValueError('씬 복합 연출 계획의 계약을 확인하세요.')
    if raw.get('revision')!=context['revision']:
        raise ValueError('원화·대사·씬 편집이 변경됐습니다. 현재 문맥으로 다시 계획하세요.')
    for key in ('purpose','incoming','outgoing'):
        if not isinstance(raw.get(key),str) or not 1<=len(raw[key].strip())<=2000:
            raise ValueError('씬 목적과 앞뒤 인과를 구체적으로 기록하세요: '+key)
    decisions=raw.get('decisions')
    if not isinstance(decisions,dict) or set(decisions)!=set(DECISIONS):
        raise ValueError('말풍선부터 경계 전환까지 10개 판단을 모두 기록하세요.')
    for key,item in decisions.items():
        if not isinstance(item,dict) or item.get('state') not in ('use','omit','prepare','repair') or not isinstance(item.get('reason'),str) or not item['reason'].strip():
            raise ValueError('연출 판단의 상태와 이유를 확인하세요: '+key)
    tools={t['id']:t for t in catalog['tools']}
    steps=raw.get('steps')
    if not isinstance(steps,list) or not 1<=len(steps)<=100:
        raise ValueError('실행할 도구 단계를 1~100개로 기록하세요.')
    by_id={}
    for step in steps:
        if not isinstance(step,dict) or not re.fullmatch(r'[a-z][a-z0-9_-]{0,63}',str(step.get('id',''))) or step['id'] in by_id or step.get('tool') not in tools:
            raise ValueError('도구 단계 ID가 중복되거나 지원하지 않는 도구입니다.')
        for key in ('reason','target','verification'):
            if not isinstance(step.get(key),str) or not 1<=len(step[key].strip())<=2000:
                raise ValueError('단계의 선택 이유·대상·검증 방법이 필요합니다: '+key)
        if not isinstance(step.get('depends_on'),list) or len(set(step['depends_on']))!=len(step['depends_on']) or not all(isinstance(v,str) for v in step['depends_on']):
            raise ValueError('선행 단계 목록을 확인하세요.')
        if not isinstance(step.get('inputs',{}),dict):raise ValueError('도구 입력은 JSON 객체여야 합니다.')
        window=step.get('frames')
        if window is not None:
            frames=context.get('clock',{}).get('frames')
            if not isinstance(window,list) or len(window)!=2 or any(type(v) is not int for v in window) or not 0<=window[0]<window[1] or not frames or window[1]>frames:
                raise ValueError('단계의 프레임 구간이 현재 씬 시계와 다릅니다.')
        by_id[step['id']]=step
    visiting=set();visited=set();ancestors={}
    def visit(identity):
        if identity in visiting:raise ValueError('도구 실행 순서에 순환이 있습니다.')
        if identity not in by_id:raise ValueError('존재하지 않는 선행 단계입니다.')
        if identity in visited:return ancestors[identity]
        visiting.add(identity);upstream=set()
        for parent in by_id[identity]['depends_on']:upstream|={parent}|visit(parent)
        visiting.remove(identity);visited.add(identity);ancestors[identity]=upstream
        needed=set(tools[by_id[identity]['tool']]['requires'])
        if not needed.issubset({by_id[v]['tool'] for v in upstream}):
            raise ValueError('필수 준비·검토 도구가 선행 단계에 없습니다: '+identity)
        return upstream
    for identity in by_id:visit(identity)
    # A render must consume every selected preparation/composition operation.
    # Otherwise a parallel render could freeze sources before preparation ends.
    for step in steps:
        if tools[step['tool']]['phase']=='render':
            required={s['id'] for s in steps if tools[s['tool']]['phase'] in ('prepare','compose') and s['id'] not in ancestors.get(step['id'],set()) and step['id'] not in ancestors.get(s['id'],set())}
            if required:raise ValueError('렌더 전에 선택한 소스·합성 단계를 연결하세요: '+', '.join(sorted(required)))
    if 'output_review' not in {s['tool'] for s in steps}:raise ValueError('최종 출력 검토 단계를 연결하세요.')
    reviews=[s for s in steps if s['tool']=='output_review']
    for s in steps:
        if tools[s['tool']]['phase']=='render' and not any(s['id'] in ancestors[r['id']] for r in reviews):
            raise ValueError('렌더 결과가 최종 출력 검토로 연결되지 않았습니다.')
    renders=[s['id'] for s in steps if tools[s['tool']]['phase']=='render']
    terminal=[identity for identity in renders if not any(identity in ancestors[other] for other in renders if other!=identity)]
    selected=raw.get('final_output') or (terminal[0] if len(terminal)==1 else None)
    if selected not in terminal:raise ValueError('최종 납품할 렌더 단계를 final_output으로 지정하세요.')
    result=copy.deepcopy(raw);result['final_output']=selected;return result


class SceneOrchestrator:
    def __init__(self,directory,bridge,check=lambda:None,native=None):
        self.root=Path(directory).resolve();self.file=self.root/'scene-tool-plan.json'
        self.bridge=bridge;self.check=check;self.native=native;self.root.mkdir(parents=True,exist_ok=True)

    def read(self):
        if not self.file.is_file():return None
        if self.file.stat().st_size>1000000:raise ValueError('씬 연출 실행 기록이 너무 큽니다.')
        return json.loads(self.file.read_text(encoding='utf-8'))

    def save(self,state):
        self.check()
        data=json.dumps(state,ensure_ascii=False,indent=2,allow_nan=False)
        if len(data.encode())>1000000:raise ValueError('씬 연출 실행 기록이 너무 큽니다.')
        temp=self.file.with_suffix('.'+uuid.uuid4().hex+'.tmp');temp.write_text(data,encoding='utf-8')
        # Windows scanners/readers can briefly hold an atomic rename target.
        # Retry only this owned journal write, never the production operation.
        for attempt in range(8):
            self.check()
            try:temp.replace(self.file);break
            except PermissionError:
                if attempt==7:raise
                time.sleep(.025*(attempt+1))

    def context(self):
        self.check();return self.bridge('context',{})

    def plan(self,raw):
        current=self.context();catalog=self.bridge('catalog',{})
        plan=validate_plan(raw,catalog,current)
        prior=self.read()
        if prior:
            if prior['plan']==plan:return self.status()
            if any(v['state'] in ('running','waiting') for v in prior['steps'].values()):
                raise ValueError('실행 중인 도구를 먼저 확인/취소하세요. 원래 작업은 보존됩니다.')
        state={'contract':CONTRACT,'plan':plan,'context':current,'steps':{s['id']:{'state':'pending'} for s in plan['steps']},'history':[]}
        if prior:state['history']=(prior.get('history',[])+[{'plan':prior['plan'],'steps':prior['steps']}])[-4:]
        self.save(state);return self.status()

    def status(self):
        state=self.read()
        if not state:return {'contract':CONTRACT,'state':'unplanned'}
        ready=[s['id'] for s in state['plan']['steps'] if state['steps'][s['id']]['state']=='pending' and all(state['steps'][p]['state'] in DONE for p in s['depends_on'])]
        # This is workflow state only. Existing file/remote/playback verifier
        # remains the sole authority for media completion.
        return {'contract':CONTRACT,'state':'steps_finished' if all(s['state'] in DONE for s in state['steps'].values()) else 'executing',
                'purpose':state['plan']['purpose'],'decisions':state['plan']['decisions'],
                'steps':[{**{k:s[k] for k in ('id','tool','reason','target','verification','depends_on')},
                    'state':state['steps'][s['id']]['state'],'detail':state['steps'][s['id']].get('detail',''),
                    'evidence_count':len((state['steps'][s['id']].get('result') or {}).get('files',[]))} for s in state['plan']['steps']],
                'ready':ready,'revision':state['context']['revision']}

    def require_step(self,identity):
        self.check();state=self.read()
        if not state:raise ValueError('현재 씬의 연출 계획을 먼저 저장하세요.')
        step=next((s for s in state['plan']['steps'] if s['id']==identity),None)
        if not step:raise ValueError('현재 계획의 단계가 아닙니다.')
        if any(state['steps'][p]['state'] not in DONE for p in step['depends_on']):raise ValueError('선행 도구의 실제 완료를 먼저 확인하세요.')
        return state,step,state['steps'][identity]

    def run(self,identity,poll=False):
        state,step,entry=self.require_step(identity)
        if entry['state'] in DONE:return entry
        if entry['state'] in ('running','waiting') and not poll:
            raise ValueError('같은 실행을 다시 제출하지 않습니다. scene_poll로 기존 작업을 확인하세요.')
        if poll and entry['state'] not in ('running','waiting','failed'):raise ValueError('접수된 도구만 확인할 수 있습니다.')
        catalog=self.bridge('catalog',{});tool=next(t for t in catalog['tools'] if t['id']==step['tool'])
        if tool['executor']=='native':
            if poll:raise ValueError('외부 제작은 실제 결과를 scene_record로 연결하세요.')
            if self.native and step['tool'] in ('mouth_preview','mouth_render'):
                if self.context()['revision']!=state['context']['revision']:raise ValueError('국소 입 합성의 현재 소스가 변경됐습니다.')
                if entry['state'] in DONE:return entry
                entry.update(state='running');self.save(state)
                result=self.native(step['tool'],step.get('inputs',{}),state['context'])
                entry.update(state='complete',result=result);self.save(state);return entry
            # Native tool instructions identify the real existing implementation;
            # no fake generator, shell command interpolation or dummy output.
            return {'state':'requires_native_tool','tool':tool,'inputs':step.get('inputs',{}),'verification':step['verification'],
                    'instruction':'현재 실행의 내장/기존 제작 도구로 실제 실행·관찰하고 scene_record에 같은 파일/SHA 근거를 전달하세요. 준비 목록만으로 완료 처리하지 마세요.'}
        if not poll:
            entry.update(state='running');self.save(state)
        self.check()
        try:
            upstream=set()
            def parents(identity):
                for parent in next(s for s in state['plan']['steps'] if s['id']==identity)['depends_on']:
                    if parent not in upstream:upstream.add(parent);parents(parent)
            parents(identity)
            result=self.bridge('poll' if poll else 'execute',{'tool':step['tool'],'inputs':step.get('inputs',{}),'previous':entry.get('result'),
                    'dependencies':[{'tool':s['tool'],'result':state['steps'][s['id']].get('result')} for s in state['plan']['steps'] if s['id'] in upstream],
                    'expected':state['context']['revision'],'operation_id':identity})
            if result.get('state') not in ('complete','waiting','failed','canceled','not_required'):raise ValueError('도구의 실행 결과 상태를 확인하지 못했습니다.')
            entry.update(state=result['state'],result=result.get('result'),detail=result.get('detail',''))
            if result.get('context'):state['context']=result['context']
            self.save(state);return entry
        except Exception as error:
            # Unknown admission is never blindly retried. Poll/recovery must
            # reconcile the existing deterministic queue/fingerprint first.
            entry.update(state='waiting',detail='실행 응답 확인 필요 · 같은 작업 재제출 없이 기존 상태를 확인하세요.')
            self.save(state);raise error

    def record(self,identity,evidence):
        state,step,entry=self.require_step(identity)
        tool=next(t for t in self.bridge('catalog',{})['tools'] if t['id']==step['tool'])
        if tool['executor']!='native':raise ValueError('실행 도구 결과는 해당 도구의 상태 확인으로 검증하세요.')
        current=self.context()
        if current['revision']!=state['context']['revision']:raise ValueError('검토 중 소스가 바뀌었습니다. 새 편집을 보존하고 다시 계획하세요.')
        if not isinstance(evidence,dict) or not isinstance(evidence.get('notes'),str) or not evidence['notes'].strip() or len(evidence['notes'])>4000:
            raise ValueError('실제 관찰과 실행 근거를 기록하세요.')
        files=evidence.get('files')
        if not isinstance(files,list) or not files or len(files)>128:raise ValueError('실제 검토·출력한 파일과 SHA를 연결하세요.')
        for item in files:
            file=Path(item.get('file','')).resolve()
            # Existing approved sources can be read; new outputs must be scoped
            # by their producer's existing source/ownership gate.
            if not file.is_file() or not re.fullmatch('[a-f0-9]{64}',str(item.get('sha256',''))) or digest(file)!=item['sha256']:
                raise ValueError('실제 파일과 검토 SHA가 다릅니다.')
        if step['tool']=='source_review':
            allowed={a.get('sha256') for a in current.get('assets',[])}
            allowed.add((((current.get('scene') or {}).get('metadata') or {}).get('director_visual_preview') or {}).get('sha256'))
            allowed.add((((current.get('scene') or {}).get('metadata') or {}).get('cowork_image_asset') or {}).get('sha256'))
            if not any(allowed) and evidence.get('media_review')=='not_available':allowed.add(current.get('scene_text_sha256'))
            if any(f['sha256'] not in allowed for f in files):raise ValueError('검토 파일이 현재 씬의 실제 원본 SHA에 연결되지 않았습니다.')
        if step['tool']=='output_review' and (evidence.get('actual_frames_reviewed') is not True or evidence.get('actual_audio_reviewed') is not True):
            raise ValueError('최종 실제 프레임과 소리를 확인한 범위를 기록하세요. 기술 검사만으로 합격 처리하지 않습니다.')
        if step['tool']=='output_review':
            allowed=set()
            for s in state['plan']['steps']:
                r=state['steps'][s['id']].get('result') or {}
                if s['tool'] in ('ae_render','motion_render','mouth_render'):
                    allowed.update([r.get('sha256'),(r.get('result') or {}).get('sha256'),(r.get('rendered_output') or {}).get('sha256')])
            if not any(f['sha256'] in allowed for f in files):raise ValueError('검토 파일이 이 계획에서 렌더한 실제 출력 SHA와 다릅니다.')
        entry.update(state='complete',result=copy.deepcopy(evidence));self.save(state);return entry


def direction_prompt(directory):
    return '\n[씬 복합 연출 도구 시스템]\n'+str(Path(directory)/'scene-tool-context.json')+'의 실제 문맥과 현재 지침을 읽고 air_scene_tools_v1을 사용하라. '+\
      'scene_catalog → scene_context → scene_plan → 준비/합성 도구의 scene_run 및 scene_poll → 실제 화면·소리 검토 순서다. '+\
      '가장 효과적인 사건 전달을 위해 필요한 2D 원화/영상툰·AIR Motion·AE·입/눈·패널·효과·음향을 복합 선택하고 이유·제외 이유를 기록한다. '+\
      '효과 개수나 주효과 1개/보조 2개 같은 획일 제한을 적용하지 마라. 모든 도구를 억지로 쓰지도 마라. '+\
      '현재 맡은 국소 수정은 그 범위만 계획하고 확정 대본·녹음·시간·다른 씬을 보존한다. '+\
      'native 도구는 실제 내장/기존 제작 도구를 실행하고 같은 파일 SHA/관찰을 scene_record로 연결한다. 사용할 수 없는 도구나 실패를 완료로 꾸미지 마라. '+\
      '큐에 넣은 단계는 완료될 때까지 기존 job을 확인하며 다음 단계로 건너뛰지 마라. 중단/권한 만료/새 편집이면 재제출하지 않고 실제 상태와 복구 근거를 남긴다. '+\
      '단계의 자체 설정 저장으로 direction_revision이 바뀌면 scene_context가 반환한 최신 버전을 최종 인계/영수증에도 사용한다. '+\
      'steps_finished는 도구 단계 기록 상태일 뿐 납품 완료가 아니다. 기존 결과 등록·선택·인증 재생 검증 계약을 끝까지 수행한다.'

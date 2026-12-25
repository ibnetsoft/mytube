"""User-controlled script -> image prompts -> video prompts -> AE directions.
No delivery, image generation, TTS or render is dispatched from this workflow.
"""
import copy, hashlib, json, os, re, time
from pathlib import Path
from worker.script_worker_store import StoreUnavailable
from worker.wuxia_script_style import DIRECTIVE as WUXIA_STYLE_DIRECTIVE
from worker.elevenlabs_performance import TAGS, validate_manual_tags, manual_performance

CONTRACT = 'script_manual_workflow/v1'
LABELS = ['대본', '이미지 프롬프트', '영상 씬·프롬프트', 'AE 지침', '효과음 프롬프트']

def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()

def write(path, value):
    path = Path(path); path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix('.manual.tmp'); temp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8'); os.replace(temp, path)

def validate(index, value, workflow=None):
    if not isinstance(value, dict) or not isinstance(value.get('quality_notes'), list):
        raise ValueError('결과와 검토 메모 형식을 확인하세요.')
    if index == 4:
        from worker.script_sfx_plan import validate_output
        validate_output(value, workflow)
        return
    key = ['scenes', 'cuts', 'selections', 'directions'][index]
    rows = value.get(key)
    if not isinstance(rows, list) or not 1 <= len(rows) <= 1000:
        raise ValueError('장면별 결과가 필요합니다.')
    def text(v, limit=24000): return isinstance(v, str) and bool(v.strip()) and len(v) <= limit
    idkey = 'scene_id' if index == 0 else 'cut_id'
    ids = [r.get(idkey) for r in rows if isinstance(r, dict)]
    if len(ids) != len(rows) or any(not isinstance(v,str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,80}',v) for v in ids) or len(set(ids)) != len(ids):
        raise ValueError('장면/컷 ID는 중복 없이 유지하세요.')
    if index == 0:
        for r in rows:
            if not text(r.get('title'), 200) or not text(r.get('visual_action')) or not isinstance(r.get('spoken_blocks'), list):
                raise ValueError('씬 제목·화면 상황·나레이션/대사를 구분하세요.')
            for key in ('sfx', 'screen_text'):
                if key in r and (not isinstance(r[key], list) or any(not text(v, 4000) for v in r[key])):
                    raise ValueError('효과음과 화면 글자는 낭독 제외 문자열 목록이어야 합니다.')
            for b in r['spoken_blocks']:
                if not isinstance(b,dict) or b.get('kind') not in ('narration','dialogue') or not text(b.get('text')) or (b['kind']=='dialogue' and not text(b.get('speaker'),100)):
                    raise ValueError('발화 종류, 대사 화자와 내용을 확인하세요.')
        validate_manual_tags(rows, required=value.get('audio_tags_contract') == 'elevenlabs_audio_tags/v1')
    elif index == 1:
        scenes = {r['scene_id'] for r in workflow['stages'][0]['output']['scenes']}
        if {r.get('scene_id') for r in rows} != scenes or any(not text(r.get('image_prompt')) for r in rows):
            raise ValueError('확정된 모든 씬에 이미지 컷과 프롬프트가 필요합니다.')
        order={r['scene_id']:n for n,r in enumerate(workflow['stages'][0]['output']['scenes'])}
        if [order[r['scene_id']] for r in rows]!=sorted(order[r['scene_id']] for r in rows):raise ValueError('이미지 컷은 확정 대본 씬 순서를 유지하세요.')
        if any(not isinstance(r.get('references'),list) or any(not text(x,500) for x in r['references']) for r in rows):
            raise ValueError('필요한 참조 자산을 목록으로 적으세요. 미확보 자산은 명시하세요.')
    else:
        cuts = [r['cut_id'] for r in workflow['stages'][1]['output']['cuts']]
        if ids != cuts: raise ValueError('확정된 이미지 컷 ID와 순서를 유지하세요.')
        for r in rows:
            if index == 2:
                if type(r.get('selected')) is not bool or not text(r.get('reason')) or not isinstance(r.get('video_prompt'),str):
                    raise ValueError('영상 선택 여부와 이유를 확인하세요.')
                if r['selected'] and not text(r['video_prompt']): raise ValueError('선택한 컷에는 영상 프롬프트가 필요합니다.')
            elif not text(r.get('ae_instruction')) or not text(r.get('timing_note')):
                raise ValueError('컷별 AE 지침과 적용 시점이 필요합니다. 효과 없음도 명시하세요.')
    if len(json.dumps(value,ensure_ascii=False)) > 1800000: raise ValueError('한 단계 결과가 너무 큽니다.')

def render_script(output):
    lines=[]
    for n, scene in enumerate(output.get('scenes',[]),1):
        lines += [f"씬 {n}. {scene['title']}", '화면 설명: '+scene['visual_action']]
        for block in scene['spoken_blocks']:
            lines.append(('나레이션' if block['kind']=='narration' else '대사 · '+block['speaker'])+': '+block['text'])
        if not scene['spoken_blocks']: lines.append('무음 장면')
        for v in scene.get('screen_text', []): lines.append('화면 글자 · 낭독 제외: '+v)
        for v in scene.get('sfx', []): lines.append('[SFX: '+v+']')
        lines.append('')
    return '\n'.join(lines)

def package(workflow, request, applied=None):
    first=workflow['stages'][0].get('output') or {'scenes':[]}
    scenes=[]
    for n,r in enumerate(first['scenes'],1):
        spoken='\n'.join(b['text'] for b in r['spoken_blocks'])
        scenes.append({**r,'scene_number':n,'scene_order':n,'scene_text':spoken,'narration':spoken})
    if (request.get('web_brief') or {}).get('content_type')=='shopping_shorts':
        cuts=(workflow['stages'][1].get('output') or {}).get('cuts',[]) if len(workflow['stages'])>1 else []
        selected=(workflow['stages'][2].get('output') or {}).get('selections',[]) if len(workflow['stages'])>2 else []
        directions=(workflow['stages'][3].get('output') or {}).get('directions',[]) if len(workflow['stages'])>3 else []
        from worker.shopping_automatic import validate_shot_scope
        for index in range(min(3,len(workflow['stages']))):
            output=workflow['stages'][index].get('output')
            if output:validate_shot_scope(index,output,request,workflow)
        for scene in scenes:
            cut=next((c for c in cuts if c['scene_id']==scene['scene_id']),None)
            if cut:
                scene['image_prompt']=cut['image_prompt']
                scene['image_source_references']=copy.deepcopy(cut.get('references',[]))
                video=next((s for s in selected if s['cut_id']==cut['cut_id']),None)
                scene['video_prompt']=video['video_prompt'] if video and video.get('selected') else ''
                scene['video_prompt_required']=bool(video and video.get('selected'))
                direction=next((d for d in directions if d['cut_id']==cut['cut_id']),None)
                if direction:scene['ae_instruction']=direction['ae_instruction']
            scene['target_duration']=scene.get('target_duration_seconds')
            scene['metadata']={**(scene.get('metadata') or {}),'timing_basis':'planned_not_recorded'}
    structure={'scenes':scenes,'manual_workflow_contract':CONTRACT}
    from worker.flow_all_scenes import attach_plan
    attach_plan(structure, request)
    from worker.story_animation_guidance import applies as story_animation
    if story_animation(request):structure['characters']=copy.deepcopy(first.get('characters',[]))
    performance = manual_performance(first['scenes'], required=first.get('audio_tags_contract') == 'elevenlabs_audio_tags/v1')
    if performance is not None:
        structure['audio_performance'] = performance
    from worker.script_transition_export import transition_display_plan
    transition_display=transition_display_plan(workflow)
    if transition_display:structure['cut_transition_plan']=transition_display
    if request.get('series_naming'):structure['series_naming']=request['series_naming']
    if workflow.get('voice_cast'):
        from worker.script_voice_cast import attach_voice_cast
        holder={'structure':structure,'manual_workflow':workflow};attach_voice_cast(holder)
    if workflow.get('scene_image_prompts'):structure['scene_image_prompt_drafts']=workflow['scene_image_prompts']
    for i,key in [(1,'manual_image_prompts'),(2,'manual_video_directions'),(3,'manual_ae_directions')]:
        if workflow['stages'][i].get('output'):structure[key]=workflow['stages'][i]['output']
    if len(workflow['stages']) > 4 and workflow['stages'][4].get('output'):
        structure['sfx_generation_plan'] = {**copy.deepcopy(workflow['stages'][4]['output']), 'contract':'elevenlabs_sfx_plan/v1', 'status':workflow['stages'][4]['status']}
    from worker.shorts_production import attach
    from worker.shopping_product_analysis import attach as attach_shopping
    return attach_shopping(attach({'script':render_script(first),'structure':structure,'manual_workflow':workflow,
            'applied_guidelines':applied or [],'remaining':[],
            'completion_scope':'manual_script_and_direction_plans_only'}, request), workflow.get('shopping_product_analysis'))

TASKS = [
 '''Write the requested script only. Return {scenes:[{scene_id,title,visual_action,spoken_blocks:[{kind:narration|dialogue,speaker,text}]}],quality_notes:[]}. Use stable ASCII scene IDs in story order. Optional sfx:[string] and screen_text:[string] are nonspoken. visual_action is a concrete, unspoken account of what the audience sees. Spoken blocks contain only words to be voiced; dialogue needs a named speaker. Silent scenes use an empty spoken_blocks list. Follow confirmed language, genre, era and continuity. Improve story causality, character choices and episode payoff; avoid repetitive injuries, waiting and visible-action narration. Do not generate image prompts, video prompts, AE directions, music, publishing metadata or footage. Do not claim assets exist. There is no downstream automatic step.''',
 '''Use the user-approved script unchanged. Return {cuts:[{cut_id,scene_id,image_prompt,references:[string]}],quality_notes:[]}. Cover every approved scene, in story order, with stable unique ASCII cut IDs. Reuse source-current scene_image_prompt_drafts and their selected reference IDs/paths faithfully; do not replace user-edited prompts. Stale drafts require re-planning against the changed source. Divide into motivated individual full-frame cuts; describe framing, action/contact, characters, anatomy, costume, props and their current states, environment continuity, final 2D style when applicable. references must name required approved asset IDs or explicitly say that an asset is not yet available; do not invent approved assets or claim attachments. Preserve visible identity/prop geometry; no baked text. Follow production guidance and user revisions. No video/AE prompts, actual images, audio, or publication.''',
 '''Use unchanged approved script and image-cut plan. Return {selections:[{cut_id,selected:boolean,reason,video_prompt:string}],quality_notes:[]}, exactly ONE entry for EVERY image cut in the SAME ORDER. Select only narratively motivated motion; all false is valid and no quota applies. A selected video_prompt specifies start/end states, a short 2-3s action, direction/speed/contact timing, continuity, fixed camera or brief motivated move, and unchanged face/costume/props/background plus no dialogue/no narration/no subtitles/no captions/no music/no sound effects/no audio. Unselected prompts may be empty. Do not generate video or AE directions. User can change selection before approval.''',
 '''Use the approved script, image cuts and user-selected video plan unchanged. Return {directions:[{cut_id,ae_instruction,timing_note}],quality_notes:[]}, exactly ONE entry for EVERY image cut in SAME ORDER. Choose only scene-motivated existing effects, or explicitly no effect. Include timing/holds, face/hand/blade/lettering protection, speech/visual anchors, transition, effects strength and duration. No slow/gentle whole-scene zoom. For visible sword/body aura animate only energy throughout visible state, keeping people/blades/text fixed; actual masks require actual artwork review. For impact use motion -> reviewed contact -> optional flash/outward debris/shake. Video-selected cuts preserve their motion and avoid duplicate camera/effects. Final timing requires actual saved voice; do not invent measured timestamps, source reviews or render success. Return PLANS ONLY, not rendering or publishing.'''
]

from worker.script_sfx_plan import TASK as SFX_TASK
TASKS.append(SFX_TASK)
TASKS[0] += ''' Every spoken block MUST also contain audio_tag and audio_tag_reason.
Choose audio_tag from allowed_audio_tags for the actual character intent and delivery.
Use angry for anger, not shouts unless the character actually raises their voice.
Use calm voice for neutral narration; reset delivery for each new speaker or narration block.
audio_tag_reason explains the choice from this line and story context.
Keep tag values unbracketed and separate from text. Never put tags in spoken text,
screen_text, visual_action or character names. Silent scenes keep spoken_blocks empty.
These are vocal directions within script preparation, not audio generation.'''

def generate(index, request, workflow, identity, notify, runner=None):
    if runner is None:
        from worker.codex_content_runner import CodexStagedContentRunner
        runner=CodexStagedContentRunner()
    from worker.shopping_product_analysis import applies as shopping, analyze_product, input_fingerprint, DIRECTIVE, CONTRACT
    if shopping(request):
        from worker.shopping_shorts_plan import provided_details, apply, selection
        from worker.shopping_asset_library import selection_changed
        from worker.public_product_source import public_url, ProductSourceError
        from worker.web_topic_submissions import BriefPreparationError
        try:
            catalog = request['web_brief'].get('commerce_product')
            if catalog:
                from worker.commerce_product_source import input_fingerprint as catalog_fingerprint, analyze_product as analyze_catalog
            url = '' if catalog else public_url(request['web_brief'].get('product_url', ''))
            details = '' if catalog else provided_details(request['web_brief'])
            fingerprint = catalog_fingerprint(catalog) if catalog else input_fingerprint(url, details)
            saved = workflow.get('shopping_product_analysis') or {}
            from worker.shopping_source_video import enabled as source_video_enabled
            new_source_video=source_video_enabled(request)
            expected_selection = selection(request['web_brief'].get('shopping_production'))
            changed_plan = (saved['shopping_video_plan']['selection'] != expected_selection if saved.get('shopping_video_plan')
                            else expected_selection != selection())
            image_count=(request['web_brief'].get('shopping_automation') or {}).get('image_count')
            saved_product_plan=saved.get('shopping_product_visual_plan')
            effective_count=image_count if image_count is not None else len(saved_product_plan['shots']) if saved_product_plan else None
            changed_assets=selection_changed(saved,request['web_brief'].get('shopping_asset_selection')) or (saved.get('shopping_shot_scope') or {}).get('image_count') != effective_count
            if saved.get('contract') != CONTRACT or saved.get('input_fingerprint') != fingerprint or changed_plan or changed_assets or new_source_video and saved.get('source_video_reader')!=1:
                if index != 0:
                    raise ProductSourceError('상품 URL이 바뀌었거나 분석 근거가 없습니다. 대본 단계부터 상품 정보를 확인하세요.')
                workflow['shopping_product_analysis'] = analyze_catalog(catalog, runner, identity, notify,
                    shopping_production=request['web_brief'].get('shopping_production'),
                    shopping_asset_selection=request['web_brief'].get('shopping_asset_selection'), target_seconds=(request.get('shorts_production') or {}).get('target_seconds'), image_count=image_count) if catalog else analyze_product(url, runner, identity, notify,
                    provided_details=details, shopping_production=request['web_brief'].get('shopping_production'),
                    shopping_asset_selection=request['web_brief'].get('shopping_asset_selection'), target_seconds=(request.get('shorts_production') or {}).get('target_seconds'), image_count=image_count,**({'source_video_auto':True} if new_source_video else {}))
                if new_source_video:workflow['shopping_product_analysis']['source_video_reader']=1
            from worker.shopping_automatic import prepare_media
            prepare_media(workflow['shopping_product_analysis'],request,runner,identity)
            from worker.shopping_hooks import prepare as prepare_hook
            from worker.travel_vlog import active as travel_vlog
            if not travel_vlog(request['web_brief'].get('shopping_automation')):
                prepare_hook(workflow['shopping_product_analysis'],request,workflow,index,runner,identity)
            apply(request, workflow['shopping_product_analysis'])
            if request.get('_shopping_reviewed_product_views'):
                from worker.shopping_asset_library import bind_product_views
                bind_product_views(workflow['shopping_product_analysis'],request['_shopping_reviewed_product_views'])
                apply(request,workflow['shopping_product_analysis'])
        except ProductSourceError as exc:
            raise BriefPreparationError(str(exc)) from exc
    from worker.script_worker_guidance import load_production_guidance
    from worker.wuxia_generation_gate import policy
    policy_snapshot=policy()
    context={'execution_policy':policy_snapshot,'confirmed_settings':request,'production_guidance':load_production_guidance(),'wuxia_audiovisual_style':WUXIA_STYLE_DIRECTIVE,
             'approved_previous_steps':[s['output'] for s in workflow['stages'][:index]],
             'approved_guidance':workflow.get('approved_guidance',''),'current_revision':workflow['revision'],'user_notes':workflow.get('feedback',''),'scene_image_prompt_drafts':workflow.get('scene_image_prompts',{}),'recorded_quality_findings':workflow.get('quality_control',{})}
    if shopping(request):
        context['shopping_product_analysis'] = copy.deepcopy(workflow['shopping_product_analysis'])
        from worker.shopping_asset_library import stage_context
        context.update(stage_context(workflow['shopping_product_analysis']))
        media=workflow['shopping_product_analysis'].get('automatic_media')
        if media:context['_local_image_paths']=media['referenced_image_paths']
        current=workflow['stages'][index].get('output') if index<len(workflow['stages']) else None
        if current:
            context['current_step_output']=copy.deepcopy(current)
            context['current_step_source_sha256']=digest(current)
    if index == 0:
        context['allowed_audio_tags'] = list(TAGS)
    from worker.shorts_production import planning, stage_task, validate_script, validate_image_handoff
    shorts_plan = planning(request)
    if shorts_plan: context['shorts_plan'] = shorts_plan
    notify(f'{index+1}/5 {LABELS[index]} 생성 중')
    from worker.generation_validation import validated_stage
    def validate_generated(value):
        validate(index, value, workflow)
        from worker.shopping_automatic import validate_shot_scope
        validate_shot_scope(index,value,request,workflow)
        from worker.flow_all_scenes import validate_stage
        validate_stage(index, value, request)
        if index == 0:
            from worker.story_animation_guidance import validate as validate_story
            validate_story(value, request)
        if index == 1 and shorts_plan: validate_image_handoff(value, workflow)
        if index == 0:
            from worker.shopping_hooks import validate_script as validate_hook_script
            validate_hook_script(value,workflow.get('shopping_product_analysis') or {})
            validate_manual_tags(value['scenes'], required=True)
            if shorts_plan: validate_script(value, request)
    shopping_task = ''
    if shopping(request) and (workflow['shopping_product_analysis'].get('shopping_product_visual_plan') or {}).get('editorial_profile')!='travel_vlog/v1':
        from worker.shopping_shorts_plan import stage_task as shopping_stage_task
        shopping_task = '\n' + DIRECTIVE + shopping_stage_task(workflow['shopping_product_analysis'])
    from worker.story_animation_guidance import applies as story_animation, TASK as STORY_TASK
    if index == 0 and story_animation(request): shopping_task += '\n' + STORY_TASK
    from worker.flow_all_scenes import task_for
    step_task = task_for(index, request, TASKS[index])
    if (request.get('web_brief') or {}).get('shopping_automation'):
        step_task+='\n'+__import__('worker.shopping_automatic',fromlist=['shot_scope_task']).shot_scope_task(request,workflow)
        step_task+='\nAutomatic shopping scope: use the confirmed creative constraints in web_brief. No further user stage approval is expected. For step 5 return zero SFX cues (no music/SFX requested). Do not invent measurements, benefits, reviews, discounts or before/after effects. The output remains a plan until real media generation.'
    value=validated_stage(lambda name,ctx,task:runner._stage('manual-'+identity,name,ctx,task),
        f'manual_{index+1}_{workflow["revision"]}',context,step_task + stage_task(index, request) + shopping_task,validate_generated)
    if index == 0:
        value['audio_tags_contract'] = 'elevenlabs_audio_tags/v1'
    notify(f'{index+1}/5 {LABELS[index]} 결과 검토 중')
    def review_valid(r):
        if type(r.get('passed')) is not bool or not isinstance(r.get('issues'),list) or not isinstance(r.get('evidence'),str) or not r['evidence'].strip() or (r['passed'] and r['issues']):raise ValueError('단계 검토 근거가 필요합니다.')
    review=validated_stage(lambda name,ctx,task:runner._stage('manual-'+identity,name,ctx,task),
        f'manual_{index+1}_{workflow["revision"]}_review',{**context,'result':value},
        'In step 1, check every spoken block has an allowed audio_tag with an intent-grounded audio_tag_reason; keep tags out of text and silent scenes. Independently review THIS step only against the approved inputs and requested scope. Return {passed:boolean,issues:[string],evidence:string}. When shopping_video_plan.hook.state is bound, check the first screen/utterance/frame implement that selected hook and following scenes answer it using its continuation fact IDs. Reject a generic opening, invented result/testimonial or body that does not answer the hook. Check continuity, no invented facts/approved assets, script visual/speech separation and pacing in step 1, including the wuxia_audiovisual_style contract: compare every narration with its same cut and inspect character voice, nonspoken SFX and screen text, full cut coverage and consistent geometry/state in step 2, sparse motivated user-controllable silent video directions in step 3, selective source-safe time-bound AE plans in step 4. Never claim actual artwork, audio or rendered output was reviewed. Record uncertainty truthfully. For step 5 inspect sound prompts against approved source cuts, materials, no human speech/music, cut-relative timing and safe levels; zero cues is valid. Do not generate any later step.',review_valid)
    from worker.wuxia_generation_gate import policy
    value['guidance_applied']={'policy_sha256':policy_snapshot['sha256'],'scope':'planned_content_only'}
    value['review']=review
    if not review['passed']:value['quality_notes'].append({'step_review':review})
    return value

def initial(identity, request, notify, applied=None, runner=None):
    workflow={'contract':CONTRACT,'revision':1,'approved_guidance':request.get('_approved_guidance',''),'stages':[{'name':n,'status':'pending'} for n in LABELS]}
    value=generate(0,request,workflow,identity,notify,runner)
    workflow['stages'][0].update(status='review',output=value,output_hash=digest(value),input_hash=digest([]))
    return package(workflow,request,applied)

def state_summary(workflow):
    return {'contract':CONTRACT,'revision':workflow['revision'],'stages':[{'name':s['name'],'status':s['status']} for s in workflow['stages']]}

def register(app, jobs, token=""):
    from fastapi import HTTPException
    from pydantic import BaseModel, Field
    # Module-level annotations allow FastAPI to resolve the model.
    class ManualAction(BaseModel):
        action: str
        step: int = Field(ge=1,le=5)
        expected_hash: str = Field(min_length=64,max_length=64)
        output: dict | None = None
        feedback: str = Field(default='',max_length=12000)
    globals()['ManualAction']=ManualAction
    def persist(identity, candidate, **fields):
        write(jobs.root/identity/'candidate.json',candidate)
        if jobs.rows[identity].get('sync_status')=='pending':
            # Continue an existing durable local draft during a known outage.
            # Retain the last cloud CAS revision and visible pending-sync status.
            jobs.rows[identity].update(candidate_hash=digest(candidate),manual_workflow=state_summary(candidate['manual_workflow']),updated_at=time.time(),**fields)
            write(jobs.root/identity/'job.json',jobs.rows[identity])
            return
        jobs.update(identity,candidate_hash=digest(candidate),manual_workflow=state_summary(candidate['manual_workflow']),**fields)
        if jobs.store and jobs.rows[identity].get('sync_status')!='synced':jobs.sync(identity,required=True)
    from worker.script_scene_prompts import register as register_scene_prompts
    register_scene_prompts(app,jobs,persist,token)
    from worker.wuxia_generation_gate import register as register_quality_routes
    register_quality_routes(app,jobs,persist)
    def run(identity,index,request,candidate):
        workflow=candidate['manual_workflow']
        try:
            value=generate(index,request,workflow,identity,lambda stage:jobs.update(identity,stage=stage))
            with jobs.lock:
                if index==0:
                    for sid,entry in workflow.get('scene_image_prompts',{}).items():
                        current=next((s for s in value['scenes'] if s['scene_id']==sid),None)
                        if current is None or digest(current)!=entry.get('source_hash'):entry['status']='stale'
                step=workflow['stages'][index];step.update(status='review',output=value,output_hash=digest(value),input_hash=digest([s['approved_hash'] for s in workflow['stages'][:index]]));step.pop('error',None)
                persist(identity,package(workflow,request,candidate.get('applied_guidelines')),status='awaiting_approval',stage=f'{index+1}/5 {LABELS[index]} 검토 대기',error='')
        except Exception as exc:
            with jobs.lock:
                workflow['stages'][index].update(status='failed',error=type(exc).__name__)
                persist(identity,package(workflow,request,candidate.get('applied_guidelines')),status='failed',stage=f'{index+1}/5 {LABELS[index]} 실행 실패 · 해당 단계 재시도 가능',error='실행 결과를 확정하지 않았습니다. 저장된 이전 결과와 검토 메모를 확인하세요.')
        finally:
            with jobs.lock:jobs.inflight.discard(identity)
    @app.post('/api/jobs/{identity}/manual-stage')
    def action(identity:str,body:ManualAction):
        try:
            with jobs.lock:
                bundle=jobs.load(identity);job=bundle['job'];candidate=copy.deepcopy(bundle['candidate']);workflow=candidate.get('manual_workflow')
                if job.get('worker_id')!=jobs.worker_id:raise ValueError('이 작업을 생성한 컴퓨터의 대본워커에서 진행하세요.')
                if not workflow or workflow.get('contract')!=CONTRACT:raise ValueError('단계별 수동 작업이 아닙니다.')
                if job.get('published') or job.get('status') in ('canceled','cancelled'):raise ValueError('종료된 작업은 변경할 수 없습니다.')
                if jobs.busy():raise ValueError('현재 실행 중인 작업이 끝난 뒤 진행하세요.')
                if digest(candidate)!=body.expected_hash:raise ValueError('결과 버전이 변경됐습니다. 다시 열어 확인하세요.')
                # Existing four-step jobs gain an optional fifth stage without rewriting their outputs.
                if len(workflow['stages']) == 4:
                    workflow['stages'].append({'name':LABELS[4], 'status':'pending'})
                index=body.step-1;step=workflow['stages'][index]
                if any(s['status']!='approved' for s in workflow['stages'][:index]):raise ValueError('앞 단계를 먼저 확인·확정하세요.')
                if body.action not in ('save','approve','generate'):raise ValueError('지원하지 않는 작업입니다.')
                if body.action in ('save','approve') and step['status'] not in ('review','approved'):raise ValueError('생성된 최신 결과를 먼저 확인하세요.')
                if body.action=='save':
                    validate(index,body.output,workflow)
                    from worker.flow_all_scenes import validate_stage
                    validate_stage(index,body.output,bundle['request'])
                    if index == 0 and step['output'].get('audio_tags_contract') == 'elevenlabs_audio_tags/v1':
                        validate_manual_tags(body.output['scenes'], required=True)
                        body.output['audio_tags_contract'] = 'elevenlabs_audio_tags/v1'
                    changed=step.get('output')!=body.output
                    if not changed:return {'status':job['status'],'candidate_hash':digest(candidate)}
                    write(jobs.root/identity/'manual-history'/f'{workflow["revision"]}-step-{index+1}.json',step)
                    for scene in body.output.get('scenes',[]):
                        entry=workflow.get('scene_image_prompts',{}).get(scene['scene_id'])
                        if entry and entry.get('source_hash')!=digest(scene):entry['status']='stale'
                    body.output['review']={'status':'user_edited','passed':None,'issues':[],'evidence':'사용자 수정본입니다. 이전 자동 검토는 수정 전 버전에 한정됩니다.'}
                    step.update(status='review',output=body.output,output_hash=digest(body.output));step.pop('approved_hash',None)
                elif body.action=='approve':
                    validate(index,step['output'],workflow)
                    from worker.flow_all_scenes import validate_stage
                    validate_stage(index,step['output'],bundle['request'])
                    if step.get('input_hash')!=digest([s['approved_hash'] for s in workflow['stages'][:index]]):raise ValueError('앞 단계가 변경됐습니다. 이 단계를 다시 생성하세요.')
                    step.update(status='approved',approved_hash=digest(step['output']),approved_at=time.time())
                else:
                    if step.get('output'):
                        write(jobs.root/identity/'manual-history'/f'{workflow["revision"]}-step-{index+1}.json',step)
                    step['status']='running';step.pop('approved_hash',None);workflow['feedback']=body.feedback
                if body.action!='approve':
                    for later in workflow['stages'][index+1:]:
                        later['status']='stale' if later.get('output') else 'pending';later.pop('approved_hash',None)
                workflow['revision']+=1
                result=package(workflow,bundle['request'],candidate.get('applied_guidelines'))
                complete=all(s['status']=='approved' for s in workflow['stages'])
                persist(identity,result,status='running' if body.action=='generate' else 'completed' if complete else 'awaiting_approval',stage=f'{index+1}/5 {LABELS[index]} '+('생성 대기' if body.action=='generate' else '확정 · 다음 단계 수동 시작' if not complete and body.action=='approve' else '수정 저장 · 검토 대기' if body.action=='save' else '확정 · 지침 작성 완료'),error='')
                if body.action=='generate':
                    jobs.inflight.add(identity);jobs.pool.submit(run,identity,index,bundle['request'],result)
                return {'status':jobs.rows[identity]['status'],'candidate_hash':digest(result)}
        except (ValueError,KeyError,TypeError) as exc:raise HTTPException(409,str(exc))
        except StoreUnavailable as exc:
            # A durable reservation failure must never launch a CLI or leave a
            # phantom running row blocking every local job.
            if body.action=='generate' and identity in jobs.rows and identity not in jobs.inflight:
                jobs.rows[identity].update(status='failed',stage='단계 시작 전 Database 저장 지연 · 재동기화 필요')
                write(jobs.root/identity/'job.json',jobs.rows[identity])
            raise HTTPException(502,str(exc))

import {isFlowAllScenes} from './stdFlowAllScenes'
import { freezeGeneratedSfx } from './stdGeneratedSfx'
import { assertSceneEffectTiming, sceneEffectDirectionText, type StdSceneEffectDirection } from './stdSceneEffectChoice'
import { freezePanelSource } from './stdScenePanelSource'
import { legacyAttachedPlate, withWuxiaStateClips, wuxiaClipStates } from './stdWuxiaClips'
import { bindSavedSceneExecution, savedScene, hasSavedSceneExecution } from './stdSavedSceneExecution'
import { freezeAmbientLoops, hasAmbientLoops } from './stdAmbientLoop'
import { isWuxiaMovingtoon, usesStandardSubtitles } from './stdWuxiaPresentation'
import { sceneAeEditingEnabled } from './stdSceneAeEditing'
import { SCENE_MOTIONS, sceneMotionPose, sceneMotionSpeed } from './stdSceneMotion'
import { freezeWuxiaScene, wuxiaStateSource } from './stdWuxiaNative'
import { workerTransitionPlan } from './stdWorkerTransitions'
import { hasWuxiaMouths } from './stdWuxiaMouth'
import scenePurposePolicy from './scenePurposePolicy.json'
import { hasScriptSpeechBubbles, hasAllSceneParallax, freezeParallaxMouth } from './stdSubmittedVideoPostwork'
import { videoDialoguePostworkTargets } from './stdSubmittedVideoPostwork'
import { hasSubmittedVideoPostwork, postworkMotion, originalPostworkVideo, freezeVideoPostwork, freezePreparedStillMouth, postworkDirection, VIDEO_POSTWORK_CONTRACT } from './stdSubmittedVideoPostwork'
import { productionEngineError } from './stdProductionEnginePolicy'
import { recordedMotionSourceReuse } from './stdMotionSourceReuse'
import { createHash, randomUUID } from 'crypto'
import { supabaseAdmin as db } from './supabaseAdmin'
import { motionForProject, motionProductionMethod } from './stdMotionStudio'
import effectcraftSource from './effectcraftSource.json'
import ecSupplementalAssetsContract from './ecSupplementalAssetsContract.json'
import filmcraftSource from './filmcraftSource.json'
import filmcraftNativeContract from './filmcraftNativeContract.json'
import { aeSceneSources, preparedAeScenes } from './stdAeScenePreparation'
import { selectNarrationAsset } from './stdContentIdentity'
import { lipSyncPlan, lipSyncSceneStarts, recordedSceneClockEnd, reviewedLipSyncAssets } from './stdLipSync'
import { storageSourceForAsset } from './stdSceneMedia'
import { backgroundWindow } from './stdAudioMix'
import { sfxNeedsReview, resolveSfxCues } from './stdSfxCues'
import { persistTemplateOverlay, templateOverlayPng } from './stdTemplateOverlayPng'
import { selectedVideoModel } from './stdVideoModelStore'
import { assertPreparationFinished } from './stdWorkflowBoundary'
import { bindSceneDirection, directedScene, firstPendingRecordedSceneDirection } from './stdSceneExecution'
import { horizontalWebtoon, webtoonInputs, readyWebtoonPlan } from './stdHorizontalWebtoon'
import { reviewEnabled, reviewSoundCues } from './stdWebtoonReviewPlan'
import type { SceneRecording } from './stdSceneRecording'
import {toonEnabled,freezeToonScene,silentHandCamera,requireToonAsset,VIDEO_TOON_REVIEW} from './stdVideoToon'
import {materializeToonCards} from './stdVideoToonCards'

export function nativeVideoEligible(asset:any) { const m=asset?.metadata||{};return !['repaired_source_clip','motion_source_repair'].includes(m.kind)&&!m.source_repair&&(['original_speed_no_freeze_no_loop_v1','original_speed_no_freeze_no_loop/v1'].includes(String(m.video_tail_policy||m.tail_policy))||!/(hold|freeze|loop)/i.test(String(m.video_tail_policy||m.tail_policy||''))) }

function requiresRecordedDirectionRender(project:any) {
    return motionProductionMethod(project)==='ae' && firstPendingRecordedSceneDirection(project)!==null
}

export function motionAutomationEnabled(project:any,scenes:any[]=[]) { const m=motionForProject(project);return Boolean(m?.enabled && m.automation)||scenes.some(s=>s.metadata?.scene_panel_composition)||hasScriptSpeechBubbles(project)||hasSavedSceneExecution(project)||isWuxiaMovingtoon(project)||hasAmbientLoops(project)||hasWuxiaMouths(project)||requiresRecordedDirectionRender(project) }
export function registerMotionAutomation(project:any,scenes:any[],assets:any[],userId:string,resubmission=false,chatRun?:{id:string;lease:string}) {
    return buildMotionAutomation(project,scenes,assets,userId,resubmission,undefined,undefined,undefined,chatRun)
}

export function freezeMotionCuts(project:any,scenes:any[],assets:any[],sceneScope: ReadonlySet<number>, recording?: SceneRecording, nativePsd?: ReadonlyMap<number,{id:string;sha256:string}>) {
    return buildMotionAutomation(project,scenes,assets,'',false,sceneScope,recording,nativePsd)
}

async function buildMotionAutomation(project:any,scenes:any[],assets:any[],userId:string,resubmission:boolean,sceneScope?: ReadonlySet<number>,recording?:SceneRecording,nativePsd?:ReadonlyMap<number,{id:string;sha256:string}>,chatRun?:{id:string;lease:string}) {
    const toonNumbers=new Set<number>(toonEnabled(project)?Object.keys(project.project_payload.render_settings.video_toon.scenes).map(Number):[])
    const preparingToon=assets.find(a=>a.metadata?.kind==='video_toon_preparation'&&a.metadata.enabled&&['queued','processing','prepared'].includes(a.metadata.state)&&toonNumbers.has(Number(a.scene_number))&&(!sceneScope||sceneScope.has(Number(a.scene_number))))
    if(preparingToon)throw Error(`${preparingToon.scene_number}씬 연기 원화를 준비하고 있습니다. 검수한 원화가 구성에 연결되면 제출할 수 있습니다.`)
    const panelNumbers = new Set<number>(scenes.filter(s=>s.metadata?.scene_panel_composition).map(s=>Number(s.scene_number)))
    project=withWuxiaStateClips(project,assets)
    if(!reviewEnabled(project)&&!sceneScope&&project.project_payload?.wuxia_state_clip_issues?.length)throw new Error(project.project_payload.wuxia_state_clip_issues.join(' '))
    // A scene-only request uses the AE editor independently of the full project's renderer.
    const ordinarySceneEdit=Boolean(sceneScope) && !isWuxiaMovingtoon(project) && sceneAeEditingEnabled(project)
    const engineError=!ordinarySceneEdit && productionEngineError(project)
    if(engineError)throw new Error(engineError)
    const allParallax=!reviewEnabled(project) && !ordinarySceneEdit && hasAllSceneParallax(project)
    const videoPostwork=!reviewEnabled(project) && !ordinarySceneEdit && hasSubmittedVideoPostwork(project,scenes,assets)
    const postworkNumbers=new Set(videoPostwork?assets.filter(a=>originalPostworkVideo(a)&&Number(a.scene_number)>=1&&Number(a.scene_number)<=18).map(a=>Number(a.scene_number)):[])
    if(!sceneScope)assertPreparationFinished(assets.filter(a=>!postworkNumbers.has(Number(a.scene_number))&&!panelNumbers.has(Number(a.scene_number))&&!toonNumbers.has(Number(a.scene_number))))
    const savedMotion=motionForProject(project)
    const needsAutomaticDraft=(requiresRecordedDirectionRender(project)||panelNumbers.size>0)&&!(savedMotion?.enabled&&savedMotion.automation)
    const motion=reviewEnabled(project)?savedMotion!:ordinarySceneEdit||videoPostwork||allParallax||hasScriptSpeechBubbles(project)||hasSavedSceneExecution(project)||isWuxiaMovingtoon(project)||hasAmbientLoops(project)||hasWuxiaMouths(project)||needsAutomaticDraft?postworkMotion(project):savedMotion!
    if(allParallax)motion.edit_mode=undefined
    const horizontal=!ordinarySceneEdit&&!allParallax&&horizontalWebtoon(project)
    const horizontalInputs=horizontal?webtoonInputs(project,scenes,assets):[]
    const effectcraft=!ordinarySceneEdit&&motionProductionMethod(project)==='effectcraft'
    const filmcraft=!ordinarySceneEdit&&motionProductionMethod(project)==='filmcraft'
    if(toonNumbers.size&&(horizontal||effectcraft||filmcraft||motion.automation?.mode!=='ae_only'))throw Error('영상툰 구성은 After Effects와 기본 최종 조립으로 제작합니다. 영상툰 설정을 다시 저장하세요.')
    const useAePlaybook=isWuxiaMovingtoon(project)&&!effectcraft&&!filmcraft&&!horizontal
    const attachedClipScenes=new Set<number>(useAePlaybook?wuxiaClipStates(project)
        .filter(s=>project.project_payload?.wuxia_state_clips?.[s.asset_id]).map(s=>s.scene_number):[])
    const structure=project.project_payload?.structure||{}
    const workerTransitions=workerTransitionPlan(project)?.transitions||[]
    if((effectcraft||filmcraft)&&motion.web)throw new Error('브라우저 전용 타임라인·삽입 설정은 선택한 로컬 렌더러로 자동 변환하지 않습니다. 해당 설정은 브라우저 제작 방식에서 사용해 주세요.')
    if(!motion?.enabled || !motion.automation)throw new Error('자동 제작 모드를 선택해 주세요.')
    if(recording && !sceneScope) throw Error('씬 저장 음성은 씬 편집 범위에서만 사용할 수 있습니다.')
    if(recording && sceneScope)lipSyncPlan(project,scenes,assets,true,{recording,scope:sceneScope})
    const recordedTail=isFlowAllScenes(project)||Boolean(sceneScope)||project.project_payload?.structure?.script_style==='story_animation_2d'
    if(!recording)lipSyncPlan(project,scenes,assets,recordedTail) // Full narration keeps its exact identity checks.
    const audio=recording?.audio??selectNarrationAsset(project,assets)
    if(!storageSourceForAsset(audio))throw new Error('확정 음성을 저장한 뒤 제출해 주세요.')
    const starts=recording?scenes.map(s=>recording.clocks[Number(s.scene_number)]?.start):lipSyncSceneStarts(project,scenes,audio,recordedTail)
    const timeline=recording?.timeline??audio.metadata.subtitle_timeline
    const total=recording?Number(audio.metadata.duration_seconds):recordedSceneClockEnd(audio,recordedTail)
    const active=assets.filter(a=>['uploaded','assigned'].includes(a.status)).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)))
    const psds=aeSceneSources(active)
    const scopedScenes=sceneScope?scenes.filter(s=>sceneScope.has(Number(s.scene_number))):scenes
    if(sceneScope&&!ordinarySceneEdit&&!useAePlaybook)throw Error('씬별 AE 편집을 켜고 After Effects 제작 방식을 확인해 주세요.')
    const prepared=horizontal?new Map<number,any>():preparedAeScenes(project,scopedScenes,assets,new Set([...postworkNumbers,...panelNumbers,...toonNumbers,...(nativePsd?.keys()||[])]))
    const lipScope=!recording&&(panelNumbers.size||toonNumbers.size) ? new Set(scopedScenes.map(s=>Number(s.scene_number)).filter(n=>!panelNumbers.has(n)&&!toonNumbers.has(n))) : sceneScope
    const lipSync=horizontal?new Map<number,any>():reviewedLipSyncAssets(project,scenes,assets,lipScope,recording,motion.fps)
    const verticalOriginal=(project.project_payload?.render_settings?.comic||project.project_payload?.structure?.comic_plan?.render_settings)?.mode==='webtoon_video'
    const ordered=scenes.map((scene,index)=>({scene,index})).filter(({scene})=>!sceneScope||sceneScope.has(Number(scene.scene_number))).map(({scene,index})=>{
        const n=Number(scene.scene_number)
        if(toonNumbers.has(n)){
            if(panelNumbers.has(n))throw Error(n+'번 씬의 기존 패널 편집과 영상툰 구성이 겹칩니다.')
            if(isFlowAllScenes(project))throw Error(`${n}번 씬은 전체 Flow 클립 모드입니다. 영상 소스를 선택해 주세요.`)
            const clock=recording?.clocks[n],start=clock?.start??(index===0?0:starts[index]),end=clock?.end??starts[index+1]??total
            const rows=project.project_payload.subtitles.map((r:any,i:number)=>({...r,start:timeline[i].start,end:timeline[i].end}))
            const video_toon=freezeToonScene(project,n,assets,rows,start,end)!
            const structure=project.project_payload.structure
            const camera=chatRun&&motion.aspect==='16:9'&&structure?.script_style==='story_animation_2d'
                ?silentHandCamera(video_toon,structure.scenes?.find((s:any)=>s.scene_number===n)?.visual_action,motion.fps):undefined
            const source:any=video_toon.scene.kind==='stage'?{...requireToonAsset(assets,video_toon.scene.background_asset_id!,project.id,'background'),asset_type:'image'}:null
            return {number:n,title:scene.scene_title||'',text:scene.scene_text||'',start,end,source,source_kind:'image',preparation:null,creative_reference:null,video_toon,
                prepared_direction:{source:'image',fit:'contain',direction:'검토된 캐릭터 자산과 확정 대사에 고정된 영상툰',keys:[{t:0,x:.5,y:.5,scale:1,rotation:0,opacity:100},{t:1,x:.5,y:.5,scale:1,rotation:0,opacity:100}],...camera,effects:[],transition:'cut'}}
        }
        if(panelNumbers.has(n)){
            if(isFlowAllScenes(project))throw Error(`${n}번 씬은 전체 Flow 클립 모드입니다. 영상 소스를 선택해 주세요.`)
            const clock=recording?.clocks[n]
            const start=clock?.start??(index===0?0:starts[index]),end=clock?.end??starts[index+1]??total
            if(!Number.isFinite(start+end)||end-start<1/motion.fps)throw Error(n+'번 씬의 확정 음성 구간을 확인해 주세요.')
            const m=scene.metadata,{asset,duration:_,...binding}=freezePanelSource(project,scene,assets,end-start)
            const directions:StdSceneEffectDirection[]=m.scene_effect_directions||[]
            assertSceneEffectTiming(directions,n,end-start,motion.fps)
            const sceneDraft:any={number:n,cut_id:String(m.cut_id||scene.cut_id||''),title:scene.scene_title||'',text:scene.scene_text||'',
                start,end,source:asset,source_kind:'image',preparation:null,direction:sceneEffectDirectionText(directions),
                ...(directions.length?{editor_effect_directions:directions}:{}),
                ...binding,
                prepared_direction:{source:'image',fit:'contain',direction:'씬 패널 구성',keys:[{t:0,x:.5,y:.5,scale:1,rotation:0,opacity:100},{t:1,x:.5,y:.5,scale:1,rotation:0,opacity:100}],effects:[],transition:'cut'}}
            return sceneDraft
        }
        const candidates=active.filter(a=>(a.asset_type!=='video'||nativeVideoEligible(a))&&storageSourceForAsset(a)&&Number(a.scene_number)===n && (!a.metadata?.ae_mouth_fingerprint || recordedMotionSourceReuse(project,a,assets,audio)) && !a.metadata?.lipsync_fingerprint)
        const image=candidates.find(a=>a.asset_type==='image'),video=candidates.find(a=>a.asset_type==='video')
        const hasStateClip=attachedClipScenes.has(n)
        if(!hasStateClip&&!video&&active.some(a=>Number(a.scene_number)===n&&a.asset_type==='video'&&!nativeVideoEligible(a)))throw new Error(`${n}번 씬에는 정지·반복 수정본만 있습니다. 원본 영상을 준비해 주세요.`)
        const choice=motion.scenes[String(n)]?.source||'auto'
        const editorClip=ordinarySceneEdit && choice==='auto' && scene.metadata?.video_asset_id
            ? candidates.find(a=>a.asset_type==='video' && a.id===scene.metadata.video_asset_id) : null
        const selected=effectcraft?(choice==='psd'&&psds.get(n)?psds.get(n):video||image||psds.get(n)):filmcraft&&choice==='auto'?(verticalOriginal?image||video:video||image):choice==='psd'?psds.get(n):choice==='image'?image:choice==='video'?video:psds.get(n)||(verticalOriginal?image||video:video||image)
        const webtoonInput=horizontalInputs.find(item=>item.number===n)
        const webtoon=webtoonInput?readyWebtoonPlan(webtoonInput,assets):null
        const uploadedPostwork=videoPostwork&&n>=1&&n<=18?candidates.find(a=>originalPostworkVideo(a)):null
        const plate=useAePlaybook&&legacyAttachedPlate(project,n)
        const plateSource=plate?{id:`wuxia-${plate.asset_id}-${plate.sha256}`,asset_type:'image',scene_number:n,status:'assigned',file_name:`${plate.asset_id}.png`,metadata:{gcs_bucket:plate.gcs_bucket,gcs_path:plate.gcs_path,sha256:plate.sha256}}:hasStateClip?wuxiaStateSource(project,n):null
        const source=plateSource||editorClip||(allParallax?psds.get(n):uploadedPostwork||webtoonInput?.asset||lipSync.get(n)||selected||((isWuxiaMovingtoon(project)||hasAmbientLoops(project)||hasWuxiaMouths(project))&&!horizontal&&!effectcraft&&!filmcraft&&choice==='auto'?wuxiaStateSource(project,n):null))
        if(filmcraft&&source?.asset_type==='original')throw new Error(`${n}번 씬: FilmCraft는 이미지·영상 소스를 사용합니다. PSD는 준비된 영상으로 저장한 뒤 선택해 주세요.`)
        if(!source||!storageSourceForAsset(source))throw new Error(`${n}번 씬의 이미지·영상 또는 원본 PSD가 필요합니다.`)
        if(isFlowAllScenes(project)&&(source.asset_type!=='video'||source.metadata?.provider!=='flow'))throw Error(`${n}번 씬의 검증된 Flow 영상이 필요합니다.`)
        const clock=recording?.clocks[n]
        const start=clock?.start??(index===0?0:starts[index]),end=clock?.end??starts[index+1]??total
        if(isFlowAllScenes(project)&&(!Number.isFinite(source.metadata?.duration_seconds)||Number(source.metadata.duration_seconds)+.04<end-start))throw Error(`${n}번 씬의 Flow 클립 길이가 확정 음성보다 짧습니다.`)
        if(!Number.isSafeInteger(n)||n<1||scenes.slice(0,index).some(s=>Number(s.scene_number)===n)||!Number.isFinite(start)||!Number.isFinite(end)||end-start<1/motion.fps)throw new Error(`${n}번 씬의 최종 음성 구간이 유효하지 않습니다.`)
        if(reviewEnabled(project)&&!sceneScope){
            if(!webtoon)throw Error(`${n}번 씬의 리뷰 연출을 준비하세요.`)
            return {number:n,title:scene.scene_title||'',text:scene.scene_text||'',start,end,source,source_kind:source.asset_type==='original'?'psd':'image',webtoon,
                creative_reference:null,preparation:null,prepared_direction:{source:source.asset_type==='original'?'psd':'image',fit:'contain',direction:'원본과 확정 음성에 고정된 웹툰 리뷰 편집',keys:[{t:0,x:.5,y:.5,scale:1,rotation:0,opacity:100},{t:1,x:.5,y:.5,scale:1,rotation:0,opacity:100}],effects:[],transition:'cut'}}
        }
        // Only the isolated native caller supplies source-bound PSD handoffs. AE callers keep their preparation gate.
        const nativeLayers=nativePsd?.get(n)
        if(nativeLayers&&(nativeLayers.id!==source.id||nativeLayers.sha256!==source.metadata?.sha256))throw new Error(`${n}번 씬의 native PSD 준비 원화가 다릅니다.`)
        const preparation=source.asset_type==='original'&&!horizontal&&!nativeLayers?prepared.get(n):null
        if(source.asset_type==='original'&&!horizontal&&!preparation&&!nativeLayers)throw new Error(`${n}번 PSD의 레이어·AE 연출을 대본워커에서 준비한 뒤 제출하세요.`)
        const planned=savedScene(project,n)
        // Manual script-worker directions live on the scene, not in savedScene().
        // Freeze the authored material with the submission so downstream execution
        // can verify it against the selected source rather than silently losing it.
        const authoredMetadata=scene.metadata||{}
        const chosenDirections: StdSceneEffectDirection[] = Array.isArray(authoredMetadata.scene_effect_directions)
            ? authoredMetadata.scene_effect_directions : []
        const manualDirections=(project.project_payload?.manual_ae_directions||structure.manual_ae_directions)?.directions
        const cutId=String(authoredMetadata.cut_id||scene.cut_id||planned?.cut_id||'')
        const manualDirection=Array.isArray(manualDirections)&&cutId
            ? manualDirections.find((item:any)=>String(item?.cut_id||'')===cutId)||null : null
        const scriptAeDirection=authoredMetadata.ae_instruction||planned?.ae_instruction||manualDirection||null
        const scriptAeTypography=authoredMetadata.ae_typography_instruction||planned?.ae_typography_instruction||null
        const scriptTransition=authoredMetadata.outgoing_transition||planned?.outgoing_transition||
            (cutId?workerTransitions.find((transition:any)=>transition.from_cut_id===cutId):null)
        const manualParallax=project.project_payload?.structure?.manual_parallax_plan
        const scriptParallax=authoredMetadata.parallax_instruction||planned?.parallax_instruction||(Array.isArray(manualParallax?.directions)&&cutId
            ? manualParallax.directions.find((item:any)=>String(item?.cut_id||'')===cutId)||null : null)
        const parallaxFallback=planned?.parallax_plan?.enabled && ['image','video'].includes(source.asset_type)
        if(allParallax&&!planned?.parallax_plan?.enabled)throw new Error(`${n}번 씬의 전체 패럴럭스 연출·레이어 계획을 준비하세요.`)
        const authored=motion.scenes[String(n)]
        if((effectcraft||filmcraft)&&(authored?.finance||authored?.cues?.length||authored?.native?.paths?.length||authored?.native?.effects?.length||Object.values(authored?.layers||{}).some(l=>l.advanced)))throw new Error(`${n}번 씬의 웹 전용 리그·효과는 선택한 렌더러로 자동 변환하지 않습니다. 브라우저 제작 또는 기존 AE를 선택해 주세요.`)
        const creative=planned?.scene_direction_plan||planned?.ae_directorial_plan||null
        const purpose=parallaxFallback?null:creative?.purpose_policy
        const sourceKind=source.asset_type==='original'?(horizontal?'image':'psd'):source.asset_type
        const recordedRows=project.project_payload.subtitles.flatMap((row:any,i:number)=>Number(row.scene_number)===n && (!recording || timeline[i])
            ?[{...row,start:timeline[i].start,end:timeline[i].end,voice_id:timeline[i].voice_id||row.voice_id||''}]:[])
        const savedBubbles=project.project_payload?.structure?.preserved_selected_speech_bubbles
        const selectedBubbles=Array.isArray(savedBubbles)&&cutId?savedBubbles.filter((bubble:any)=>bubble?.selected===true&&String(bubble.cut_id||'')===cutId):[]
        const restoredBubblePlan=selectedBubbles.length?{contract:'speech_bubble_presets/v1',cues:selectedBubbles.map((bubble:any)=>{
            const row=recordedRows.find((item:any)=>item.dialogue_kind==='dialogue'&&item.text===bubble.text&&String(item.dialogue_speaker||item.editor_speaker?.name||'').trim()===String(bubble.speaker||'').trim())
            if(!row)throw new Error(`${n}번 씬의 저장된 말풍선 대사 또는 화자가 확정 대사와 다릅니다.`)
            return {text:bubble.text,speaker:bubble.speaker,style:bubble.style||'dialogue',reason:'대본에서 선택해 저장한 대사 말풍선'}
        })}:null
        const reviewedDepth=(preparation?.metadata?.result?.plan?.effects||[]).filter((e:any)=>['depth_background_blur','depth_foreground_blur','depth_background_haze'].includes(e.type))
        const effectivePurpose=purpose?{...purpose,...(recordedRows.some((r:any)=>r.dialogue_kind==='dialogue')?{...scenePurposePolicy.roles.dialogue,role:'dialogue'}:{})}:null
        const reviewedCamera=preparation?.metadata?.result?.plan?.camera
        const executable=directedScene(creative)&&Array.isArray(reviewedCamera)
            ? {...creative,execution_design:{...creative.execution_design,camera:{...creative.execution_design.camera,keys:reviewedCamera.map((k:any)=>({...k,opacity:100}))}}}
            : creative
        const postwork=uploadedPostwork&&!plateSource?freezeVideoPostwork(project,n,source,recordedRows,assets,creative):null
        const generated=horizontal||postwork||parallaxFallback?null:bindSceneDirection(executable,sourceKind,recordedRows,start,end,motion.fps)
        const stillMouth=!allParallax&&videoPostwork&&!postwork?freezePreparedStillMouth(project,n,source,recordedRows,assets,scenes):null
        const savedBinding=parallaxFallback?{direction:null,binding:{status:'needs_layers',scene_number:n,
            pending_requirements:[{operation:'depth_parallax',required_layers:['background','character','foreground'],
                reason:'검수된 레이어 PSD가 없어 기존 원본으로 제작을 계속합니다.',source_kind:sourceKind}]}}
            :horizontal||postwork?null:bindSavedSceneExecution(planned,sourceKind,start,end,preparation)
        const explicit=project.project_payload?.render_settings?.motion?.scenes?.[String(n)]
        const wuxiaTimeline=isWuxiaMovingtoon(project)||hasAmbientLoops(project)||hasWuxiaMouths(project)?freezeWuxiaScene(project,n,recordedRows,start,end,motion.fps,source,Boolean(recording)):null
        const prior=scenes[index-1]
        if(wuxiaTimeline?.transition_source && prior?.metadata?.scene_panel_composition){
            const duration=start-(index===1?0:starts[index-1])
            Object.assign(wuxiaTimeline,{panel_transition_source:freezePanelSource(project,prior,assets,duration)})
        }
        assertSceneEffectTiming(chosenDirections, n, end - start, motion.fps, wuxiaTimeline?.samples.length)
        if(wuxiaTimeline?.states.some((s:any)=>s.dialogue_mouths.some((m:any)=>m.audio_asset_id!==audio.id||m.audio_sha256!==audio.metadata?.sha256)))throw new Error(`${n}번 씬 입모양의 확정 음성 파일이 변경되었습니다.`)
        if(sceneScope){
            const sourceCheck=source.metadata?.wuxia_anatomy_check
            if(sourceCheck&&!sourceCheck.excluded&&!sourceCheck.approval){
                const prior=assets.filter(a=>a.project_id===project.id&&a.metadata?.kind==='motion_automation')
                const reports=prior.map(a=>a.metadata?.anatomy_reviews?.[String(n)])
                const approved=reports.find(r=>r?.source_sha256===sourceCheck.source_sha256&&r.decision==='passed'&&r.passed===true)
                if(approved)sourceCheck.approval={decision:'passed',passed:true,source_sha256:sourceCheck.source_sha256}
                // EP02 has an explicit owner-use decision with the original
                // negative result preserved. Reuse it only for the exact
                // source used by a subsequent completed run of that project.
                const authorization=project.id==='1fdf20be-170f-4536-a329-fba1f5607b9d'
                    ? prior.find(a=>a.id==='5a03ad6b-4f4f-484b-a2d9-7e2f5f7a4d3e')?.metadata : null
                const override=authorization?.owner_anatomy_hold_override
                const authorized=override?.contract==='owner_anatomy_hold_override/v1'
                    && override.fingerprint===authorization.fingerprint
                    && override.source_sha256_by_scene?.[String(n)]===sourceCheck.source_sha256
                const delivered=prior.find(a=>{
                    const review=a.metadata.anatomy_reviews?.[String(n)]
                    const accepted=project.id==='1fdf20be-170f-4536-a329-fba1f5607b9d'
                        && review?.user_source_acceptance?.source_sha256===sourceCheck.source_sha256
                    return (authorized||accepted)&&a.metadata.state==='complete'&&review?.source_sha256===sourceCheck.source_sha256
                        && a.metadata.results?.some((r:any)=>r.number===n&&r.sha256&&r.review?.render_sha256===r.sha256)
                })
                if(delivered){
                    sourceCheck.previous_owner_use={source_sha256:sourceCheck.source_sha256,job_id:delivered.id,
                        original_decision:delivered.metadata.anatomy_reviews[String(n)].decision}
                }
            }
        }
        const ambientLoops=wuxiaTimeline?wuxiaTimeline.states.flatMap((s:any)=>s.ambient_loops):freezeAmbientLoops(project,n,source)
        if((ambientLoops.length||wuxiaTimeline)&&((sourceKind!=='image'&&!(sourceKind==='psd'&&nativeLayers))||horizontal||effectcraft||filmcraft||postwork))throw new Error(`${n}번 씬의 보조 움직임은 PNG 원화와 기본 AE 제작 방식을 사용해 주세요.`)
        if(wuxiaTimeline&&motion.aspect!=='16:9')throw new Error('무협 원화·말풍선 보조 움직임은 기존 16:9 구도를 유지해 주세요.')
        const selectedCamera=authoredMetadata.image_effect ?? scene.image_effect ?? planned?.metadata?.image_effect ?? planned?.image_effect
        const cameraSpeed=sceneMotionSpeed({ image_effect:selectedCamera, motion_speed:authoredMetadata.motion_speed ?? scene.motion_speed ?? planned?.metadata?.motion_speed ?? planned?.motion_speed })
        const camera=ordinarySceneEdit && sourceKind!=='video' && SCENE_MOTIONS.some(item=>item.id===selectedCamera)
            ? {id:selectedCamera, from:sceneMotionPose(selectedCamera,0,0,1,cameraSpeed), to:sceneMotionPose(selectedCamera,1,0,1,cameraSpeed)} : null
        return {number:n,...(authoredMetadata.panel_composition_revision?{panel_composition_revision:authoredMetadata.panel_composition_revision}:{}),cut_id:cutId,text:scene.scene_text||'',title:scene.scene_title||'',direction:[
            motion.scenes[String(n)]?.direction, sceneEffectDirectionText(chosenDirections),
        ].filter(Boolean).join('\n'),
            ...(chosenDirections.length ? {editor_effect_directions:chosenDirections} : {}),
            ...(camera ? {editor_image_motion:camera} : {}),
            ...((scriptAeDirection||scriptAeTypography||scriptTransition||scriptParallax)?{script_worker_directions:{
                ...(scriptAeDirection?{ae_instruction:scriptAeDirection}:{}),
                ...(scriptAeTypography?{ae_typography_instruction:scriptAeTypography}:{}),
                ...(scriptTransition?{outgoing_transition:scriptTransition}:{}),
                ...(scriptParallax?{parallax_instruction:scriptParallax}:{}),
            }}:{}),
            ...(wuxiaTimeline?{wuxia_timeline:wuxiaTimeline}:{}),
            ...(ambientLoops.length?{ambient_loops:ambientLoops}:{}),
            ...(effectivePurpose?{purpose_policy:effectivePurpose}:{}),
            ...(creative?.speech_bubble_plan?.contract==='speech_bubble_presets/v1'?{speech_bubble_plan:creative.speech_bubble_plan}:restoredBubblePlan?{speech_bubble_plan:restoredBubblePlan}:{}),
            ...(reviewedDepth.length?{reviewed_depth_effects:reviewedDepth}:{}),
            ...(allParallax?{parallax_plan:planned.parallax_plan,parallax_mouth:freezeParallaxMouth(project,recordedRows)}:{}),
            ...(postwork?{direction_contract:VIDEO_POSTWORK_CONTRACT,postwork}:!horizontal&&directedScene(creative)?{direction_contract:creative.contract}:{}),
            prepared_direction:postwork?postworkDirection(sourceKind,postwork):(!horizontal&&!parallaxFallback&&(explicit||generated||savedBinding?.direction||motion.scenes[String(n)]))||{source:sourceKind,fit:'contain',direction:horizontal?'고정 가로 웹툰 컷 계획 · 원본 말풍선 유지':'원본 유지',keys:[{t:0,x:.5,y:.5,scale:1,rotation:0,opacity:100},{t:1,x:.5,y:.5,scale:1,rotation:0,opacity:100}],effects:[],transition:'cut'},
            ...(savedBinding?{saved_direction_binding:savedBinding.binding}:{}),
            creative_reference:postwork||parallaxFallback?null:planned?.scene_direction_plan||planned?.ae_directorial_plan||null,
            ...(webtoon?{webtoon}:{}),...(stillMouth?{still_mouth:stillMouth}:{}),preparation,start,end,source,...(source.asset_type==='video'&&image&&!postwork?{source_reference_image:image}:{}),...(source.metadata?.ae_mouth_fingerprint?{recorded_source_reuse:recordedMotionSourceReuse(project,source,assets,audio)}:{}),source_kind:sourceKind}
    })
    if(sceneScope){
        const subtitles=project.project_payload.subtitles.flatMap((row:any,index:number)=>
            sceneScope.has(Number(row.scene_number)) && (!recording || timeline[index])?[{...row,editor_row:index,start:timeline[index].start,end:timeline[index].end,voice_id:timeline[index].voice_id||row.voice_id||''}]:[])
        return {ordered,audio,subtitles,motion:{aspect:motion.aspect,fps:motion.fps}}
    }
    const settings=await persistTemplateOverlay(project.id,{
        ...project.project_payload?.settings,
        ...project.project_payload?.render_settings,
        subtitles_enabled:reviewEnabled(project)?false:usesStandardSubtitles(project),
    })
    await templateOverlayPng(settings)
    const subtitles=project.project_payload.subtitles.map((row:any,index:number)=>({...row,start:timeline[index].start,end:timeline[index].end,voice_id:timeline[index].voice_id||row.voice_id||''}))
    for(const scene of ordered)if('video_toon' in scene&&scene.video_toon){
        const frozen=await materializeToonCards(scene.video_toon,project.id,motion.aspect,true)
        Object.assign(scene,{video_toon:frozen})
        if(frozen.scene.kind==='messenger'){
            const card=(frozen as any).cards[0]
            Object.assign(scene,{source:{id:'video-toon-card-'+card.sha256,project_id:project.id,asset_type:'image',status:'assigned',file_name:'messenger.png',metadata:{gcs_bucket:card.gcs_bucket,gcs_path:card.gcs_path,sha256:card.sha256}}})
        }
    }
    const bgmId=settings.bgm_asset_id||project.project_payload.bgm_asset_id
    if(bgmId)settings.bgm_asset_id=bgmId
    if(bgmId&&!backgroundWindow(settings,subtitles,total).valid)throw new Error('배경음 구간을 확인해 주세요.')
    const manualCues=(settings.sfx_cues||project.project_payload.sfx_cues||[]).filter((c:any)=>c.enabled!==false)
    const reviewCues=reviewEnabled(project)?reviewSoundCues(ordered).filter(c=>!resolveSfxCues(manualCues,subtitles).some(m=>Math.abs(Number(m.start)-c.start)<.15)):[]
    const cues=[...manualCues,...reviewCues]
    if(cues.some((c:any)=>sfxNeedsReview(c,subtitles)))throw new Error('효과음 구간을 확인해 주세요.')
    const soundIds=new Set([bgmId,...cues.map((c:any)=>c.asset_id)])
    const sounds=active.filter(a=>soundIds.has(a.id))
    if([...soundIds].filter(Boolean).some(id=>!sounds.some(a=>a.id===id)))throw new Error('선택한 배경음·효과음 파일을 확인해 주세요.')
    const selected=!effectcraft&&motion.automation.mode==='hybrid'?await selectedVideoModel(project.employee_email):null
    const snapshot={version:1,...(allParallax?{all_scene_parallax:'all_scene_parallax/v1',execution_policy:{review_policy:'required_actual_source_output/v1'}}:{}),...(videoPostwork?{submitted_video_postwork:VIDEO_POSTWORK_CONTRACT,video_dialogue_targets:videoDialoguePostworkTargets(ordered),execution_policy:{review_policy:'required_actual_source_output/v1',video_playback_policy:'original_speed_no_freeze_no_loop/v1'}}:{}),...(motion.final_renderer==='filmcraft'?{final_renderer:{engine:'filmcraft',adapter:filmcraftNativeContract.adapter,profile:filmcraftNativeContract.profile}}:{}),...(effectcraft?{renderer:{engine:'effectcraft',revision:effectcraftSource.revision,version:effectcraftSource.version}}:filmcraft?{renderer:{engine:'filmcraft',revision:filmcraftSource.revision,version:filmcraftSource.version,adapter:filmcraftNativeContract.adapter,profile:filmcraftNativeContract.profile,gpu_composition:filmcraftNativeContract.gpu_composition}}:horizontal?{renderer:{engine:'ae_horizontal_webtoon',version:1}}:{}),project:{id:project.id,employee_email:project.employee_email},motion:effectcraft?{...motion,automation:{...motion.automation,mode:'ae_only'}}:motion,...((effectcraft||horizontal)?{execution_policy:{video_playback_policy:'original_speed_no_freeze_no_loop/v1',review_policy:'skip_user_requested/v1',source_policy:'preserve_uploaded_video/v1',authorization:'default_submission_existing_assets_without_review'}}:{}),settings,subtitles,audio,scenes:ordered,sounds,sfx_generation_plan:freezeGeneratedSfx(project,scenes,ordered,cues,active),sfx_cues:resolveSfxCues(cues,subtitles),
        model_ref:selected?{id:selected.config.id,fingerprint:selected.fingerprint,config:selected.config}:null}
    const editorialTransitionPlan=project.project_payload?.editorial_transition_plan
    if(editorialTransitionPlan)Object.assign(snapshot,{editorial_transition_plan:editorialTransitionPlan})
    if(useAePlaybook)Object.assign(snapshot,{ae_playbook:'wuxia_ae_playbook/v1'})
    if(ordered.some(s=>s.speech_bubble_plan?.cues?.length)){
        if(effectcraft||filmcraft)throw new Error('새 말풍선 프리셋은 After Effects 렌더러로 제출해 주세요.')
        Object.assign(snapshot,{execution_policy:{review_policy:'required_actual_source_output/v1',video_playback_policy:'original_speed_no_freeze_no_loop/v1'}})
    }
    Object.assign(snapshot,{execution_policy:{...snapshot.execution_policy,review_policy:'skip_scene_final_ai/v1',authorization:'user_requested_2026-11-12'}})
    if(effectcraft)Object.assign(snapshot,{supplemental_assets:ecSupplementalAssetsContract})
    if(ordered.some(s=>'video_toon' in s&&s.video_toon))Object.assign(snapshot,{video_toon_review_contract:VIDEO_TOON_REVIEW})
    const snapshot_json=JSON.stringify(snapshot)
    if(Buffer.byteLength(snapshot_json)>4_000_000)throw new Error('제출 데이터가 너무 큽니다.')
    const fingerprint=createHash('sha256').update(snapshot_json).digest('hex')
    const manifest={version:1,project:{id:project.id},automation:{snapshot_json,fingerprint,
        ...(reviewEnabled(project)?{webtoon_review_run_id:project.project_payload.render_settings.webtoon_review.run_id,required_worker_contract:'webtoon_review/v1'}:{}),
        ...(ordered.some(s=>s.source?.metadata?.wuxia_anatomy_check)?{required_worker_contract:'wuxia_source_anatomy/v1'}:ordered.some(s=>s.wuxia_timeline)?{required_worker_contract:ordered.some(s=>s.wuxia_timeline?.state_clip_contract)?'wuxia_state_clip/v1':ordered.some(s=>s.wuxia_timeline?.contract==='wuxia_native_timeline/v6')?'wuxia_cinematic/v1':ordered.some(s=>s.wuxia_timeline?.states?.some((state:any)=>state.ambient_loops?.some((loop:any)=>loop.sword_aura)))?'wuxia_sword_aura/v1':ordered.some(s=>s.wuxia_timeline?.auto_motion_policy?.actual_output_review_required===true)?'wuxia_motion_auto/v1':ordered.some(s=>s.wuxia_timeline?.contract==='wuxia_native_timeline/v5')?'wuxia_native_timeline/v5':ordered.some(s=>s.wuxia_timeline?.contract==='wuxia_native_timeline/v4')?'wuxia_native_timeline/v4':'wuxia_native_timeline/v3'}:{})}}
    if(useAePlaybook)Object.assign(manifest.automation,{required_worker_contract:'wuxia_ae_playbook/v1'})
    if(reviewEnabled(project))Object.assign(manifest.automation,{required_worker_contract:'webtoon_review/v1'})
    if(panelNumbers.size)Object.assign(manifest.automation,{
        ...(manifest.automation.required_worker_contract?{panel_companion_contract:manifest.automation.required_worker_contract}:{}),
        required_worker_contract:'ae_scene_panels/v1',
    })
    if(horizontal&&resubmission)throw Error('가로 웹툰 컷 모드의 재제출은 프로젝트를 다시 열고 준비한 뒤 제출해 주세요.')
    if(ordered.some(s=>'video_toon' in s&&s.video_toon))Object.assign(manifest.automation,{
        ...(manifest.automation.required_worker_contract?{video_toon_companion_contract:manifest.automation.required_worker_contract}:{}),required_worker_contract:ordered.some(s=>'video_toon' in s&&s.video_toon?.contract==='video_toon/v2')?'video_toon/v2':'video_toon/v1',
    })
    if(chatRun&&(horizontal||resubmission||filmcraft||effectcraft))throw Error('채팅 자동 렌더는 기본 AE 제작 방식을 사용해 주세요.')
    const result=await db.rpc(chatRun?'register_std_chat_motion_pipeline':horizontal?'register_std_horizontal_webtoon_pipeline':resubmission?'register_std_motion_resubmission':filmcraft?'register_std_filmcraft_pipeline':effectcraft?'register_std_effectcraft_pipeline':'register_std_motion_pipeline',{p_project_id:project.id,p_user_id:userId,p_updated_at:project.updated_at,
        p_run_id:randomUUID(),p_job_id:randomUUID(),p_manifest:manifest,p_hash:fingerprint,...(chatRun?{p_chat_run:chatRun.id,p_chat_lease:chatRun.lease}:{}),...(resubmission?{p_engine:filmcraft?'filmcraft':effectcraft?'effectcraft':'ae'}:{})})
    if(result.error)throw result.error
    return result.data
}

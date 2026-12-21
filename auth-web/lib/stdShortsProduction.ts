import { outputFormatForProject, outputFormatForTopic, outputSubtitleDefaults, normalizeOutputFormat } from './stdOutputFormat'
import { shoppingCompositionForProject } from './shoppingShorts'
import { productVisualPlan, productVideoForScene } from './shoppingProductVisuals'

export type ShortsStructure = 'story_turn' | 'problem_solution' | 'explain'
export type ShortsProduction = { version: 1; target_seconds: number; structure: ShortsStructure }
export const SHORTS_STRUCTURES = { story_turn: '사건·반전', problem_solution: '문제·해결', explain: '핵심 설명' }
export function normalizeShortsProduction(raw: any): ShortsProduction {
    if (raw?.version !== 1 || !Number.isInteger(raw.target_seconds) || raw.target_seconds < 10 || raw.target_seconds > 180
        || !Object.hasOwn(SHORTS_STRUCTURES, raw.structure)) throw new Error('쇼츠 목표는 10~180초이며 대본 구성을 선택해야 합니다.')
    return { version: 1, target_seconds: raw.target_seconds, structure: raw.structure }
}
export function isShortsProject(project: any) { return outputFormatForProject(project).mode === 'shorts' }
/** Initial claim only: every new Shorts entry path shares the same defaults. */
export function shortsSubtitleSettingsForNewTopic(topic: any): Record<string, any> {
    const structure = topic?.pregenerated_structure || {}
    if (outputFormatForTopic(topic).mode !== 'shorts') return {}
    const planned = { ...topic?.progress_payload?.render_settings, ...structure.render_settings }
    const keys = ['subtitle_font_family', 'subtitle_font_size', 'subtitle_text_color',
        'subtitle_stroke_color', 'subtitle_stroke_width', 'subtitle_line_spacing',
        'subtitle_max_chars', 'subtitle_pos_y', 'subtitle_bg_enabled', 'subtitle_bg_color',
        'subtitle_bg_opacity', 'subtitle_bg_padding', 'subtitle_bg_offset', 'subtitle_bg_v_offset']
    return { subtitle_font_size: '8', ...Object.fromEntries(keys
        .filter(key => planned[key] !== undefined && planned[key] !== null)
        .map(key => [key, planned[key]])) }
}
/** Retain the confirmed plan wherever the preparation worker delivered it. */
export function shortsProductionForNewTopic(topic: any): ShortsProduction | null {
    if (outputFormatForTopic(topic).mode !== 'shorts') return null
    const structure = topic?.pregenerated_structure || {}
    const raw = structure.shorts_production ?? structure.render_settings?.shorts_production
        ?? topic?.progress_payload?.render_settings?.shorts_production ?? topic?.progress_payload?.shorts_production
    return raw == null ? null : normalizeShortsProduction(raw)
}
/** New-project creation and numeric-topic recovery use the same portrait settings. */
export function shortsRenderSettingsForNewTopic(topic: any): Record<string, any> | null {
    const output_format = outputFormatForTopic(topic)
    if (output_format.mode !== 'shorts') return null
    const shorts_production = shortsProductionForNewTopic(topic)
    return { ...outputSubtitleDefaults(output_format.aspect_ratio), ...shortsSubtitleSettingsForNewTopic(topic), output_format,
        ...(shorts_production ? { shorts_production } : {}) }
}
/** New manual shorts have explicitly selected clips, not 18 opening videos. */
export function shortsSelectedVideoScenes(project: any): number[] | null {
    const productPlan=productVisualPlan(project)
    if(productPlan)return productPlan.shots.map((s:any)=>s.scene_number)
    const structure = project?.project_payload?.structure || project?.pregenerated_structure || project?.structure || {}
    if (structure.manual_workflow_contract !== 'script_manual_workflow/v1' || !isShortsProject(project?.project_payload ? project : {project_payload:{structure}})) return null
    const cuts = structure.manual_image_prompts?.cuts || []
    const selected = new Set((structure.manual_video_directions?.selections || []).filter((s:any)=>s.selected === true).map((s:any)=>s.cut_id))
    const sceneIds = new Set(cuts.filter((c:any)=>selected.has(c.cut_id)).map((c:any)=>c.scene_id))
    return (structure.scenes || []).flatMap((s:any,i:number)=>sceneIds.has(s.scene_id) ? [Number(s.scene_number || s.scene_order || i+1)] : [])
        .filter((n:number)=>Number.isSafeInteger(n)&&n>0)
}
export function shortsVideoPromptForScene(project:any, number:number): string {
    const product=productVideoForScene(project,number)
    if(product?.source_video)return `Re-edit the reviewed original product footage at native speed, interval ${product.source_video.start_seconds}-${product.source_video.end_seconds}s. Retain the full frame and actual product. No AI generation or added audio. ${product.source_video.source_evidence}`
    if(product)return product.video_prompt||`Use only the reviewed source product photo. ${product.camera.kind}; reveal ${product.label||'the visible product'}. No invented product geometry, function or hidden view.`
    if (shortsSelectedVideoScenes(project)?.includes(number) !== true) return ''
    const structure=project.project_payload?.structure || project.pregenerated_structure || project.structure || {}
    const scene=(structure.scenes||[]).find((s:any,i:number)=>Number(s.scene_number||s.scene_order||i+1)===number)
    const cut=(structure.manual_image_prompts?.cuts||[]).find((c:any)=>c.scene_id===scene?.scene_id)
    return String((structure.manual_video_directions?.selections||[]).find((s:any)=>s.cut_id===cut?.cut_id&&s.selected===true)?.video_prompt||'').trim()
}
/** Only recover the unchanged worker document; a saved web script wins. */
export function shortsSpokenScript(project:any): string | null {
    if (shortsSelectedVideoScenes(project) === null) return null
    const structure=project.project_payload?.structure || project.pregenerated_structure || project.structure || {}
    const scenes=structure.scenes || []
    if (!scenes.length || !scenes.every((s:any)=>Array.isArray(s.spoken_blocks))) return null
    const document=scenes.map((s:any,i:number)=>[
        `씬 ${i+1}. ${s.title}`, `화면 설명: ${s.visual_action}`,
        ...s.spoken_blocks.map((b:any)=>(b.kind==='narration'?'나레이션':'대사 · '+b.speaker)+': '+b.text),
        ...(!s.spoken_blocks.length?['무음 장면']:[]),
        ...(s.screen_text||[]).map((v:string)=>'화면 글자 · 낭독 제외: '+v),
        ...(s.sfx||[]).map((v:string)=>'[SFX: '+v+']'),
    ].join('\n')).join('\n\n')
    const saved=project.project_payload?.script ?? project.pregenerated_script ?? project.script ?? ''
    const normalize=(s:string)=>s.replace(/\s+/g,' ').trim()
    if (saved && normalize(saved)!==normalize(document)) return null
    return scenes.map((s:any)=>s.spoken_blocks.map((b:any)=>b.kind==='dialogue'?`${b.speaker}: ${b.text}`:b.text).join('\n')).join('\n\n')
}
/** A first recording may precede opening/saving the subtitle editor. Use only
 * exact source blocks and their real recording intervals, never planned times. */
export function recordedManualShortsSubtitles(project:any,timeline:any[]):any[] | null {
    if(shortsSpokenScript(project)===null||!Array.isArray(timeline)||!timeline.length)return null
    const scenes=project.project_payload?.structure?.scenes||[]
    const blocks=scenes.flatMap((s:any,i:number)=>s.spoken_blocks.map((b:any)=>({...b,scene_number:Number(s.scene_number||s.scene_order||i+1)})))
    if(blocks.length!==timeline.length||blocks.some((b:any,i:number)=>String(b.text).trim()!==String(timeline[i].text).trim()))return null
    return blocks.map((b:any,i:number)=>({id:`recorded-${b.scene_number}-${i+1}`,scene_number:b.scene_number,text:b.text,
        voice_id:timeline[i].voice_id,dialogue_kind:b.kind==='dialogue'?'dialogue':'narration',speaker:b.speaker||'',
        is_hook_zone:shortsSelectedVideoScenes(project)?.includes(b.scene_number)===true}))
}
/** A full recording can exist before per-line audition cache files. Availability
 * does not claim voice quality or that edited local rows match that recording. */
export function manualShortsRecordedRowsAvailable(project:any,rows:any[],audioUrl:string,assets:any[]=[]):boolean {
    const progress=project?.progress_payload||{}
    const registered=assets.some(a=>a.id===progress.tts_asset_id&&a.asset_type==='audio'&&['uploaded','assigned'].includes(a.status)
        &&Boolean(a.metadata?.gcs_path||a.metadata?.storage_path))
    if ((!audioUrl&&!registered)||!progress.tts_asset_id||progress.tts_completed!==true||progress.script_changed_requires_audio_regeneration
        ||shortsSelectedVideoScenes(project)===null||!rows.length)return false
    const saved=project.project_payload?.subtitles||[]
    return rows.every(row=>saved.some((s:any)=>s.id===row.id&&String(s.text)===String(row.text)
        &&Number(s.start)===Number(row.start)&&Number(s.end)===Number(row.end)))
}
export function shortsProductionForProject(project: any): ShortsProduction | null {
    if (!isShortsProject(project)) return null
    const payload = project?.project_payload || {}
    const raw = payload.render_settings?.shorts_production || payload.structure?.shorts_production
    return raw ? normalizeShortsProduction(raw) : null
}
export function shortsSubmissionSettings(input: any) {
    if (!input.output_format) return {}
    const output_format = normalizeOutputFormat(input.output_format)
    if (output_format.mode !== 'shorts') return { output_format }
    const shorts_production = normalizeShortsProduction(input.shorts_production)
    return { output_format, shorts_production, duration_seconds: shorts_production.target_seconds }
}
export const PORTRAIT_COMPOSITION = 'Portrait 9:16 composition. One focal event per cut; keep the visible face, acting hand and essential prop/action result together inside the frame. Choose a motivated close or medium relationship shot instead of squeezing a wide ensemble into a narrow crop. Preserve identity, anatomy, prop state and spatial continuity. Reserve lower space for editable subtitles and keep essential information away from the far right edge. Prefer a fixed camera with brief readable gestures, gaze or facial changes; no running cycle or sliding posed characters. Do not use effects to replace causal action. No baked captions, UI, logos or text.'
export function imagePromptForOutput(prompt: string, project: any) {
    if (outputFormatForProject(project).aspect_ratio !== '9:16') return prompt
    const body = prompt.replace(/^\[Portrait composition\][\s\S]*?\[Source prompt\]\s*/i, '')
        .replace(/--ar\s+\d+\s*:\s*\d+/gi, '--ar 9:16').replace(/\b16:9\b/g, '9:16')
    const shopping = shoppingCompositionForProject(project)
    return `[Portrait composition]\n${PORTRAIT_COMPOSITION}${shopping ? '\n' + shopping : ''}\n\n[Source prompt]\n${body}`
}
export function selectedCoverAsset(project: any, assets: any[]) {
    if (outputFormatForProject(project).aspect_ratio !== '9:16') return assets.find(a => String(a.asset_type).toLowerCase() === 'thumbnail')
    const id = project.project_payload?.shorts_cover_design?.final_asset_id
    return id ? assets.find(a => a.id === id) : undefined
}
export function shortsCoverDone(project: any) {
    const design = project.project_payload?.shorts_cover_design
    return Boolean(design?.contract === 'shorts-cover/v1' && design.final_asset_id && design.width === 1080 && design.height === 1920
        && project.progress_payload?.shorts_cover_completed === true)
}

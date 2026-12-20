import { isNonverbalProject, hasReadyNonverbalPlan } from './stdNonverbal'
import { isStdVideoPromptScene } from './stdPolicy'

export type PreparedTopicLike = {
    status?: string | null
    assigned_at?: string | null
    generated_title?: string | null
    category_id?: string | number | null
    categories?: unknown
    pregenerated_structure?: any
    pregenerated_structure_status?: string | null
    pregenerated_script?: string | null
    pregenerated_script_status?: string | null
    publish_metadata?: any
    progress_payload?: any
    video_scenes?: number | null
}

function isManualShopping(topic:PreparedTopicLike) {
    const s=topic?.pregenerated_structure
    return s?.manual_workflow_contract==='script_manual_workflow/v1'&&s?.shopping_product_analysis?.contract==='shopping_product_analysis/v1'&&s?.shopping_video_plan?.contract==='shopping_shorts_plan/v1'
}
export function hasReadyManualShoppingPrompts(topic:PreparedTopicLike):boolean {
    if(!isManualShopping(topic)||topic.pregenerated_structure_status!=='ready')return false
    const s=topic.pregenerated_structure,format=s.output_format||s.render_settings?.output_format,profile=s.shorts_production
    if(format?.version!==1||format.mode!=='shorts'||format.aspect_ratio!=='9:16'||profile?.version!==1||!Number.isInteger(profile.target_seconds)||profile.target_seconds<10||profile.target_seconds>180)return false
    const scenes=s.scenes,cuts=s.manual_image_prompts?.cuts,videos=s.manual_video_directions?.selections
    if(!Array.isArray(scenes)||!scenes.length||!Array.isArray(cuts)||cuts.length!==scenes.length||!Array.isArray(videos)||videos.length!==cuts.length)return false
    if(new Set(scenes.map((r:any)=>r.scene_id)).size!==scenes.length||new Set(cuts.map((r:any)=>r.cut_id)).size!==cuts.length)return false
    return cuts.every((cut:any,i:number)=>cut.scene_id===scenes[i].scene_id&&String(cut.image_prompt||'').trim().length>=120&&scenes[i].image_prompt===cut.image_prompt&&
        videos[i].cut_id===cut.cut_id&&typeof videos[i].selected==='boolean'&&
        (videos[i].selected?String(videos[i].video_prompt||'').trim().length>=300&&scenes[i].video_prompt===videos[i].video_prompt:!String(scenes[i].video_prompt||'').trim()))
}

export function hasReadySceneMediaPrompts(topic: PreparedTopicLike): boolean {
    if (isNonverbalProject(topic)) return topic?.pregenerated_structure_status === 'ready' && hasReadyNonverbalPlan(topic)
    // Individual source-bound shopping shots do not consume a longform 2x2 grid.
    if(isManualShopping(topic))return hasReadyManualShoppingPrompts(topic)
    const structure = topic?.pregenerated_structure
    const scenes = Array.isArray(structure?.scenes) ? structure.scenes : []
    if (topic?.pregenerated_structure_status !== 'ready' || !structure || scenes.length === 0) return false
    if (String(structure.image_grid_prompt_status || '') !== 'ready') return false

    const grids = Array.isArray(structure.image_grid_prompts) ? structure.image_grid_prompts : []
    const expectedGridCount = Math.floor(scenes.length / 4) + (scenes.length % 4 ? 1 : 0)
    if (grids.length !== expectedGridCount) return false
    const seenGridPrompts = new Set<string>()
    const coveredSceneNumbers = new Set<string>()
    const fallbackMarkers = [
        'visualize the final narration beat',
        'distinct story beat with consistent characters and setting',
    ]
    for (const grid of grids) {
        const prompt = String(grid?.prompt || grid?.grid_prompt || '').trim()
        const sceneNumbers = Array.isArray(grid?.scene_numbers) ? grid.scene_numbers : []
        if (!prompt || sceneNumbers.length !== 4) return false
        const template = String(grid?.template || '')
        if (template && !['strict_2x2_v1', 'strict_2x2_compact_v1'].includes(template)) return false
        if (template === 'strict_2x2_compact_v1') {
            const panels = Array.isArray(grid?.panels) ? grid.panels : []
            if (panels.length !== 4) return false
            for (let index = 0; index < panels.length; index += 1) {
                const panelPrompt = String(panels[index]?.panel_prompt || panels[index]?.brief || '').trim()
                if (panelPrompt.length < 80 || fallbackMarkers.some(marker => panelPrompt.toLowerCase().includes(marker))) return false
                if (String(panels[index]?.scene_number || '') !== String(sceneNumbers[index] || '')) return false
            }
        }
        if (prompt.length < 420) return false
        for (const position of ['Top-Left', 'Top-Right', 'Bottom-Left', 'Bottom-Right']) {
            if (!prompt.includes(`Position: ${position}`)) return false
        }
        if (seenGridPrompts.has(prompt)) return false
        seenGridPrompts.add(prompt)
        for (const sceneNumber of sceneNumbers) coveredSceneNumbers.add(String(sceneNumber))
    }
    const seenImagePrompts = new Set<string>()
    return scenes.every((scene: any, index: number) => {
        const sceneNumber = Number(scene?.scene_order || scene?.scene_number || index + 1)
        const imagePrompt = String(scene?.image_prompt || '').trim()
        if (scene?.media_prompt_status !== 'ready' || imagePrompt.length < 120) return false
        if (fallbackMarkers.some(marker => imagePrompt.toLowerCase().includes(marker))) return false
        if (seenImagePrompts.has(imagePrompt)) return false
        seenImagePrompts.add(imagePrompt)
        const requiresVideo = scene?.video_prompt_required !== false && isStdVideoPromptScene(sceneNumber, topic)
        if (requiresVideo && !String(scene?.video_prompt || '').trim()) return false
        return coveredSceneNumbers.has(String(Number.isFinite(sceneNumber) ? sceneNumber : index + 1))
    })
}

export function hasPublishDescription(topic: PreparedTopicLike): boolean {
    const metadata = topic?.publish_metadata || topic?.progress_payload?.publish_metadata || {}
    return String(metadata?.description || '').trim().length > 0
}

export function isPreparedUserTopic(topic: PreparedTopicLike): boolean {
    const scriptReady = topic?.pregenerated_script_status === 'ready'
        && (isNonverbalProject(topic) ? hasReadyNonverbalPlan(topic) && !String(topic?.pregenerated_script || '').trim() : String(topic?.pregenerated_script || '').trim().length > 0)
    const structureReady = topic?.pregenerated_structure_status === 'ready'
        && Boolean(topic?.pregenerated_structure)

    return topic?.status === 'pending'
        && !String(topic?.assigned_at || '').trim()
        && String(topic?.generated_title || '').trim().length > 0
        && ((topic?.category_id !== null && topic?.category_id !== undefined)||hasReadyManualShoppingPrompts(topic))
        && scriptReady
        && structureReady
        && hasReadySceneMediaPrompts(topic)
        && hasPublishDescription(topic)
}

export function preparedTopicStatus(topic: PreparedTopicLike): 'ready' | 'not_ready' | 'claimed' {
    if (topic?.status === 'assigned' || String(topic?.assigned_at || '').trim()) return 'claimed'
    return isPreparedUserTopic(topic) ? 'ready' : 'not_ready'
}

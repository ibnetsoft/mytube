import { isNonverbalProject } from './stdNonverbal'
import { NextResponse } from 'next/server'
import { createClient, type User } from '@supabase/supabase-js'
import { isPreparedUserTopic } from './preparedTopic'
import { supabaseAdmin } from './supabaseAdmin'
import { rejectedStdSessions } from './stdRejectedSessionCache'
import {
    DEFAULT_15_MINUTE_SCENE_COUNT,
    buildSceneDurationSchedule,
    estimateRequiredSceneCount,
    getStandardSceneDuration,
    partitionScriptByExistingSceneBoundaries,
    stripGeneratedPlanningText,
} from './stdSubtitles'
import { calculateLongformPayoutByScenes } from './stdPayoutPolicy'
import { imageStyleLabelForPrompt, resolveCategoryImageStyle } from './categoryImageStyles'
import { STD_REQUIRED_CLIP_SCENE_END, isStdVideoPromptScene, stdRequiredVideoSceneCount } from './stdPolicy'
import { savedStdVisualStepStatus } from './stdVisualStepStatus'
import { shortsVideoPromptForScene, shortsSpokenScript, shortsSelectedVideoScenes } from './stdShortsProduction'
import { outputFormatForTopic } from './stdOutputFormat'

const getAuthClient = () => createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
)

export type StdRequester = {
    user: User
    profile: any
    authenticatedEmail?: string
    email: string
}

export type StdAuthResult =
    | { ok: true; requester: StdRequester }
    | { ok: false; response: NextResponse }

const SUPER_ADMIN_EMAIL = 'ejsh0519@naver.com'

function jsonError(error: string, status: number) {
    return NextResponse.json({ success: false, error }, { status })
}

function getCookieValue(req: Request, name: string): string {
    const cookieHeader = req.headers.get('cookie') || ''
    if (!cookieHeader) return ''
    const parts = cookieHeader.split(';')
    for (const part of parts) {
        const [rawName, ...rawValue] = part.trim().split('=')
        if (rawName === name) {
            return decodeURIComponent(rawValue.join('=') || '')
        }
    }
    return ''
}

function canImpersonate(requester: StdRequester): boolean {
    const email = String(requester.email || '').trim().toLowerCase()
    const metadata = requester.user?.app_metadata || {}
    const profile = requester.profile || {}
    return email === SUPER_ADMIN_EMAIL
        || metadata.is_superadmin === true
        || metadata.role === 'sub_admin'
        || profile.is_superadmin === true
        || profile.is_admin === true
}

export async function requireStdUser(req: Request): Promise<StdAuthResult> {
    const url = new URL(req.url, 'http://localhost')
    const impersonateQuery = url.searchParams.get('impersonate') || url.searchParams.get('email')
    const impersonateHeader = req.headers.get('x-impersonate-email')
    const targetImpersonateEmail = (impersonateHeader || impersonateQuery || '').trim().toLowerCase()

    const authHeader = req.headers.get('authorization') || ''
    const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : ''
    const cookieToken = getCookieValue(req, 'std_session_token')
    const token = bearerToken || cookieToken

    if (!token) return { ok: false, response: jsonError('Authentication required', 401) }
    // Legacy browser placeholders were never credentials. Reject locally rather
    // than contacting GoTrue again on every old tab's background observation.
    if(token.startsWith('std_impersonate_'))return {ok:false,response:jsonError('Session expired. Please sign in again.',401)}

    // 1. Try Desktop Session Token first (for existing AIR Studio users)
    const { getEmailFromDesktopToken } = await import('./desktopSession')
    const desktopEmail = getEmailFromDesktopToken(token)

    let authenticatedEmail = desktopEmail || ''
    let profile: any = null
    let userEmail: string = ''
    let userId: string = ''

    if (desktopEmail) {
        const { data, error } = await supabaseAdmin
            .from('profiles')
            .select('*')
            .eq('email', desktopEmail)
            .maybeSingle()

        if (!error && data) {
            profile = data
            userEmail = String(data.email || desktopEmail)
            userId = String(data.id || desktopEmail)
        }
    }

    // 2. Fallback to Supabase GoTrue Auth Token
    if (!profile) {
        if(rejectedStdSessions.has(token))return {ok:false,response:jsonError('Session expired. Please sign in again.',401)}
        const { data, error } = await getAuthClient().auth.getUser(token)
        if(error&&[400,401,403].includes(error.status||0))rejectedStdSessions.remember(token)
        const user = data?.user
        if (!error && user?.email) {
            authenticatedEmail = user.email
            userEmail = user.email
            userId = user.id
            const { data: pData } = await supabaseAdmin
                .from('profiles')
                .select('*')
                .or(`id.eq.${user.id},email.eq.${user.email}`)
                .maybeSingle()
            if (pData) {
                profile = pData
                userId = String(pData.id || user.id)
                userEmail = String(pData.email || user.email)
            }
        }
    }

    if (!profile) {
        // A server-signed desktop token may represent a development account
        // without a profile. Never turn an expired or invalid bearer token into
        // a different worker identity, because ownership checks then look like 404s.
        if (!desktopEmail) {
            return { ok: false, response: jsonError('Session expired. Please sign in again.', 401) }
        }
        const fallbackEmail = desktopEmail
        const fallbackId = userId || 'temp-worker-id'
        profile = {
            id: fallbackId,
            email: fallbackEmail,
            full_name: fallbackEmail.split('@')[0] || 'STD 작업자',
            membership_tier: 'std',
            is_approved: true,
            signup_status: 'approved',
        }
        userId = fallbackId
        userEmail = fallbackEmail
    }

    const requester: StdRequester = {
        authenticatedEmail,
        user: { id: userId || profile.id, email: userEmail || profile.email } as any,
        profile,
        email: userEmail || profile.email,
    }

    if (!targetImpersonateEmail || targetImpersonateEmail === requester.email.toLowerCase()) {
        return { ok: true, requester }
    }

    if (!canImpersonate(requester)) {
        return { ok: false, response: jsonError('Admin access required for impersonation', 403) }
    }

    const { data: pData } = await supabaseAdmin
        .from('profiles')
        .select('*')
        .eq('email', targetImpersonateEmail)
        .maybeSingle()

    const foundProfile = pData || {
        id: 'worker-' + targetImpersonateEmail,
        email: targetImpersonateEmail,
        full_name: targetImpersonateEmail.split('@')[0] || 'STD 작업자',
        membership_tier: 'std',
        is_approved: true,
        signup_status: 'approved',
    }

    return {
        ok: true,
        requester: {
            user: { id: foundProfile.id, email: targetImpersonateEmail } as any,
            profile: foundProfile,
            email: targetImpersonateEmail,
        },
    }
}

export function firstText(...values: any[]): string {
    return values.map((value) => String(value || '').trim()).find(Boolean) || ''
}

export function sceneVideoPrompt(scene: any): string {
    return firstText(scene?.video_prompt, scene?.motion_desc, scene?.flow_prompt, scene?.camera_motion)
}

export const MAX_VIDEO_PROMPT_SCENES = STD_REQUIRED_CLIP_SCENE_END

export function sceneNumber(scene: any, index: number): number {
    const value = Number(scene?.scene_order || scene?.scene_number || index + 1)
    return Number.isFinite(value) ? value : index + 1
}

export function sceneRequiresVideoPrompt(scene: any, index: number, topic?: any): boolean {
    if (scene?.video_prompt_required === false) return false
    return isStdVideoPromptScene(sceneNumber(scene, index), topic)
}

export function normalizeImageGridPrompts(structure: any): any[] {
    const grids = Array.isArray(structure?.image_grid_prompts) ? structure.image_grid_prompts : []
    return grids
        .map((grid: any, index: number) => ({
            grid_number: grid?.grid_number || index + 1,
            template: grid?.template || 'strict_2x2_v1',
            scene_numbers: Array.isArray(grid?.scene_numbers) ? grid.scene_numbers : [],
            scene_ids: Array.isArray(grid?.scene_ids) ? grid.scene_ids : [],
            panel_count: Number(grid?.panel_count || 4),
            shared_style: firstText(grid?.shared_style),
            panels: Array.isArray(grid?.panels) ? grid.panels : [],
            prompt: firstText(grid?.prompt, grid?.grid_prompt),
        }))
        .filter((grid: any) =>
            grid.prompt
            && grid.panel_count === 4
            && grid.scene_numbers.length === 4
        )
}

export function topicHasReadyImageGridPrompts(topic: any): boolean {
    const structure = topic?.pregenerated_structure || {}
    return normalizeImageGridPrompts(structure).length > 0
}

export function topicHasReadyScenePrompts(topic: any): boolean {
    const structure = topic?.pregenerated_structure || {}
    const scenes = Array.isArray(structure?.scenes) ? structure.scenes : []
    return scenes.length > 0
}

export function topicHasPublishDescription(topic: any): boolean {
    const metadata = topic?.publish_metadata || topic?.progress_payload?.publish_metadata || {}
    return Boolean(String(metadata?.description || metadata?.tags || '').trim().length > 0 || topic?.topic)
}

export function isPreparedStdTopic(topic: any): boolean {
    return isPreparedUserTopic(topic)
}

export function sceneImagePromptFromGrid(structure: any, scene: any, normalizedSceneNumber: number): string {
    const grids = Array.isArray(structure?.image_grid_prompts) ? structure.image_grid_prompts : []
    const sceneId = firstText(scene?.scene_id, scene?.id)
    for (const grid of grids) {
        const panels = Array.isArray(grid?.panels) ? grid.panels : []
        for (const panel of panels) {
            const panelSceneNumber = Number(panel?.scene_number)
            const panelSceneId = firstText(panel?.scene_id)
            const matchesNumber = Number.isFinite(panelSceneNumber) && panelSceneNumber === normalizedSceneNumber
            const matchesId = sceneId && panelSceneId && panelSceneId === sceneId
            if (!matchesNumber && !matchesId) continue
            const panelPrompt = firstText(panel?.panel_prompt, panel?.brief, panel?.prompt)
            if (!panelPrompt) continue
            const sharedStyle = firstText(grid?.shared_style)
            return firstText(
                sharedStyle ? `${sharedStyle}\nPanel image prompt: ${panelPrompt}` : panelPrompt,
                panelPrompt
            )
        }
    }
    const scriptBeat = firstText(
        scene?.script_excerpt,
        scene?.scene_situation,
        scene?.scene_summary,
        scene?.narration,
        scene?.visual_description,
        scene?.description
    )
    return scriptBeat ? `Image prompt: visualize this narration beat with the selected project style, consistent characters, no text, no captions: ${scriptBeat}` : ''
}

export function buildStdScenes(topic: any) {
    const struct = topic?.pregenerated_structure || {}
    const scenes = Array.isArray(struct?.scenes) ? struct.scenes : []
    const effectiveImageStyle = resolveCategoryImageStyle(
        topic?.categories?.name || topic?.category_name,
        topic?.assigned_image_style || topic?.categories?.default_image_style || struct?.image_style
    )
    const spokenScript = shortsSpokenScript(topic)
    const script = stripGeneratedPlanningText(spokenScript ?? (topic?.pregenerated_script || topic?.script || scenes
        .map((scene: any) => firstText(scene?.script_excerpt, scene?.scene_text, scene?.narration, scene?.description))
        .filter(Boolean)
        .join('\n\n')))
    const sceneCount = scenes.length > 0 ? scenes.length : estimateRequiredSceneCount(script)
    const partitioned = partitionScriptByExistingSceneBoundaries(script, scenes, sceneCount)
    const requestedDurationMinutes = Number(topic?.assigned_duration_minutes || topic?.recommended_duration_minutes || 15)
    const durationSchedule = buildSceneDurationSchedule(requestedDurationMinutes * 60)

    return Array.from({ length: sceneCount }, (_, index) => scenes[index] || {
        scene_number: index + 1,
        scene_order: index + 1,
        script_excerpt: partitioned[index] || '',
    })
        .map((scene: any, index: number) => {
            const sceneNumber = Number(scene?.scene_order || scene?.scene_number || index + 1)
            const normalizedSceneNumber = Number.isFinite(sceneNumber) ? sceneNumber : index + 1
            const requiresVideoPrompt = isStdVideoPromptScene(normalizedSceneNumber, topic)
            const videoPrompt = requiresVideoPrompt ? firstText(scene?.video_prompt, shortsVideoPromptForScene(topic,normalizedSceneNumber), sceneVideoPrompt(scene)) : ''
            const sceneText = firstText(
                spokenScript !== null ? scene?.scene_text : partitioned[index],
                scene?.script_excerpt,
                scene?.scene_text,
                scene?.scene_situation,
                scene?.scene_summary,
                scene?.narration,
                scene?.visual_description,
                scene?.description
            )
            const imagePrompt = firstText(
                scene?.image_prompt,
                sceneImagePromptFromGrid(struct, scene, normalizedSceneNumber)
            )
            const styleLockedImagePrompt = imagePrompt && !imagePrompt.toLowerCase().includes(effectiveImageStyle.toLowerCase())
                ? `${imageStyleLabelForPrompt(effectiveImageStyle)}\n${imagePrompt}`
                : imagePrompt
            return {
                scene_number: normalizedSceneNumber,
                scene_title: firstText(scene?.scene_title, scene?.title, `Scene ${index + 1}`),
                scene_text: isNonverbalProject(topic) ? '' : sceneText,
                duration_seconds: Number(scene?.duration_seconds || scene?.target_duration || (shortsSelectedVideoScenes(topic) !== null ? scene?.target_duration_seconds : 0))
                    || (durationSchedule.length === sceneCount
                        ? durationSchedule[normalizedSceneNumber - 1]?.duration_seconds
                        : getStandardSceneDuration(normalizedSceneNumber)),
                image_prompt: styleLockedImagePrompt,
                video_prompt: videoPrompt,
                visual_type: requiresVideoPrompt ? 'video' : 'image',
                video_prompt_required: requiresVideoPrompt,
                video_generation_mode: isNonverbalProject(topic) ? 'ae_joint_rig' : requiresVideoPrompt ? (topic?.pregenerated_structure?.production_mode==='flow_all_scenes'?'flow':'user_upload') : 'image',
                transition_to_next: requiresVideoPrompt
                    ? firstText(scene?.transition_to_next, scene?.video_keyframe_plan?.mode, 'cut')
                    : '',
                video_keyframe_plan: requiresVideoPrompt && scene?.video_keyframe_plan && typeof scene.video_keyframe_plan === 'object'
                    ? scene.video_keyframe_plan
                    : null,
                shot_hints: Array.isArray(scene?.shot_hints) ? scene.shot_hints : [],
                metadata: scene || {},
            }
        })
}

export function buildStdImageGridPrompts(topic: any) {
    const struct = topic?.pregenerated_structure || {}
    const existing = normalizeImageGridPrompts(struct)
    const scenes = buildStdScenes(topic)
    const effectiveImageStyle = resolveCategoryImageStyle(
        topic?.categories?.name || topic?.category_name,
        topic?.assigned_image_style || topic?.categories?.default_image_style || struct?.image_style
    )
    const requiredGridCount = Math.ceil((scenes.length || 0) / 4)
    if (existing.length >= requiredGridCount) return existing

    const generated = [...existing]
    for (let i = existing.length * 4; i < scenes.length; i += 4) {
        const chunk = scenes.slice(i, i + 4)
        const start = i + 1
        const end = Math.min(i + 4, scenes.length)
        const panelText = chunk
            .map((scene: any, idx: number) => `Panel ${idx + 1}: ${String(scene.scene_text || '').slice(0, 70)}...`)
            .join(' ')
        generated.push({
            grid_number: Math.floor(i / 4) + 1,
            label: `${start}-${end}`,
            scene_numbers: chunk.map((scene: any) => scene.scene_number),
            prompt: `2x2 Grid Scene ${start}~${end}: ${imageStyleLabelForPrompt(effectiveImageStyle)} Create a strict 2x2 grid layout with no borders, no margins, no text. ${panelText} Use the selected image style consistently, consistent characters, no captions, no logos.`,
        })
    }
    return generated
}

export function normalizeTopicSummary(topic: any) {
    const category = topic?.categories || {}
    const structure = topic?.pregenerated_structure || topic?.structure || {}
    const scenes = buildStdScenes(topic)
    const sceneCount = scenes.length || DEFAULT_15_MINUTE_SCENE_COUNT
    const inferredDurationMinutes = (() => {
        const rawScenes = Array.isArray(structure?.scenes) ? structure.scenes : []
        const totalSeconds = rawScenes.reduce((sum: number, scene: any) => {
            const seconds = Number(scene?.duration_seconds || scene?.target_duration || 0)
            return Number.isFinite(seconds) && seconds > 0 ? sum + seconds : sum
        }, 0)
        return totalSeconds > 0 ? Math.max(1, Math.ceil(totalSeconds / 60)) : null
    })()
    const structureImageStyle = firstText(structure?.image_style)
    const categoryImageStyle = resolveCategoryImageStyle(category.name || topic.category_name, category.default_image_style)
    const estimatedPayout = calculateLongformPayoutByScenes(sceneCount)
    const requiredVideoSceneCount = stdRequiredVideoSceneCount(topic)
    const outputFormat = outputFormatForTopic(topic)
    const shopping = outputFormat.mode === 'shorts' && structure.shopping_video_plan?.contract === 'shopping_shorts_plan/v1'
    const targetSeconds = Number(structure.shorts_production?.target_seconds)
    return {
        id: topic.id,
        topic: firstText(topic.generated_title, topic.topic),
        generated_title: firstText(topic.generated_title, topic.topic),
        topic_en: firstText(topic.topic_en),
        topic_vi: firstText(topic.topic_vi),
        topic_th: firstText(topic.topic_th),
        title_translations: topic.title_translations || topic.progress_payload?.title_translations
            || structure?.title_translations || topic.publish_metadata?.title_translations || {},
        category_name: shopping ? '쇼핑 쇼츠' : category.name || topic.category_name || '옛날이야기',
        output_format: outputFormat,
        duration_seconds: outputFormat.mode === 'shorts' && targetSeconds > 0 ? targetSeconds : null,
        category_id: topic.category_id,
        language: topic.language || category.language || 'ko',
        assigned_duration_minutes: topic.assigned_duration_minutes || topic.recommended_duration_minutes || inferredDurationMinutes,
        estimated_payout: estimatedPayout,
        estimated_payout_usdt: estimatedPayout,
        script_style: topic.assigned_script_style || category.default_script_style || 'default',
        image_style: topic.assigned_image_style || categoryImageStyle || structureImageStyle || 'realistic',
        scene_count: sceneCount,
        required_video_scene_count: requiredVideoSceneCount,
        video_scenes: requiredVideoSceneCount,
        video_not_required: savedStdVisualStepStatus(topic).videoNotRequired,
        pregenerated_script: topic.pregenerated_script || topic.script || '',
        pregenerated_structure: structure,
        publish_metadata: topic.publish_metadata || null,
        created_at: topic.created_at,
    }
}

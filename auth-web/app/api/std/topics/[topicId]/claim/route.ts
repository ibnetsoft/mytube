import { topicThumbnailPayloads, restoreTopicThumbnail } from '@/lib/stdTopicThumbnail'
import { isNonverbalProject } from '@/lib/stdNonverbal'
import { attachSfxAssets, sharedSfxCatalog } from '@/lib/stdAiSfx'
import { NextResponse } from 'next/server'
import { stripPostworkDirection } from '@/lib/stdUserWebPayload'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import {
    buildStdImageGridPrompts,
    buildStdScenes,
    firstText,
    isPreparedStdTopic,
    normalizeTopicSummary,
    requireStdUser,
} from '@/lib/stdWeb'
import { syncStdProjectToLegacy } from '@/lib/stdLegacySync'
import { protectCharacterReferenceUrls } from '@/lib/stdCharacterProtection'
import { parseClaimAeSceneDelivery, resolveClaimAeSceneDelivery } from '@/lib/stdAeSceneDelivery'
import { isAvailablePendingTopic } from '@/lib/stdTopicEligibility'
import { outputFormatForTopic, outputSubtitleDefaults } from '@/lib/stdOutputFormat'
import { shortsRenderSettingsForNewTopic } from '@/lib/stdShortsProduction'

export const dynamic = 'force-dynamic'

function toProjectSceneRow(scene: any, projectId: string) {
    const sceneNumber = Number(scene?.scene_number || scene?.scene_order || 0)
    const metadata = {
        ...(scene?.metadata && typeof scene.metadata === 'object' ? scene.metadata : {}),
        scene_id: scene?.scene_id || scene?.id || null,
        scene_order: scene?.scene_order || sceneNumber || null,
        duration_seconds: scene?.duration_seconds || scene?.target_duration || null,
        target_duration: scene?.target_duration || null,
        video_prompt_required: scene?.video_prompt_required ?? null,
        transition_to_next: scene?.transition_to_next || scene?.video_keyframe_plan?.mode || 'cut',
        video_keyframe_plan: scene?.video_keyframe_plan && typeof scene.video_keyframe_plan === 'object'
            ? scene.video_keyframe_plan
            : null,
        scene_summary: scene?.scene_summary || null,
        scene_situation: scene?.scene_situation || null,
        scene_emotion: scene?.scene_emotion || null,
        scene_purpose: scene?.scene_purpose || null,
        retention_hook: scene?.retention_hook || null,
        media_prompt_status: scene?.media_prompt_status || null,
        image_url: scene?.image_url || null,
    }
    return {
        project_id: projectId,
        scene_number: Number.isFinite(sceneNumber) && sceneNumber > 0 ? sceneNumber : 1,
        scene_title: firstText(scene?.scene_title, scene?.scene_summary, scene?.title),
        scene_text: firstText(scene?.scene_text, scene?.narration, scene?.script_excerpt, scene?.description),
        image_prompt: firstText(scene?.image_prompt),
        video_prompt: firstText(scene?.video_prompt),
        shot_hints: Array.isArray(scene?.shot_hints) ? scene.shot_hints : [],
        asset_status: ['missing', 'partial', 'ready', 'needs_review'].includes(String(scene?.asset_status || ''))
            ? String(scene.asset_status)
            : 'missing',
        metadata,
    }
}

function isOldStoryCategory(topic: any): boolean {
    const categoryName = String(
        topic?.categories?.name
        || topic?.category_name
        || topic?.progress_payload?.category_name
        || ''
    ).trim()
    return categoryName === '옛날이야기'
}

function defaultSubtitleRenderSettings(topic: any) {
    if (!isOldStoryCategory(topic)) return {}
    return {
        subtitle_font_family: 'ChosunIlboMyungjo',
        subtitle_stroke_color: '#000000',
        subtitle_stroke_width: 8,
    }
}

async function ensureProjectScenes(projectId: string, topic: any) {
    const { data: existingScenes, error: existingScenesError } = await supabaseAdmin
        .from('std_project_scenes')
        .select('id')
        .eq('project_id', projectId)
        .limit(1)
    if (existingScenesError) throw existingScenesError
    if (existingScenes && existingScenes.length > 0) {
        return { sceneCount: existingScenes.length, inserted: false }
    }

    const scenes = buildStdScenes(topic).map((scene: any) => toProjectSceneRow(scene, projectId))
    if (scenes.length > 0) {
        const { error: scenesError } = await supabaseAdmin.from('std_project_scenes').insert(scenes)
        if (scenesError) throw scenesError
    }
    return { sceneCount: scenes.length, inserted: true }
}

export async function POST(req: Request, { params }: { params: { topicId: string } }) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response

    let requestedDelivery
    try {
        requestedDelivery = parseClaimAeSceneDelivery(await req.text())
    } catch (error: any) {
        return NextResponse.json({ success: false, error: error.message }, { status: 400 })
    }

    const topicId = Number(params.topicId)
    if (!Number.isFinite(topicId)) {
        return NextResponse.json({ success: false, error: 'Invalid topic id' }, { status: 400 })
    }

    const { requester } = auth
    const { data: topicRows, error: topicError } = await supabaseAdmin
        .from('topics_queue')
        .select('*, categories(*)')
        .eq('id', topicId)
        .limit(1)

    if (topicError) return NextResponse.json({ success: false, error: topicError.message }, { status: 500 })
    const topic = (topicRows || [])[0]
    if (!topic) return NextResponse.json({ success: false, error: 'Topic not found' }, { status: 404 })

    const { data: existingProject, error: existingProjectError } = await supabaseAdmin
        .from('std_projects')
        .select('*')
        .eq('topic_queue_id', topicId)
        .limit(1)
        .maybeSingle()
    if (existingProjectError) {
        return NextResponse.json({ success: false, error: existingProjectError.message }, { status: 500 })
    }
    if (existingProject) {
        if (String(existingProject.employee_email || '').toLowerCase() === requester.email.toLowerCase()) {
            try {
                const sceneResult = await ensureProjectScenes(existingProject.id, topic)
                return NextResponse.json({ success: true, project: restoreTopicThumbnail(existingProject, topic), scene_count: sceneResult.sceneCount, recovered: sceneResult.inserted })
            } catch (recoverError: any) {
                return NextResponse.json({ success: false, error: recoverError.message || 'Failed to recover existing project scenes' }, { status: 500 })
            }
        }
        return NextResponse.json({
            success: false,
            error: 'Topic already claimed',
            project_id: existingProject.id,
            employee_email: existingProject.employee_email,
        }, { status: 409 })
    }
    if (!isAvailablePendingTopic(topic, requester.email)) {
        return NextResponse.json({ success: false, error: 'Topic is already claimed or reserved for another user' }, { status: 409 })
    }
    if (!isPreparedStdTopic(topic)) {
        return NextResponse.json({ success: false, error: 'Topic is not ready for STD web claim' }, { status: 409 })
    }

    // Resolve new-project defaults before claiming the topic. Explicit prepared
    // settings win; no existing project is migrated when it is reopened.
    let outputFormat, shortsRenderSettings
    try {
        outputFormat = outputFormatForTopic(topic)
        shortsRenderSettings = shortsRenderSettingsForNewTopic(topic)
    } catch (error: any) {
        return NextResponse.json({ success: false, error: error.message }, { status: 400 })
    }

    const imageGridPrompts = buildStdImageGridPrompts(topic)
    const aeSceneDelivery = resolveClaimAeSceneDelivery(topic.pregenerated_structure, requestedDelivery)
    const projectStructure = { ...(topic.pregenerated_structure || {}), ae_scene_delivery: aeSceneDelivery }
    const preparedSubtitles = Array.isArray(topic.progress_payload?.subtitles)
        ? topic.progress_payload.subtitles
        : []
    const preparedSubtitleTranslations = topic.progress_payload?.subtitle_translations
        && typeof topic.progress_payload.subtitle_translations === 'object'
        && !Array.isArray(topic.progress_payload.subtitle_translations)
        ? topic.progress_payload.subtitle_translations
        : {}
    let claimQuery = supabaseAdmin
        .from('topics_queue')
        .update({
            status: 'assigned',
            assigned_employee_email: requester.email,
            assigned_at: new Date().toISOString(),
        })
        .eq('id', topicId)
        .eq('status', 'pending')
        .is('assigned_at', null)
    claimQuery = topic.assigned_employee_email == null
        ? claimQuery.is('assigned_employee_email', null)
        : claimQuery.eq('assigned_employee_email', topic.assigned_employee_email)
    const { data: patchedRows, error: patchError } = await claimQuery.select('id')

    if (patchError) return NextResponse.json({ success: false, error: patchError.message }, { status: 500 })
    if (!patchedRows || patchedRows.length === 0) {
        return NextResponse.json({ success: false, error: 'Topic already claimed' }, { status: 409 })
    }

    const summary = normalizeTopicSummary(topic)
    const subtitleDefaults = defaultSubtitleRenderSettings(topic)
    const thumbnail = topicThumbnailPayloads(topic)
    const { data: project, error: projectError } = await supabaseAdmin
        .from('std_projects')
        .insert({
            topic_queue_id: topic.id,
            user_id: requester.user.id,
            employee_email: requester.email,
            title: summary.topic,
            category_id: topic.category_id,
            language: summary.language,
            status: 'claimed',
            assigned_duration_minutes: summary.assigned_duration_minutes,
            estimated_payout: summary.estimated_payout,
            script_style: summary.script_style,
            image_style: summary.image_style,
            source_payload: topic,
            project_payload: {
                production_mode: isNonverbalProject(topic) ? 'nonverbal_preschool' : (topic.pregenerated_structure?.production_mode || 'standard'),
                action_script: topic.progress_payload?.action_script || '',
                script: firstText(topic.pregenerated_script),
                original_worker_script: firstText(topic.pregenerated_script),
                structure: projectStructure,
                subtitles: preparedSubtitles,
                subtitles_saved: preparedSubtitles.length > 0,
                subtitle_translations: preparedSubtitleTranslations,
                ae_scene_delivery: aeSceneDelivery,
                character_anchors: topic.pregenerated_structure?.character_anchors || topic.progress_payload?.character_anchors || {},
                supporting_characters: topic.pregenerated_structure?.supporting_characters || topic.progress_payload?.supporting_characters || [],
                image_grid_prompts: imageGridPrompts,
                image_style: summary.image_style,
                main_character: topic.progress_payload?.main_character || topic.pregenerated_structure?.main_character || null,
                publish_metadata: topic.publish_metadata || topic.progress_payload?.publish_metadata || {},
                audio_url: topic.pregenerated_audio_url || topic.progress_payload?.pregenerated_audio_url || null,
                tts_url: topic.pregenerated_audio_url || topic.progress_payload?.pregenerated_audio_url || null,
                tts_provider: null,
                tts_speed: topic.progress_payload?.tts_speed || 1,
                thumbnail_hook_texts: topic.progress_payload?.thumbnail_hook_texts || [],
                thumbnail_hook_reasoning: topic.progress_payload?.thumbnail_hook_reasoning || '',
                thumbnail_image_prompt: topic.progress_payload?.thumbnail_image_prompt || '',
                ...thumbnail.project_payload,
                render_settings: { ...outputSubtitleDefaults(outputFormat.aspect_ratio), ...subtitleDefaults, ...shortsRenderSettings, output_format: outputFormat,
                    ae_scene_delivery: aeSceneDelivery, ...(isNonverbalProject(topic) ? { speech_enabled:false, subtitles_enabled:false, worker_tts_enabled:false } : {}) },
            },
            progress_payload: {
                scene_count: summary.scene_count,
                image_grid_prompt_count: imageGridPrompts.length,
                ready_scene_count: 0,
                main_character: topic.progress_payload?.main_character || topic.pregenerated_structure?.main_character || null,
                has_tts_audio: Boolean(topic.pregenerated_audio_url || topic.progress_payload?.pregenerated_audio_url),
                tts_completed: Boolean(topic.pregenerated_audio_url || topic.progress_payload?.pregenerated_audio_url),
                tts_provider: null,
                tts_speed: topic.progress_payload?.tts_speed || 1,
                thumbnail_hook_texts: topic.progress_payload?.thumbnail_hook_texts || [],
                thumbnail_hook_reasoning: topic.progress_payload?.thumbnail_hook_reasoning || '',
                thumbnail_image_prompt: topic.progress_payload?.thumbnail_image_prompt || '',
                ...thumbnail.project_payload,
                ...thumbnail.progress_payload,
            },
        })
        .select('*')
        .single()

    if (projectError) {
        await supabaseAdmin
            .from('topics_queue')
            .update({
                status: 'pending',
                assigned_employee_email: topic.assigned_employee_email,
                assigned_at: null,
            })
            .eq('id', topicId)
            .eq('assigned_employee_email', requester.email)
        return NextResponse.json({ success: false, error: projectError.message }, { status: 500 })
    }

    await supabaseAdmin
        .from('user_topic_recommendations')
        .update({ is_claimed: true, claimed_at: new Date().toISOString() })
        .eq('topic_queue_id', topicId)

    let sceneCount = 0
    try {
        const sceneResult = await ensureProjectScenes(project.id, topic)
        sceneCount = sceneResult.sceneCount
    } catch (scenesError: any) {
        return NextResponse.json({ success: false, error: scenesError.message }, { status: 500 })
    }

    try {
        await syncStdProjectToLegacy(project.id)
    } catch (syncError: any) {
        console.error('[STD Claim] legacy sync failed:', syncError?.message)
    }

    const sfxPlan = topic.pregenerated_structure?.sfx_plan
    if (sfxPlan?.version === 'codex-sfx-v1') {
        try {
            const cues = await attachSfxAssets(project.id, sfxPlan.cues || [], await sharedSfxCatalog())
            project.project_payload.render_settings = { ...project.project_payload.render_settings,
                sfx_cues: cues, sfx_plan: { status: sfxPlan.status, script_version: sfxPlan.script_version } }
            const savedPlan = await supabaseAdmin.from('std_projects').update({ project_payload: project.project_payload }).eq('id', project.id)
            if (savedPlan.error) throw savedPlan.error
        } catch (error) {
            console.error('New project SFX import failed', error)
            project.project_payload.render_settings = { ...project.project_payload.render_settings,
                sfx_plan: { status: 'failed', error: '효과음 구성을 다시 실행해 주세요.' } }
        }
    }

    return NextResponse.json(stripPostworkDirection({
        success: true,
        project: {
            ...project,
            project_payload: protectCharacterReferenceUrls(project.project_payload, project.id),
            source_payload: protectCharacterReferenceUrls(project.source_payload, project.id),
            progress_payload: protectCharacterReferenceUrls(project.progress_payload, project.id),
        },
        scene_count: sceneCount,
    }))
}

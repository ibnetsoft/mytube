/** Project output is independent of whether camera/effects are enabled. */
export type OutputAspect = '16:9' | '9:16' | '1:1'
export type OutputFormat = { version: 1; mode: 'longform' | 'shorts'; aspect_ratio: OutputAspect }

export function normalizeOutputFormat(value: any): OutputFormat {
    if (value?.version !== 1 || !['longform', 'shorts'].includes(value.mode)
        || !['16:9', '9:16', '1:1'].includes(value.aspect_ratio)
        || (value.mode === 'shorts' && !['9:16','1:1'].includes(value.aspect_ratio))) {
        throw new Error('영상 모드와 출력 비율을 확인해 주세요.')
    }
    return { version: 1, mode: value.mode, aspect_ratio: value.aspect_ratio }
}

export function outputFormatForProject(project: any, fallback: OutputAspect = '16:9'): OutputFormat {
    const payload = project?.project_payload || {}
    const settings = payload.render_settings || {}
    if (settings.output_format) return normalizeOutputFormat(settings.output_format)
    // Incremental script delivery stores new-production settings in structure.
    const planned = payload.structure?.render_settings?.output_format
    if (planned) return normalizeOutputFormat(planned)
    // Preserve legacy projects exactly: a disabled motion draft never changed
    // their output. Category labels/global preferences must not recast old work.
    const motion = settings.motion
    const comic = settings.comic ?? payload.structure?.comic_plan?.render_settings
    const aspect = motion?.enabled && ['16:9', '9:16'].includes(motion.aspect) ? motion.aspect
        : comic?.version === 1 && comic.mode === 'webtoon_video' ? '9:16' : fallback
    return { version: 1, mode: aspect === '9:16' ? 'shorts' : 'longform', aspect_ratio: aspect }
}

/** Called only when creating a new project, never to migrate existing records. */
export function outputFormatForTopic(topic: any): OutputFormat {
    const saved = topic?.pregenerated_structure?.render_settings?.output_format
        ?? topic?.progress_payload?.render_settings?.output_format
    if (saved) return normalizeOutputFormat(saved)
    const comic = topic?.pregenerated_structure?.comic_plan?.render_settings
    const shorts = topic?.categories?.video_type === 'shorts' || topic?.video_type === 'shorts'
        || (comic?.version === 1 && comic.mode === 'webtoon_video')
    return { version: 1, mode: shorts ? 'shorts' : 'longform', aspect_ratio: shorts ? '9:16' : '16:9' }
}

export function outputDimensions(aspect: OutputAspect) {
    return aspect === '9:16' ? { width: 1080, height: 1920 } : aspect === '1:1' ? {width:1080,height:1080} : { width: 1920, height: 1080 }
}

export function outputSubtitleDefaults(aspect: OutputAspect) {
    return aspect === '9:16' ? { subtitle_pos_y: 20, subtitle_max_chars: '20' } : {}
}

export function settingsWithOutputFormat(settings: Record<string, any>, format: OutputFormat): Record<string, any> {
    const clean = normalizeOutputFormat(format)
    if (settings.motion?.edit_mode === 'horizontal_webtoon' && clean.aspect_ratio !== '16:9') {
        throw new Error('가로 웹툰 컷 모드를 해제한 뒤 세로 비율을 선택해 주세요.')
    }
    return { ...outputSubtitleDefaults(clean.aspect_ratio), ...settings, output_format: clean,
        ...(settings.motion ? { motion: { ...settings.motion, aspect: clean.aspect_ratio } } : {}) }
}

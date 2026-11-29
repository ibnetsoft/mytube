export function motionOutputStatus(job: any) {
    const nativeWuxia = Boolean(job.required_worker_contract || job.input_worker_contract || job.state === 'awaiting_worker_update')
    const results = Array.isArray(job.results) ? job.results : []
    const count = job.state === 'awaiting_worker_update' ? 0 : nativeWuxia
        ? results.filter((r: any) => r.ambient_renderer === 'ambient_loop/v1' && r.adobe_flat_renderer === 'adobe_flat_scene/v1' && !r.source_passthrough).length
        : results.length
    return {
        native_wuxia: nativeWuxia,
        reviewed_scenes: count,
        rendered_scenes: results.filter((result: any) => typeof result.sha256 === 'string' && result.sha256 === result.review?.render_sha256).length,
        effect_pending_scenes: results.filter((result: any) => Array.isArray(result.authored_ae?.issues) && result.authored_ae.issues.length).length,
        error: job.state === 'awaiting_worker_update'
            ? '저장된 무협 연출을 실행하려면 렌더 워커 업데이트가 필요합니다. 원본과 음성은 보존되어 있습니다.'
            : job.error,
    }
}

export type MotionActivity = { scene_number: number; scene_title: string; action: string; effects: string[] }

export function motionActivity(job: any): MotionActivity | null {
    const active = job.current_activity
    if (job.state !== 'processing' || !Number.isSafeInteger(active?.scene_number) || active.scene_number < 1 || typeof active.action !== 'string') return null
    return { scene_number: active.scene_number, scene_title: String(active.scene_title || '').slice(0, 160),
        action: active.action.slice(0, 160), effects: (Array.isArray(active.effects) ? active.effects : [])
            .filter((name: unknown): name is string => typeof name === 'string' && Boolean(name.trim()))
            .slice(0, 16).map((name: string) => name.slice(0, 110)) }
}

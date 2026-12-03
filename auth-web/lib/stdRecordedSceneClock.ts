export function narrationForSceneClock(project: any, assets: any[], matchesRevision: (asset: any) => boolean = () => true): { asset?: any, error?: string } {
    const active = assets.filter(a => a.asset_type === 'audio' && ['uploaded', 'assigned'].includes(a.status)
        && !['bgm', 'sfx', 'background'].includes(a.metadata?.audio_role) && matchesRevision(a))
    const payload = project.project_payload || {}, progress = project.progress_payload || {}
    const url = String(payload.audio_url || payload.tts_url || '')
    const urlId = url.match(/[?&]assetId=([^&]+)/)?.[1]
    const ids = [progress.tts_asset_id, urlId && decodeURIComponent(urlId)].filter(Boolean).map(String)
    if (new Set(ids).size > 1) return { error: '확정 음성 ID와 음성 URL이 서로 다릅니다.' }
    const asset = ids.length ? active.find(a => String(a.id) === ids[0]) : active.length === 1 ? active[0] : null
    if (!asset) return { error: active.length > 1
        ? '전체 확정 음성이 여러 개입니다. 사용할 음성을 하나로 지정해 주세요.'
        : ids.length ? '선택된 전체 확정 음성 파일을 찾을 수 없습니다.' : '전체 확정 음성이 저장되지 않았습니다.' }
    return { asset }
}

export function recordedSceneClockEnd(audio: any, allowRecordedTail = false) {
    const speechEnd = Number(audio?.metadata?.subtitle_timeline?.at(-1)?.end) || 0
    const length = Number(audio?.metadata?.duration_seconds)
    return allowRecordedTail && /^[a-f0-9]{64}$/.test(String(audio?.metadata?.sha256 || ''))
        && Array.isArray(audio?.metadata?.scene_timing_starts) && Number.isFinite(length) && length >= speechEnd
        ? length : speechEnd
}

export function lipSyncSceneStarts(project: any, scenes: any[], audio: any, allowRecordedTail = false): number[] {
    const subtitles = (project.project_payload?.subtitles || []).map((s: any) => ({ ...s, start: Number(s.start ?? s.start_num ?? s.start_time), end: Number(s.end ?? s.end_num ?? s.end_time), scene_number: Number(s.scene_number ?? s.scene ?? s.sceneNumber) }))
    const timeline = audio?.metadata?.subtitle_timeline || []
    const total = recordedSceneClockEnd(audio, allowRecordedTail)
    const explicit=audio?.metadata?.scene_timing_starts
    if (explicit != null) {
        if (!Array.isArray(explicit) || explicit.length !== scenes.length || explicit.some((v:any,i:number)=>
            typeof v!=='number'||!Number.isFinite(v)||v<0||v>=total||(i>0&&v<=explicit[i-1])) || Math.abs(explicit[0]||0)>.001)
            throw new Error('확정 음성의 씬별 재생시간을 확인해 주세요.')
        subtitles.forEach((row:any,i:number)=>{
            const index=scenes.findIndex((scene:any)=>Number(scene.scene_number)===row.scene_number)
            const end=explicit[index+1]??total
            if(index<0||timeline[i].start<explicit[index]-.001||timeline[i].end>end+.001)
                throw new Error(`${row.scene_number}번 씬의 확정 음성이 씬 시간과 맞지 않습니다.`)
        })
        return [...explicit]
    }
    // Allocate silent scenes only after the preceding recorded speech has ended.
    const starts: (number | null)[] = scenes.map(s => {
        const indices = subtitles.map((t: any, i: number) => Number(t.scene_number) === Number(s.scene_number) ? i : -1).filter((i: number) => i >= 0)
        return indices.length ? timeline[indices[0]].start : null
    })
    if (starts.length && starts[0] == null) starts[0] = 0
    for (let i = 0; i < starts.length; i++) {
        if (starts[i] != null) continue
        const left = i - 1
        let right = i
        while (right < starts.length && starts[right] == null) right++
        const end = right < starts.length ? starts[right]! : total
        const previousEnds = subtitles.flatMap((t: any, k: number) => Number(t.scene_number) === Number(scenes[left].scene_number) ? [Number(timeline[k]?.end)] : [])
        const speechEnd = Math.max(starts[left]!, ...previousEnds.filter(Number.isFinite))
        if (speechEnd > end + .001) throw new Error('Recorded speech overlaps the next scene')
        const gapStart = Math.min(end, speechEnd)
        for (let j = i; j < right; j++) starts[j] = gapStart + (end - gapStart) * (j - i) / (right - i)
        i = right - 1
    }
    return starts as number[]
}

/** User-web assets have already been filtered to the project's content revision. */
export function recordedSceneClocks(project: any, scenes: any[], assets: any[]) {
    const clocks = new Map<number, {start:number; duration:number}>()
    try {
        const { asset } = narrationForSceneClock(project, assets)
        if (!asset?.metadata?.subtitle_timeline?.length) return clocks
        const starts = lipSyncSceneStarts(project, scenes, asset, true)
        const end = recordedSceneClockEnd(asset, true)
        scenes.forEach((scene, index) => {
            const seconds = (starts[index + 1] ?? end) - (index === 0 ? 0 : starts[index])
            if (Number.isFinite(seconds) && seconds > 0) clocks.set(Number(scene.scene_number), {start:index===0?0:starts[index],duration:seconds})
        })
    } catch {
        // The editor can open before the final recording matches the current scene list.
    }
    return clocks
}

export function recordedSceneDurations(project: any, scenes: any[], assets: any[]): Map<number, number> {
    return new Map(Array.from(recordedSceneClocks(project,scenes,assets), ([n,clock])=>[n,clock.duration]))
}

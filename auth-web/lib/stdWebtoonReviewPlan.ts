import { validateSourceText } from './stdWebtoonSourceText'
/** The same source/voice-bound review contract is checked again by the AE worker. */
export const WEBTOON_REVIEW = 'webtoon_review/v1'
export const reviewEnabled = (project: any) => project?.project_payload?.render_settings?.webtoon_review?.contract === WEBTOON_REVIEW
export const reviewRect = (r: any): r is number[] => Array.isArray(r) && r.length === 4 && r.every(n => typeof n === 'number' && Number.isFinite(n)) && r[0] >= 0 && r[1] >= 0 && r[2] > .001 && r[3] > .001 && r[0] + r[2] <= 1.000001 && r[1] + r[3] <= 1.000001
const inside = (a: number[], b: number[]) => a[0] >= b[0] - 1e-6 && a[1] >= b[1] - 1e-6 && a[0] + a[2] <= b[0] + b[2] + 1e-6 && a[1] + a[3] <= b[1] + b[3] + 1e-6
const overlaps = (a: number[], b: number[]) => Math.min(a[0] + a[2], b[0] + b[2]) > Math.max(a[0], b[0]) && Math.min(a[1] + a[3], b[1] + b[3]) > Math.max(a[1], b[1])
const evidence = (s: any) => typeof s === 'string' && s.trim().length > 0 && s.length <= 2000

export function validateReviewPlan(plan: any, duration: number, subtitles: any[], sourceIds: string[], soundIds: string[] = []) {
    const r = plan?.review
    const fail = (message: string): never => { throw Error(`웹툰 리뷰 연출: ${message}`) }
    if (!r || r.contract !== WEBTOON_REVIEW || !Number.isFinite(duration) || duration <= 0 || !Array.isArray(r.sources) || r.sources.length !== sourceIds.length || !sourceIds.length || sourceIds.length > 8 || new Set(sourceIds).size !== sourceIds.length) fail('원본 목록을 확인하세요.')
    const seen = new Set<string>()
    const clock = (rows:any[]) => rows.map(row=>[row.text,row.start,row.end])
    if (!Array.isArray(r.subtitles) || JSON.stringify(clock(r.subtitles)) !== JSON.stringify(clock(subtitles)) || !Array.isArray(r.sound_ids) || r.sound_ids.some((id: string) => !soundIds.includes(id))) fail('확정 대사 또는 효과음 원본이 변경되었습니다.')
    for (const s of r.sources) {
        if (!sourceIds.includes(s.id) || seen.has(s.id) || !/^[a-f0-9]{64}$/.test(s.sha256) || !Array.isArray(s.protected_regions) || s.protected_regions.length > 64 || !s.protected_regions.every(reviewRect)) fail('원본 해시와 보호 영역을 확인하세요.')
        seen.add(s.id)
    }
    if(r.source_text)validateSourceText(r.source_text,subtitles,Object.fromEntries(r.sources.map((s:any)=>[s.id,s.sha256])))
    for (const shot of plan.shots) {
        if (!evidence(shot.reason)) fail('컷 선택 이유가 없습니다.')
        for (const p of shot.panels) if (!seen.has(p.source_id)) fail('선택하지 않은 원본입니다.')
    }
    const interval = (c: any) => typeof c.start === 'number' && typeof c.end === 'number' && Number.isFinite(c.start + c.end) && c.start >= 0 && c.end > c.start && c.end <= duration + 1e-6
    const anchored = (c: any) => Number.isInteger(c.subtitle_index) && subtitles[c.subtitle_index] && typeof c.text === 'string' && c.text.trim().length > 0 && subtitles[c.subtitle_index].text.includes(c.text) && c.start >= subtitles[c.subtitle_index].start - .04 && c.start <= subtitles[c.subtitle_index].end
    if (!Array.isArray(r.captions) || r.captions.length > 24 || !Array.isArray(r.bubbles) || r.bubbles.length > 96 || !Array.isArray(r.sounds) || r.sounds.length > 12 || !Array.isArray(r.quality_notes) || r.quality_notes.length > 30 || !r.quality_notes.every(evidence)) fail('연출 목록과 품질 메모를 확인하세요.')
    for (const [i, c] of r.captions.entries()) {
        if (!interval(c) || !anchored(c) || c.text.length > 48 || c.end - c.start < .6 || c.end - c.start > 3.2 || c.position !== 'bottom' || !['white', 'yellow', 'red'].includes(c.color) || !evidence(c.reason)) fail('강조 자막은 실제 대사와 읽는 시간에 연결해야 합니다.')
        if (r.captions.slice(0, i).some((p: any) => c.start < p.end && c.end > p.start)) fail('강조 자막이 겹칩니다.')
    }
    for (const c of r.bubbles) {
        const shot = plan.shots[c.shot_index], panel = shot?.panels?.[c.panel_index], source = r.sources.find((s: any) => s.id === panel?.source_id)
        if (!Number.isInteger(c.shot_index) || !Number.isInteger(c.panel_index) || !panel || !source || !reviewRect(c.box) || !inside(c.box, panel.crop) || !interval(c) || !anchored(c) || !evidence(c.reason) || c.start < shot.start * duration || c.end > shot.end * duration + 1e-6 || source.protected_regions.some((b: number[]) => overlaps(c.box, b))) fail('말풍선 글자 영역·화자·시점 또는 얼굴 보호를 확인하세요.')
    }
    for (const c of r.sounds) if (!soundIds.includes(c.asset_id) || !interval(c) || c.end - c.start > 2 || !evidence(c.reason) || !['caption', 'reveal', 'cut'].includes(c.event) || !r.captions.some((v: any) => c.event === 'caption' && Math.abs(v.start - c.start) < .05) && !r.bubbles.some((v: any) => c.event === 'reveal' && Math.abs(v.start - c.start) < .05) && !plan.shots.some((v: any) => c.event === 'cut' && Math.abs(v.start * duration - c.start) < .05)) fail('효과음을 실제 편집 사건과 등록된 파일에 연결하세요.')
    return plan
}

export function reviewSoundCues(scenes: any[]) {
    return scenes.flatMap(scene => (scene.webtoon?.plan?.review?.sounds || []).map((c: any, index: number) => ({
        id: `webtoon-review-${scene.number}-${index}`, source: WEBTOON_REVIEW, scene_number: scene.number,
        asset_id: c.asset_id, start: scene.start + c.start, duration: c.end - c.start, volume_db: -18, enabled: true, label: c.reason,
    })))
}

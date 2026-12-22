import { createHash } from 'node:crypto'

export const BLENDER_CONTRACT = 'blender_scene/v1'
export const blenderHash = (value: unknown) => createHash('sha256').update(value instanceof Uint8Array || typeof value === 'string' ? value : JSON.stringify(value)).digest('hex')
export const blenderEditable=(p:any)=>!p.submitted_at&&!['approved','canceled','cancelled','review_requested','completed','paid'].includes(p.status)
export function blenderClock(start:number,end:number,fps=24) {
    if(![start,end,fps].every(Number.isFinite)||start<0||end<=start||![24,25,30].includes(fps))throw Error('확정된 씬 재생시간을 확인해 주세요.')
    const frames=Math.round((end-start)*fps)
    if(frames<1||frames>fps*15)throw Error('블렌더 장면은 15초 이하 씬을 지원합니다.')
    return {fps,frames,duration_seconds:frames/fps,start_seconds:start,end_seconds:end}
}
export function blenderSettings(value: any) {
    if (!value || !['product_card','bar_chart'].includes(value.template)) throw Error('제품 소개 또는 막대 그래프를 선택해 주세요.')
    const title = String(value.title || '').trim()
    const facts = String(value.facts || '').trim()
    if (!title || title.length > 60 || !facts || facts.length > 2000) throw Error('제목은 60자, 설명은 2,000자 이내로 입력해 주세요.')
    if (!['hold','push_in'].includes(value.motion)) throw Error('지원하는 카메라 움직임을 선택해 주세요.')
    const bars = value.template === 'bar_chart' ? value.bars : []
    if (!Array.isArray(bars) || (value.template === 'bar_chart' && (bars.length < 2 || bars.length > 6))) throw Error('그래프는 2~6개 항목이 필요합니다.')
    for (const bar of bars) if (!bar || typeof bar.label !== 'string' || !bar.label.trim() || bar.label.length > 20 || typeof bar.value !== 'number' || !Number.isFinite(bar.value) || bar.value < 0 || bar.value > 1e9) throw Error('그래프 이름과 0~10억 범위의 수치를 확인해 주세요.')
    if (bars.length && !bars.some((b:any) => b.value > 0)) throw Error('그래프에 0보다 큰 값을 입력해 주세요.')
    return {template:value.template as 'product_card'|'bar_chart',title,facts,motion:value.motion as 'hold'|'push_in',
        bars:bars.map((b:any)=>({label:b.label.trim(),value:b.value})),director:value.director === true}
}
export function publicBlenderJob(job: any) {
    return {id:job.id,scene_number:job.scene_number,status:job.status,error:job.error,updated_at:job.updated_at,
        title:job.input?.settings?.title,selected:job.status==='completed',
        ...(job.result?.sha256 ? {asset_id:job.id,sha256:job.result.sha256,duration_seconds:job.result.duration_seconds,
            file_url:`/api/std/projects/${job.project_id}/assets/file?assetId=${job.id}`} : {})}
}

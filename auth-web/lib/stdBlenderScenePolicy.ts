import { createHash } from 'node:crypto'
import { speakerFor } from './stdBlenderCast'

export const BLENDER_CONTRACT = 'blender_scene/v1'
export const blenderHash = (value: unknown) => createHash('sha256').update(value instanceof Uint8Array || typeof value === 'string' ? value : JSON.stringify(value)).digest('hex')
export const blenderEditable=(p:any)=>!p.submitted_at&&!['approved','canceled','cancelled','review_requested','completed','paid'].includes(p.status)
export function blenderClock(start:number,end:number,fps=24,story=false) {
    if(![start,end,fps].every(Number.isFinite)||start<0||end<=start||![24,25,30].includes(fps))throw Error('확정된 씬 재생시간을 확인해 주세요.')
    const frames=Math.round((end-start)*fps)
    if(story&&(frames<2||frames>fps*60))throw Error('대본 3D 연출은 2프레임부터 60초까지 지원합니다. 긴 장면은 나눠 주세요.')
    if(!story&&(frames<1||frames>fps*15))throw Error('제품·그래프는 15초 이하 씬을 지원합니다.')
    return {fps,frames,duration_seconds:frames/fps,start_seconds:start,end_seconds:end}
}
export function storySource(project:any,scenes:any[],index:number,audio:any,clock:ReturnType<typeof blenderClock>,note:string) {
    const rows=project.project_payload.subtitles
    const sceneLines=(i:number)=>rows.flatMap((row:any,k:number)=>{
        if(!scenes[i]||Number(row.scene_number??row.scene??row.sceneNumber)!==Number(scenes[i].scene_number))return []
        const t=audio.metadata.subtitle_timeline[k],text=String(t.text||'').trim()
        if(!text)return []
        const frame=(v:number)=>Math.round((v-clock.start_seconds)*clock.fps)
        const start=Math.min(clock.frames,Math.max(1,1+frame(t.start)))
        return [{text,speaker:speakerFor(row),kind:String(row.dialogue_kind||''),start,end:Math.min(clock.frames,Math.max(start,frame(t.end)))}]
    })
    const context=(i:number)=>sceneLines(i).map((l:any)=>l.text).join(' ')||String(scenes[i]?.scene_text||'').trim()
    const lines=sceneLines(index),current=context(index)
    if(!current)throw Error('선택한 장면에 저장된 대본이나 자막이 없습니다.')
    const story={previous:context(index-1).slice(-650),current,next:context(index+1).slice(0,650),lines,note}
    if(JSON.stringify(story).length>24000)throw Error('장면 대본이 너무 깁니다. 장면을 나눠 주세요.')
    return story
}
export function blenderSettings(value: any,source?:ReturnType<typeof storySource>) {
    if(value?.template==='script_3d'){
        if(!source?.current||value.director!==true)throw Error('대본 3D 연출에는 저장한 대본과 아스트라 6.3 연결이 필요합니다.')
        return {template:'script_3d' as const,title:source.current.slice(0,60),story:source,director:true}
    }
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
        title:job.input?.settings?.title,selected:job.status==='completed',template:job.input?.settings?.template,
          ...(job.result?.performance?{cinema:job.result.performance.cinema===true,exchanges:job.result.performance.exchanges?.length,
              capture:job.result.performance.capture?.contract==='capture/v1'?{
                  channels:Math.min(...job.result.performance.capture.actors.map((a:any)=>a.channels)),
                  motion:job.result.performance.capture.motion_frames,
                  credits:job.result.performance.capture.credits,
              }:undefined,
              physics:job.result.performance.physics?.contract==='actor_physics/v1'?{
                  engine:job.result.performance.physics.engine,
                  checked:job.result.performance.physics.checked,
                  inspect:job.result.performance.physics.inspect,
              }:undefined,
              actors:job.result.performance.roles.map((a:any)=>({role:a.role,model:a.model,moves:a.moves,speaking_frames:a.speaking_frames,korean_lines:a.korean_lines}))}:{}),
        ...(job.result?.review_sha256?{review_sha256:job.result.review_sha256,review_url:`/api/std/projects/${job.project_id}/blender-scene?preview=${job.id}`}:{}),
        ...(job.result?.storyboard?{storyboard:{intent:job.result.storyboard.intent,shots:job.result.storyboard.shots.map((s:any)=>({start:s.start,action:s.action})),fps:job.result.fps}}:{}),
        ...(job.result?.sha256 ? {asset_id:job.id,sha256:job.result.sha256,duration_seconds:job.result.duration_seconds,
            file_url:`/api/std/projects/${job.project_id}/assets/file?assetId=${job.id}`} : {})}
}

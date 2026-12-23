import {NextResponse} from 'next/server'
import {requireStdUser} from './stdWeb'
import {supabaseAdmin as db} from './supabaseAdmin'
import {generationMimes} from './stdSceneVideoMimes'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const reply=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{'Cache-Control':'private, no-store'}})
const fields='id,created_at,updated_at,scene_number,metadata'

export function visibleVideoRequest(job: any, scene: any) {
    if (!job) return null
    const meta = job.metadata
    const stale = meta.input.scene_revision !== scene.updated_at
    return { id: job.id, batch_id: meta.batch_id || null, scene_number: job.scene_number, state: meta.state === 'cancelled' ? 'cancelled' : stale ? 'stale' : meta.state, phase: meta.phase || '', created_at: job.created_at,
        instructions: meta.input.instructions, source_url: meta.input.display_source_url,
        duration: meta.input.duration, aspect: meta.input.aspect, camera: meta.input.camera,
        result: !stale && meta.state === 'ready' ? meta.result : null,
        validation: !stale && meta.state === 'failed' ? meta.validation || null : null,
        error: stale ? '씬 내용이 변경되었습니다. 현재 씬에서 다시 요청하세요.' : meta.error || '',
        heartbeat_at: meta.heartbeat_at || null, clip_id: !stale && meta.state === 'ready' ? meta.clip_id || null : null,
        provider:meta.input.provider || 'gemini', quality_notes:meta.output_review?.notes || [],
        completed_at: meta.completed_at || null }
}
const visible=visibleVideoRequest

export async function readGenerationRequests(req: Request, projectId: string) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response
    if (!uuid.test(projectId)) return reply({error:'프로젝트를 확인하세요.'},400)
    const project = await db.from('std_projects').select('id').eq('id',projectId).eq('employee_email',auth.requester.email).maybeSingle()
    if (project.error) return reply({error:'영상 작업 상태를 읽지 못했습니다.'},503)
    if (!project.data) return reply({error:'프로젝트를 찾을 수 없습니다.'},404)
    const [requests,batches] = await Promise.all([
        db.from('std_project_assets').select(fields).eq('project_id',projectId).in('mime_type',generationMimes)
            .in('status',['uploaded','assigned']).order('created_at',{ascending:false}).limit(100),
        db.from('std_project_assets').select('id,created_at,metadata').eq('project_id',projectId)
            .eq('mime_type','application/vnd.air.scene-video-batch+json').order('created_at',{ascending:false}).limit(5),
    ])
    if(requests.error||batches.error)return reply({error:'영상 작업 상태를 읽지 못했습니다.'},503)
    const batchJobs=[...new Set<string>((batches.data||[]).flatMap((b:any)=>(b.metadata.results||[]).map((r:any)=>r.job_id).filter(Boolean)))]
    const known=new Set((requests.data||[]).map((job:any)=>job.id))
    const needsLinked=batchJobs.some(id=>!known.has(id))
    const linked=needsLinked ? await db.from('std_project_assets').select(fields).eq('project_id',projectId).in('mime_type',generationMimes).in('id',batchJobs).limit(250) : {data:[],error:null}
    if(linked.error)return reply({error:'영상 작업 상태를 읽지 못했습니다.'},503)
    const all=new Map([...(requests.data||[]),...(linked.data||[])].map((job:any)=>[job.id,job]))
    const numbers=[...new Set<number>([...all.values()].map((job:any)=>job.scene_number))]
    const scenes=numbers.length?await db.from('std_project_scenes').select('scene_number,updated_at').eq('project_id',projectId).in('scene_number',numbers).limit(2000):{data:[],error:null}
    if(scenes.error)return reply({error:'영상 작업 상태를 읽지 못했습니다.'},503)
    const revisions=new Map((scenes.data||[]).map((s:any)=>[s.scene_number,s]))
    return reply({jobs:[...all.values()].map((job:any)=>visible(job,revisions.get(job.scene_number)||{})),
        batches:(batches.data||[]).filter((b:any)=>b.metadata?.kind==='scene_video_batch').map((b:any)=>({id:b.id,created_at:b.created_at,...b.metadata.public}))})
}


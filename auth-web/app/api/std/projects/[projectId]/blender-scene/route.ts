import { NextResponse } from 'next/server'
import { requireStdUser } from '@/lib/stdWeb'
import { supabaseAdmin as db } from '@/lib/supabaseAdmin'
import { BLENDER_COLUMNS, queueBlenderScene, applyBlenderScene, savedCast } from '@/lib/stdBlenderSceneJobs'
import { createGcsSignedReadUrl } from '@/lib/gcsStorage'
import { publicBlenderJob, blenderEditable } from '@/lib/stdBlenderScenePolicy'

export const dynamic='force-dynamic'
export const maxDuration=60
async function owned(id:string,owner:string) {
    const p=await db.from('std_projects').select('id,status,submitted_at,employee_email').eq('id',id).eq('employee_email',owner).maybeSingle()
    if(p.error)throw p.error
    return p.data
}
function failure(e:any) {return NextResponse.json({error:/[가-힣]/.test(String(e?.message))?e.message:'블렌더 제작 연결을 확인해 주세요.'},{status:409})}
export async function GET(req:Request,{params}:{params:{projectId:string}}) {
    const auth=await requireStdUser(req);if(!auth.ok)return auth.response
    try {
        const p=await owned(params.projectId,auth.requester.email)
        if(!p)return NextResponse.json({error:'프로젝트를 찾을 수 없습니다.'},{status:404})
        const preview=new URL(req.url).searchParams.get('preview')
        if(preview){
            const q=await db.from('std_blender_scene_jobs').select('id,status,result').eq('project_id',p.id)
                .eq('id',preview).eq('owner_email',auth.requester.email).in('status',['needs_review','completed']).maybeSingle()
            const r=q.data?.result
            if(!r?.gcs_bucket||!/^[a-f0-9]{64}$/.test(r.review_sha256))return new NextResponse(null,{status:404})
            const url=await createGcsSignedReadUrl({bucket:r.gcs_bucket,objectPath:`std-projects/${p.id}/blender/${q.data!.id}/review-${r.review_sha256}.mp4`,expiresInMinutes:3})
            const file=await fetch(url,{cache:'no-store',signal:req.signal})
            if(!file.ok||!file.body)return new NextResponse(null,{status:502})
            return new NextResponse(file.body,{headers:{'Content-Type':'video/mp4','Cache-Control':'private, no-store'}})
        }
        const [jobs,workers,cast]=await Promise.all([
            db.from('std_blender_scene_jobs').select(BLENDER_COLUMNS).eq('project_id',p.id).eq('owner_email',auth.requester.email).order('created_at',{ascending:false}).limit(100),
            db.from('std_blender_workers').select('director_ready').gte('last_seen_at',new Date(Date.now()-90000).toISOString()).eq('ready',true).limit(10),
            savedCast(p.id,auth.requester.email),
        ])
        if(jobs.error||workers.error)throw jobs.error||workers.error
        return NextResponse.json({cast,editable:blenderEditable(p),worker_online:Boolean(workers.data?.length),director_ready:workers.data?.some(w=>w.director_ready===true),jobs:(jobs.data||[]).map(publicBlenderJob)},{headers:{'Cache-Control':'private, no-store'}})
    }catch(e){return failure(e)}
}
export async function POST(req:Request,{params}:{params:{projectId:string}}) {
    const auth=await requireStdUser(req);if(!auth.ok)return auth.response
    try {
        const owner=auth.requester.email,p=await owned(params.projectId,owner)
        if(!p)return NextResponse.json({error:'프로젝트를 찾을 수 없습니다.'},{status:404})
        const body=await req.json()
        if(body.action==='generate') {
            const w=await db.from('std_blender_workers').select('director_ready').eq('ready',true).gte('last_seen_at',new Date(Date.now()-90000).toISOString()).limit(10)
            if(w.error)throw w.error
            if(!w.data?.length)throw Error('블렌더 제작 워커가 연결되어 있지 않습니다.')
            if((body.settings?.director===true||body.settings?.template==='script_3d')&&!w.data.some(r=>r.director_ready))throw Error('아스트라 연출 워커 연결을 확인해 주세요.')
            if(!Number.isSafeInteger(body.scene_number)||body.scene_number<1)throw Error('씬 번호를 확인해 주세요.')
            return NextResponse.json({job:publicBlenderJob(await queueBlenderScene(p.id,owner,body.scene_number,body.settings))})
        }
        const r=await db.from('std_blender_scene_jobs').select(BLENDER_COLUMNS).eq('id',String(body.job_id)).eq('project_id',p.id).eq('owner_email',owner).maybeSingle()
        if(r.error)throw r.error
        const job=r.data
        if(!job)return NextResponse.json({error:'작업을 찾을 수 없습니다.'},{status:404})
        if(body.action==='apply')return NextResponse.json({job:publicBlenderJob(await applyBlenderScene(job,owner,body.sha256,body.actual_playback_reviewed,body.review_sha256))})
        if(body.action==='cancel') {
            const result=await db.from('std_blender_scene_jobs').update({status:'cancelled',lease_token:null,lease_until:null,updated_at:new Date().toISOString()}).eq('id',job.id).eq('updated_at',job.updated_at).in('status',['queued','processing','failed','needs_review']).select(BLENDER_COLUMNS).maybeSingle()
            if(result.error)throw result.error
            return NextResponse.json({job:publicBlenderJob(result.data||job)})
        }
        if(body.action==='retry'&&job.status==='failed'&&blenderEditable(p)) {
            const result=await db.from('std_blender_scene_jobs').update({status:'queued',error:null,lease_token:null,lease_until:null,updated_at:new Date().toISOString()}).eq('id',job.id).eq('status','failed').eq('updated_at',job.updated_at).select(BLENDER_COLUMNS).maybeSingle()
            if(result.error||!result.data)throw Error('작업 상태가 변경되었습니다. 새로고침해 주세요.')
            return NextResponse.json({job:publicBlenderJob(result.data)})
        }
        throw Error('지원하지 않는 요청입니다.')
    }catch(e){return failure(e)}
}

import {timingSafeEqual} from 'node:crypto'
import {supabaseAdmin as db} from '@/lib/supabaseAdmin'
import {recordFinalPublication} from '@/lib/socialPublishingEvents'
import {SocialPublishingService} from '@/lib/socialPublishingService'
export const dynamic='force-dynamic'
export const maxDuration=300
export async function POST(req:Request){
    const expected=(process.env.WEBTOON_REVIEW_WORKER_TOKEN||process.env.SUPABASE_SERVICE_ROLE_KEY||'').trim(),token=(req.headers.get('authorization')||'').replace(/^Bearer /,'').trim()
    if(!expected||Buffer.byteLength(expected)!==Buffer.byteLength(token)||!timingSafeEqual(Buffer.from(expected),Buffer.from(token)))return Response.json({error:'Unauthorized'},{status:401})
    try{
        const b=await req.json();if(!/^[a-f0-9-]{36}$/i.test(b.job_id||''))return Response.json({error:'Invalid job'},{status:400})
        const j=await db.from('std_project_assets').select('id,project_id,metadata').eq('id',b.job_id).abortSignal(AbortSignal.timeout(10000)).maybeSingle()
        if(j.error||j.data?.metadata?.state!=='complete')return Response.json({error:'Final not committed'},{status:409})
        const job=j.data,m=job.metadata,p=await db.from('std_projects').select('employee_email').eq('id',job.project_id).abortSignal(AbortSignal.timeout(10000)).maybeSingle()
        if(p.error||!p.data)return Response.json({error:'Owner unavailable'},{status:409})
        // Shopping runs must finish adoption/checkpoint before becoming publishable.
        if(m.production_run_id){const run=await db.from('std_ai_chat_production_runs').select('state,cancel_requested').eq('id',m.production_run_id).eq('owner_email',p.data.employee_email).abortSignal(AbortSignal.timeout(10000)).maybeSingle();if(run.error||run.data?.state!=='completed'||run.data?.cancel_requested)return Response.json({deferred:true},{status:202})}
        const a=await db.from('std_project_assets').select('id,created_at').eq('project_id',job.project_id).eq('metadata->>kind','motion_final').eq('metadata->>job_id',job.id).eq('metadata->>sha256',m.final?.sha256||'missing').limit(1).abortSignal(AbortSignal.timeout(10000)).maybeSingle()
        if(a.error||!a.data)return Response.json({error:'Final receipt unavailable'},{status:409})
        if(b.action==='status'){
            const finalAssetId=a.data.id,service=new SocialPublishingService(),principal={owner:p.data.employee_email},state=await service.state(principal),post=state.jobs.find(v=>v.channel==='youtube'&&v.source.asset_id===finalAssetId),notices=post?(await service.notifications(principal)).items.filter(v=>v.job_id===post.id):[]
            return Response.json({job:post||null,notifications:notices},{headers:{'Cache-Control':'private, no-store'}})
        }
        if(b.action&&b.action!=='completed')return Response.json({error:'Invalid action'},{status:400})
        return Response.json(await recordFinalPublication(p.data.employee_email,job.project_id,a.data.id,a.data.created_at),{status:202})
    }catch{return Response.json({error:'Final wakeup deferred to recovery queue'},{status:503})}
}

import {timingSafeEqual} from 'node:crypto'
import {NextResponse} from 'next/server'
import {applyPreparedToon} from '@/lib/stdVideoToonPreparation'
export const dynamic='force-dynamic'
export const maxDuration=120
export async function POST(req:Request){
    // Reuse the existing production review-worker credential and its established fallback.
    const expected=(process.env.WEBTOON_REVIEW_WORKER_TOKEN||process.env.SUPABASE_SERVICE_ROLE_KEY||'').trim(),token=(req.headers.get('authorization')||'').replace(/^Bearer /,'').trim()
    if(!expected||Buffer.byteLength(expected)!==Buffer.byteLength(token)||!timingSafeEqual(Buffer.from(expected),Buffer.from(token)))return NextResponse.json({error:'Unauthorized'},{status:401})
    try{
        const {job_id,worker_token}=await req.json()
        if(typeof job_id!=='string'||!/^[a-f0-9-]{36}$/.test(job_id)||typeof worker_token!=='string'||!/^[a-f0-9]{32}$/.test(worker_token))return NextResponse.json({error:'Invalid preparation handoff'},{status:400})
        const result=await applyPreparedToon(job_id,worker_token)
        return NextResponse.json({applied:true,updated_at:result.updated_at},{headers:{'Cache-Control':'private, no-store'}})
    }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'연기 원화 적용을 확인하세요.'},{status:409})}
}

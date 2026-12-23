import {timingSafeEqual} from 'node:crypto'
import {runCostcoSchedule} from '@/lib/costcoSchedule'
export const dynamic='force-dynamic'
export const maxDuration=300
export async function GET(req:Request){
    const token=process.env.CRON_SECRET
    const a=Buffer.from(req.headers.get('authorization')||''),b=Buffer.from('Bearer '+token)
    if(!token||a.length!==b.length||!timingSafeEqual(a,b))return Response.json({error:'Unauthorized'},{status:401})
    try{return Response.json(await runCostcoSchedule(),{headers:{'Cache-Control':'no-store'}})}
    catch{return Response.json({error:'소싱 작업 연결 실패'},{status:503})}
}

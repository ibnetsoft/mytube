import {timingSafeEqual} from 'node:crypto'
import {processDailyFortunes} from '@/lib/dailyFortuneService'
export const dynamic='force-dynamic'
export const maxDuration=300
export async function GET(req:Request){
    const actual=Buffer.from(req.headers.get('authorization')||''),expected=Buffer.from('Bearer '+(process.env.CRON_SECRET||''))
    if(!process.env.CRON_SECRET||actual.length!==expected.length||!timingSafeEqual(actual,expected))return Response.json({error:'Unauthorized'},{status:401})
    try{return Response.json(await processDailyFortunes(),{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'운세 예약 작업을 다시 확인합니다.'},{status:503})}
}

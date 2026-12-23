import {timingSafeEqual} from 'node:crypto'
import {runSocialPublishing} from '@/lib/stdCronQueues'
export const dynamic='force-dynamic'
export const maxDuration=300
export async function GET(req:Request){const expected=Buffer.from('Bearer '+(process.env.CRON_SECRET||'')),actual=Buffer.from(req.headers.get('authorization')||'');if(!process.env.CRON_SECRET||expected.length!==actual.length||!timingSafeEqual(expected,actual))return Response.json({error:'Unauthorized'},{status:401});try{
    return Response.json(await runSocialPublishing(),{headers:{'Cache-Control':'no-store'}})
}catch{return Response.json({error:'Social coordinator unavailable'},{status:503,headers:{'Retry-After':'120','Cache-Control':'no-store'}})}}

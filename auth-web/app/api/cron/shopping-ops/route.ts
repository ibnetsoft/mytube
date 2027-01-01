import {timingSafeEqual} from 'node:crypto'
import {runOps} from '@/lib/shoppingOpsService'
export const dynamic='force-dynamic'
export const maxDuration=300
export async function GET(req:Request){
    const a=Buffer.from(req.headers.get('authorization')||''),b=Buffer.from('Bearer '+process.env.CRON_SECRET)
    if(!process.env.CRON_SECRET||a.length!==b.length||!timingSafeEqual(a,b))return Response.json({error:'Unauthorized'},{status:401})
    return Response.json(await runOps(),{headers:{'Cache-Control':'no-store'}})
}

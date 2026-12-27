import {timingSafeEqual} from 'node:crypto'
import {cfgPrefix,jobPrefix,dueRows} from '@/lib/webSeriesStore'
export const dynamic='force-dynamic'
export const maxDuration=300
export async function GET(req:Request){
    const actual=Buffer.from(req.headers.get('authorization')||''),expected=Buffer.from('Bearer '+(process.env.CRON_SECRET||''))
    if(!process.env.CRON_SECRET||actual.length!==expected.length||!timingSafeEqual(actual,expected))return Response.json({error:'Unauthorized'},{status:401})
    const now=new Date()
    const [schedules,jobs]=await Promise.all([dueRows(cfgPrefix,now,1),dueRows(jobPrefix,now,1)])
    if(!schedules.length&&!jobs.length)return Response.json({scheduled:0,jobs:0,errors:0})
    const result=await (await import('@/lib/webSeriesWorker')).tick(now)
    return Response.json(result,{status:result.errors?503:200,headers:{'Cache-Control':'no-store'}})
}

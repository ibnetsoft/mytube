import {timingSafeEqual} from 'node:crypto'
import {tick} from '@/lib/channelPerformanceCron'
export const dynamic='force-dynamic'
export const maxDuration=90
export async function GET(req:Request){
    const actual=Buffer.from(req.headers.get('authorization')||''),expected=Buffer.from('Bearer '+(process.env.CRON_SECRET||''))
    if(!process.env.CRON_SECRET||actual.length!==expected.length||!timingSafeEqual(actual,expected))return Response.json({error:'Unauthorized'},{status:401})
    try{
        const result=await tick()
        return Response.json(result,{status:result.failed?503:200,headers:{'Cache-Control':'no-store'}})
    }catch{return Response.json({error:'channel metrics unavailable'},{status:503})}
}

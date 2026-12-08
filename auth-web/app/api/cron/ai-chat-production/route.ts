import {timingSafeEqual} from 'node:crypto'
import {processProductionRunBatch} from '@/lib/stdAiChatProductionRuns'
export const dynamic='force-dynamic'
export const maxDuration=300
export async function GET(req:Request) {
    const expected=Buffer.from(process.env.CRON_SECRET?'Bearer '+process.env.CRON_SECRET:''),actual=Buffer.from(req.headers.get('authorization')||'')
    if(!expected.length||actual.length!==expected.length||!timingSafeEqual(actual,expected))return Response.json({error:'Unauthorized'},{status:401})
    try{return Response.json(await processProductionRunBatch(),{headers:{'Cache-Control':'no-store'}})}
    catch{return Response.json({error:'Production coordinator unavailable'},{status:503})}
}

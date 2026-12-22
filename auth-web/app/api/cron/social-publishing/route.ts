import {timingSafeEqual} from 'node:crypto'
import {processSocialPublishingQueue} from '@/lib/socialPublishingService'
import {consumeFinalPublication} from '@/lib/socialPublishingEvents'
import {SocialStore} from '@/lib/socialPublishingStore'
export const dynamic='force-dynamic'
export const maxDuration=300
export async function GET(req:Request){const expected=Buffer.from('Bearer '+(process.env.CRON_SECRET||'')),actual=Buffer.from(req.headers.get('authorization')||'');if(!process.env.CRON_SECRET||expected.length!==actual.length||!timingSafeEqual(expected,actual))return Response.json({error:'Unauthorized'},{status:401});try{
    const events=await new SocialStore().list('air_social_event_v1:',3)
    await Promise.allSettled(events.map(event=>consumeFinalPublication(event,undefined,false)))
    return Response.json(await processSocialPublishingQueue(),{headers:{'Cache-Control':'no-store'}})
}catch{return Response.json({error:'Social coordinator unavailable'},{status:503,headers:{'Retry-After':'120','Cache-Control':'no-store'}})}}

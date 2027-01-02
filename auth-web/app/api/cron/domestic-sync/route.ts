import {timingSafeEqual} from 'node:crypto'
import {runDomesticSync,runJapanInventory} from '@/lib/stdCronQueues'
export const dynamic='force-dynamic'
export const maxDuration=300
export async function GET(req:Request){const expected=Buffer.from(process.env.CRON_SECRET?'Bearer '+process.env.CRON_SECRET:''),actual=Buffer.from(req.headers.get('authorization')||'');if(!expected.length||expected.length!==actual.length||!timingSafeEqual(expected,actual))return Response.json({error:'Unauthorized'},{status:401});try{const [market,japan]=await Promise.all([runDomesticSync(),runJapanInventory().catch(()=>['unavailable'])]);return Response.json({...market,japan},{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Inventory sync coordinator unavailable'},{status:503})}}

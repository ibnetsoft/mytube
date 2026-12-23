import {timingSafeEqual} from 'node:crypto'
import {runCommerceAutopilot} from '@/lib/stdCronQueues'
export const dynamic='force-dynamic'
export const maxDuration=300
export async function GET(req:Request){const a=Buffer.from(req.headers.get('authorization')||''),b=Buffer.from('Bearer '+(process.env.CRON_SECRET||''));if(!process.env.CRON_SECRET||a.length!==b.length||!timingSafeEqual(a,b))return Response.json({error:'Unauthorized'},{status:401});try{return Response.json(await runCommerceAutopilot(),{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'통합 판매 대기열 연결 실패'},{status:503})}}

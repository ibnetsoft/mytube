import {timingSafeEqual} from 'node:crypto'
import {runDailyFortunes,runEnglishFortunes,runDailyScripture,runOwnedVideoPublications} from '@/lib/stdCronQueues'
export const dynamic='force-dynamic'
export const maxDuration=300
export async function GET(req:Request){
    const actual=Buffer.from(req.headers.get('authorization')||''),expected=Buffer.from('Bearer '+(process.env.CRON_SECRET||''))
    if(!process.env.CRON_SECRET||actual.length!==expected.length||!timingSafeEqual(actual,expected))return Response.json({error:'Unauthorized'},{status:401})
    const result:any={};let failed=false
    try{result.korean=await runDailyFortunes()}catch{failed=true;result.korean={error:'운세 예약 작업을 다시 확인합니다.'}}
    try{result.english=await runEnglishFortunes();if(result.english.failures.length)failed=true}catch{failed=true;result.english={error:'영어 운세 예약 작업을 다시 확인합니다.'}}
    try{result.scripture=await runDailyScripture()}catch{failed=true;result.scripture={error:'말씀 예약 작업을 다시 확인합니다.'}}
    try{result.owned_video=await runOwnedVideoPublications()}catch{failed=true;result.owned_video={error:'승인한 완성 영상 게시를 다시 확인합니다.'}}
    return Response.json(result,{status:failed?503:200,headers:{'Cache-Control':'no-store'}})
}

import {NextResponse} from 'next/server'
import {requireStdUser} from '@/lib/stdWeb'
import {politicalShortsJobs,politicalShortsAction} from '@/lib/stdPoliticalShorts'
export const dynamic='force-dynamic'
export async function GET(req:Request){const auth=await requireStdUser(req);if(!auth.ok)return auth.response;try{return NextResponse.json(await politicalShortsJobs(auth.requester.email.toLowerCase()),{headers:{'Cache-Control':'no-store'}})}catch(e){return NextResponse.json({error:(e as Error).message},{status:503})}}
export async function POST(req:Request){
 const auth=await requireStdUser(req);if(!auth.ok)return auth.response
 try{const reader=req.body?.getReader();if(!reader)throw Error('입력 내용이 없습니다.');const parts:Uint8Array[]=[];let size=0
  while(true){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>10000){await reader.cancel();throw Error('입력 용량을 초과했습니다.')}parts.push(r.value)}
  return NextResponse.json(await politicalShortsAction(auth.requester.email.toLowerCase(),JSON.parse(Buffer.concat(parts).toString('utf8'))))
 }catch(e){return NextResponse.json({error:(e as Error).message},{status:400})}
}

import {NextResponse} from 'next/server'
import {createHash} from 'node:crypto'
import {requireStdUser} from '@/lib/stdWeb'
import {readSelection} from '@/lib/videoCategoryStore'
import {claimServerWindow} from '@/lib/server-cache'
import {collectReview,cleanTitle} from '@/lib/screenReviewSources'
import {dialogueTicket,speakReview,validSpeech,writeReview} from '@/lib/screenReviewProduction'

export const dynamic='force-dynamic'
export const maxDuration=180

function reply(data:unknown,status=200) {
    return NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
}
export async function POST(req:Request) {
    const auth=await requireStdUser(req)
    if(!auth.ok)return auth.response
    const actor=auth.requester.authenticatedEmail
    if(!actor||actor.toLowerCase()!==auth.requester.email.toLowerCase())
        return reply({error:'본인 계정에서 제작을 시작하세요.'},403)
    const owner=createHash('sha256').update(actor.toLowerCase()).digest('hex')
    const reader=req.body?.getReader()
    if(!reader)return reply({error:'제작 설정이 필요합니다.'},400)
    const parts:Uint8Array[]=[]
    let size=0
    for(;;) {
        const {done,value}=await reader.read()
        if(done)break
        if((size+=value.length)>16000){await reader.cancel();return reply({error:'요청 크기를 확인하세요.'},413)}
        parts.push(value)
    }
    let body
    try {body=JSON.parse(Buffer.concat(parts).toString('utf8'))} catch {}
    if(body?.action==='voice') {
        if(!validSpeech(owner,body.chunk))return reply({error:'대본의 제작 시간이 만료됐거나 내용이 변경됐습니다.'},403)
        if(!await claimServerWindow('review:voice:'+body.chunk.ticket,120))
            return reply({error:'음성 요청이 처리 중입니다. 2분 뒤 다시 시도하세요.'},429)
        try {
            const recording=await speakReview(body.chunk,req.signal)
            if(body.chunk.language==='ja'){
                const {japaneseNarration}=await import('@/lib/screenReviewTempo')
                return reply(await japaneseNarration(recording,req.signal))
            }
            return reply(recording)
        }
        catch(e) {return reply({error:e instanceof Error&&e.message==='voice-config'?'ElevenLabs 키와 잔여 용량을 확인하세요.':'내레이션 생성 결과를 확인하지 못했습니다. 중복 과금 방지를 위해 자동 재요청하지 않습니다.'},502)}
    }
    const title=cleanTitle(body?.title)
    const selection=body?.selection
    const language=body?.language===undefined?'ko':body.language
    if(language!=='ko' && language!=='ja')return reply({error:'리뷰 언어를 확인하세요.'},400)
    if(!title||body.action!=='start'||body.confirmed!==true||body.rights!==true||
       !Number.isInteger(selection?.length)||selection.length<1||selection.length>10)
        return reply({error:'작품명, 자료 이용 근거와 최종 제작 설정을 확인하세요.'},400)
    try {await readSelection(selection,'review')} catch {return reply({error:'리뷰 카테고리 설정을 다시 확인하세요.'},409)}
    if(!await claimServerWindow('review:start:'+owner,30))return reply({error:'중복 제작을 방지하기 위해 30초 뒤 다시 시도하세요.'},429)
    const media=await collectReview(title,AbortSignal.any([req.signal,AbortSignal.timeout(35000)])).catch(()=>null)
    if(!media || !media.assets.some(a=>a.kind==='image') || !media.assets.some(a=>a.description.length>20))
        return reply({error:'해당 작품의 리뷰를 뒷받침할 공개 소개와 화면 자료가 부족합니다. 정식 작품명을 확인하세요.'},422)
    try {
        req.signal.throwIfAborted()
        const chunks=await writeReview(owner,media,selection.length,language)
        const expires=chunks[0].expires
        const dialogue=body.dialogue===false?undefined:{
            language,expires,ticket:dialogueTicket(owner,media.name,chunks.flatMap(c=>c.lines),expires,language)
        }
        return reply({media,chunks,dialogue})
    } catch(e) {
        return reply({error:e instanceof Error&&e.message==='voice-config'?'ElevenLabs 설정을 확인하세요.':'리뷰 대본을 생성하거나 분량을 검증하지 못했습니다. 모델 설정과 이용량을 확인하세요.'},502)
    }
}

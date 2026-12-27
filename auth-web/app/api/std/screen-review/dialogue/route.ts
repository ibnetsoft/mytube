import {NextResponse} from 'next/server'
import {createHash} from 'node:crypto'
import {matchDialogue} from '@/lib/screenReviewMatcher'
import {requireStdUser} from '@/lib/stdWeb'
import {validDialogue} from '@/lib/screenReviewProduction'
import {claimServerWindow} from '@/lib/server-cache'

export const dynamic='force-dynamic'
export const maxDuration=100

function reply(data:unknown,status=200) {
    return NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
}

export async function POST(req:Request) {
    const auth=await requireStdUser(req)
    if(!auth.ok)return auth.response
    const actor=auth.requester.authenticatedEmail?.toLowerCase()
    if(!actor||actor!==auth.requester.email.toLowerCase())return reply({},403)
    const reader=req.body?.getReader()
    if(!reader)return reply({},400)
    const parts:Uint8Array[]=[]
    let size=0
    for(;;) {
        const {done,value}=await reader.read()
        if(done)break
        if((size+=value.length)>4000000){await reader.cancel();return reply({},413)}
        parts.push(value)
    }
    let body
    try {body=JSON.parse(Buffer.concat(parts).toString('utf8'))} catch {return reply({},400)}
    const {job,slot,wav,sheet}=body??{}
    if(!validDialogue(createHash('sha256').update(actor).digest('hex'),job))return reply({},403)
    if(!Number.isInteger(slot)||slot<0||slot>=4||typeof wav!=='string'||!wav.startsWith('UklGR')||
        wav.length>3100000||typeof sheet!=='string'||!sheet.startsWith('/9j/')||sheet.length>850000)return reply({},400)
    const audio=Buffer.from(wav,'base64')
    if(audio.length<32044 || audio.toString('ascii',8,12)!=='WAVE' || audio.readUInt32LE(24)!==16000 ||
        audio.readUInt16LE(22)!==1 || audio.readUInt16LE(34)!==16 || audio.readUInt32LE(40)!==audio.length-44)return reply({},400)
    if(!await claimServerWindow('review:dialogue:'+job.ticket+':'+slot,3600))return reply({},429)
    try {return reply({clips:await matchDialogue(job,wav,sheet,req.signal)})}
    catch(e) {return reply({},e instanceof Error && e.message==='no-key'?503:502)}
}

import { createHmac, timingSafeEqual } from 'node:crypto'
import { getConfiguredElevenLabsKeys } from './elevenLabsKeys'
import { generateJsonWithModelSetting } from './aiRouter'
import { supabaseAdmin } from './supabaseAdmin'
import { reviewChunks,reviewPrompt,reviewVoice,japaneseReview,type ReviewLanguage,type SpeechChunk } from './screenReviewNarration'
import type {ReviewCollection} from './screenReview'

function sign(owner:string,expires:number,lines:string[],language:ReviewLanguage='ko') {
    const key=process.env.DESKTOP_SESSION_SECRET||process.env.SUPABASE_SERVICE_ROLE_KEY
    if(!key)throw Error('server')
    return createHmac('sha256',key).update(JSON.stringify(['review-voice-v1',owner,language==='ja'?japaneseReview:reviewVoice,expires,lines])).digest('hex')
}
export function validSpeech(owner:string,chunk:SpeechChunk) {
    if(!chunk || (chunk.language!==undefined && chunk.language!=='ko' && chunk.language!=='ja') || !Number.isSafeInteger(chunk.expires) || chunk.expires<Date.now() ||
        typeof chunk.ticket!=='string'||!/^[a-f0-9]{64}$/.test(chunk.ticket)||
        !Array.isArray(chunk.lines)||!chunk.lines.length||!chunk.lines.every(line=>typeof line==='string')||
        chunk.lines.join(' ').length>420)return false
    return timingSafeEqual(Buffer.from(chunk.ticket),Buffer.from(sign(owner,chunk.expires,chunk.lines,chunk.language)))
}

// A voice ticket alone never authorizes media analysis. Bind the entire script and title.
export function dialogueTicket(owner:string,title:string,lines:string[],expires:number,language:ReviewLanguage='ko') {
    return sign('review-dialogue:'+owner,expires,[title,...lines],language)
}

export function validDialogue(owner:string,job:{language?:ReviewLanguage;title:string;lines:string[];expires:number;ticket:string}) {
    if (!job || (job.language!==undefined && job.language!=='ko' && job.language!=='ja') || typeof job.title!=='string' || !Number.isSafeInteger(job.expires) || job.expires<Date.now() ||
        !Array.isArray(job.lines) || !job.lines.length || job.lines.length>500 ||
        !job.lines.every(t=>typeof t==='string' && t.length<=42) ||
        typeof job.ticket!=='string' || !/^[a-f0-9]{64}$/.test(job.ticket)) return false
    return timingSafeEqual(Buffer.from(job.ticket),Buffer.from(dialogueTicket(owner,job.title,job.lines,job.expires,job.language)))
}

export async function writeReview(owner:string,collection:ReviewCollection,minutes:number,language:ReviewLanguage='ko') {
    if(!(await getConfiguredElevenLabsKeys()).length)throw Error('voice-config')
    const {data}=await supabaseAdmin.from('global_settings').select('value').eq('key','sys_api_gemini').maybeSingle()
    const raw=await generateJsonWithModelSetting(supabaseAdmin,reviewPrompt(collection,minutes,language),
        'sys_api_topic_generation_model',process.env.GEMINI_API_KEY||data?.value||'',.65)
    const expires=Date.now()+60*60*1000
    return reviewChunks(raw,minutes,language).map(lines=>({lines,language,expires,ticket:sign(owner,expires,lines,language)}))
}

export async function speakReview(chunk:SpeechChunk,signal:AbortSignal,language='ko') {
    // Other Japanese categories share this function. Only a review chunk selects JUN.
    const ja=chunk.language==='ja'
    const keys=await getConfiguredElevenLabsKeys()
    for (const key of keys) {
        const res=await fetch('https://api.elevenlabs.io/v1/text-to-speech/'+(ja?japaneseReview.voice:reviewVoice)+'/with-timestamps?output_format=mp3_44100_128',{
            method:'POST',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(105000)]),
            headers:{'Content-Type':'application/json','xi-api-key':key},
            body:JSON.stringify({text:chunk.lines.join(ja?'':' '),model_id:ja?japaneseReview.model:'eleven_multilingual_v2',
                language_code:ja?'ja':language,...(ja?{voice_settings:{stability:.5,similarity_boost:.78}}:{})})
        })
        if(!res.ok) {
            const status=await res.json().then(v=>v.detail?.status).catch(()=>null)
            // Only try the next configured key after a definite rejection.
            if([401,403,429].includes(res.status)||status==='quota_exceeded')continue
            throw Error('voice')
        }
        const data=await res.json()
        if(!data.alignment||!data.audio_base64||data.audio_base64.length<1000||data.audio_base64.length>4000000)throw Error('audio')
        return {alignment:data.alignment,audio:data.audio_base64}
    }
    throw Error('voice-config')
}

import {createHash,createHmac,timingSafeEqual} from 'node:crypto'
import {createClient} from '@supabase/supabase-js'
import {MOTION_PILOT_EMAIL,MotionPilotError} from './airMotionPilot'

export const PILOT_SESSION_COOKIE='air_motion_pilot_session'
const lifetime=8*60*60
const digest=(v:string)=>createHash('sha256').update(v).digest('hex')
function key(){const value=process.env.DESKTOP_SESSION_SECRET||process.env.SUPABASE_SERVICE_ROLE_KEY;return value&&value.length>=32?value:null}
/** Called only after the existing login has verified PIN, approval and the
 * same profile ID. The original STD token format and permissions are intact. */
export function issueMotionPilotSession(id:string,email:string,token:string,now=Date.now()){
 const secret=key()
 if(!secret||email.toLowerCase()!==MOTION_PILOT_EMAIL||! /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))return null
 const iat=Math.floor(now/1000),body=Buffer.from(JSON.stringify({v:1,sub:id,email:email.toLowerCase(),auth:digest(token),iat,exp:iat+lifetime})).toString('base64url')
 return body+'.'+createHmac('sha256',secret).update(body).digest('base64url')
}
function sessionToken(req:Request){const bearer=req.headers.get('authorization');if(bearer?.toLowerCase().startsWith('bearer '))return bearer.slice(7).trim();return cookie(req,'std_session_token')}
function cookie(req:Request,name:string){const value=(req.headers.get('cookie')||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(name+'='));try{return value?decodeURIComponent(value.slice(name.length+1)):''}catch{return ''}}
export function verifyMotionPilotSession(proof:string,token:string,now=Date.now()){
 try{
  const secret=key();if(!secret||!proof||proof.length>2048)return null
  const parts=proof.split('.');if(parts.length!==2)return null
  const expected=createHmac('sha256',secret).update(parts[0]).digest(),actual=Buffer.from(parts[1],'base64url')
  if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return null
  const p=JSON.parse(Buffer.from(parts[0],'base64url').toString()),seconds=Math.floor(now/1000)
  if(p.v!==1||p.email!==MOTION_PILOT_EMAIL||typeof p.sub!=='string'||p.auth!==digest(token)||!Number.isSafeInteger(p.iat)||!Number.isSafeInteger(p.exp)||p.iat>seconds+60||p.exp<=seconds||p.exp-p.iat!==lifetime)return null
  return {id:p.sub,email:p.email}
 }catch{return null}
}
export async function requireMotionPilotSession(req:Request,requester:any){
 const token=sessionToken(req)
 if(!token)throw new MotionPilotError('Authentication required',401)
 let subject=verifyMotionPilotSession(cookie(req,PILOT_SESSION_COOKIE),token)
 // A genuine GoTrue bearer is already an immutable, server-verified identity.
 // Never substitute an email-matched profile ID for its actual Auth user.id.
 if(!subject){
  const client=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{auth:{persistSession:false,autoRefreshToken:false}})
  try{const r=await client.auth.getUser(token);if(!r.error&&r.data.user?.email?.toLowerCase()===MOTION_PILOT_EMAIL)subject={id:r.data.user.id,email:r.data.user.email.toLowerCase()}}catch{/* Failed verification denies the Native request below. */}
 }
 if(!subject||subject.id!==requester.user?.id||subject.email!==requester.email?.toLowerCase())throw new MotionPilotError('Motion 시험 계정으로 다시 로그인해 주세요. 사용자 ID가 확인된 세션이 필요합니다.',401)
 return subject
}

import {createHmac,timingSafeEqual} from 'node:crypto'
const secret=()=>process.env.DESKTOP_SESSION_SECRET||process.env.SUPABASE_SERVICE_ROLE_KEY||''
/** Delegates only the already authenticated Motion pilot identity to this exact
 * queued request. No bearer/cookie is retained or sent to the local CLI. */
export function issueSceneMotionGrant(requestId:string,subject:{id:string;email:string},now=Date.now()) {
 const body=Buffer.from(JSON.stringify({v:1,request_id:requestId,user_id:subject.id,owner:subject.email.toLowerCase(),exp:now+8*60*60*1000})).toString('base64url')
 if(secret().length<32)throw Error('Motion 위임 서명을 확인할 수 없습니다.')
 return body+'.'+createHmac('sha256',secret()).update(body).digest('base64url')
}
export function readSceneMotionGrant(proof:unknown,requestId:string,owner:string,now=Date.now()):{user_id:string}|null {
 try {
  if(typeof proof!=='string'||proof.length>2048||secret().length<32)return null
  const [body,signature,...extra]=proof.split('.');if(extra.length||!body||!signature)return null
  const wanted=createHmac('sha256',secret()).update(body).digest(),actual=Buffer.from(signature,'base64url')
  if(wanted.length!==actual.length||!timingSafeEqual(wanted,actual))return null
  const data=JSON.parse(Buffer.from(body,'base64url').toString())
  return data.v===1&&data.request_id===requestId&&data.owner===owner.toLowerCase()&&typeof data.user_id==='string'&&Number.isFinite(data.exp)&&data.exp>now&&data.exp<=now+8*60*60*1000?{user_id:data.user_id}:null
 }catch{return null}
}

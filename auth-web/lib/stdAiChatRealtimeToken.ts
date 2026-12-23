import {createHash,createPrivateKey,sign} from 'node:crypto'

export const CHAT_REALTIME_ROLE='anon'
export const chatRealtimeTopic=(owner:string)=>'air-chat:v1:'+createHash('sha256').update(owner.trim().toLowerCase()).digest('hex')
/** Called only after requireStdUser resolved the actual/authorized impersonated owner. */
export function chatRealtimeToken(owner:string,now=Math.floor(Date.now()/1000),sessionExpires=now+300){
    const raw=process.env.AIR_CHAT_REALTIME_SIGNING_JWK
    const base=process.env.NEXT_PUBLIC_SUPABASE_URL
    if(!raw||!base)throw Error('Chat realtime is not configured')
    const jwk=JSON.parse(raw)
    if(jwk.kty!=='EC'||jwk.crv!=='P-256'||!jwk.d||!jwk.kid)throw Error('Invalid chat realtime configuration')
    const expires=Math.min(now+300,sessionExpires)
    if(!Number.isSafeInteger(expires)||expires<=now)throw Error('Session expired')
    const topic=chatRealtimeTopic(owner)
    const header=Buffer.from(JSON.stringify({alg:'ES256',typ:'JWT',kid:jwk.kid})).toString('base64url')
    const payload=Buffer.from(JSON.stringify({iss:base.replace(/\/$/,'')+'/auth/v1',aud:'authenticated',role:CHAT_REALTIME_ROLE,
        purpose:'air_chat_realtime/v1',chat_topic:topic,iat:now,exp:expires})).toString('base64url')
    const unsigned=header+'.'+payload
    const signature=sign('sha256',Buffer.from(unsigned),{key:createPrivateKey({key:jwk,format:'jwk'}),dsaEncoding:'ieee-p1363'}).toString('base64url')
    return {token:unsigned+'.'+signature,topic,expires_at:expires,protocol:'air_chat_realtime/v1'}
}

import {SocialOAuth,SocialRemoteError,socialOrigin,socialNonce} from './socialPublishingOAuth'
import {SocialError} from './socialPublishing'
import {socialHash,socialKey} from './socialPublishingStore'
import {EnglishFortuneStore} from './englishFortuneStore'

export class EnglishFortuneOAuth extends SocialOAuth{
    constructor(store=new EnglishFortuneStore('tarot_en'),private expectedHandle?:string,fetcher:typeof fetch=fetch,managed?:any){super(store,fetcher,managed)}
    async identity(provider:any,token:string){const identity=await super.identity(provider,token);if(this.expectedHandle&&identity.username.toLowerCase()!==this.expectedHandle.toLowerCase())throw new SocialError('선택한 채널이 요청한 영어 운세 채널과 다릅니다. 올바른 채널로 연결하세요.',409);return identity}
    async startFor(owner:string,handle:string,origin:string){
        if(!/^@[a-zA-Z0-9_.-]{3,60}$/.test(handle))throw new SocialError('영어 운세 유튜브 핸들을 확인하세요.')
        const r=await super.start(owner,'youtube',origin),url=new URL(r.url),state=url.searchParams.get('state')||'',bare=state.replace(/^social_yt\./,''),random=bare.split('.')[1],key=socialKey(owner,'oauth',socialHash(random)),row=await this.store.get(key)
        if(!row||!await this.store.cas(row,{...this.store.unpack(row),expected_handle:handle}))throw new SocialError('채널 연결 요청이 변경됐습니다.',409)
        url.searchParams.set('state','fortune_en.'+bare);return{url:url.toString(),nonce:r.nonce}
    }
}
export async function completeEnglishFortuneOAuth(req:Request){
    const origin=socialOrigin(req),url=new URL(req.url),state=(url.searchParams.get('state')||'').replace(/^fortune_en\./,''),store=new EnglishFortuneStore('tarot_en');let result='failed',pending:any=null,reason='request_invalid'
    try{
        if(!url.searchParams.has('error')&&/^[a-f0-9]{64}\.[A-Za-z0-9_-]{43}$/.test(state)){
            const [ownerHash,random]=state.split('.'),row=await store.get(`air_social_v1:${ownerHash}:oauth:${socialHash(random)}`);pending=row?store.unpack(row):null
            if(!pending?.expected_handle)throw new SocialError('연결할 채널 정보를 확인하세요.',409)
            reason=pending.expires<Date.now()?'expired':!socialNonce(req)?'nonce_missing':pending.used?'already_used':'connection_rejected'
            await new EnglishFortuneOAuth(store,pending.expected_handle).finish('youtube',state,socialNonce(req),url.searchParams.get('code')||'',origin);result='connected'
        }
    }catch(e){if(reason==='connection_rejected'){reason=e instanceof SocialRemoteError?e.code:e instanceof SocialError&&e.message.startsWith('선택한 채널')?'wrong_channel':e instanceof SocialError&&e.message.startsWith('필수 게시')?'missing_scopes':'connection_rejected'}}
    if(pending?.owner)try{const key=socialKey(pending.owner,'english_oauth_result'),row=await store.get(key),receipt={result,reason:result==='connected'?'connected':reason,at:new Date().toISOString(),requested_at:new Date(pending.expires-600000).toISOString(),expires_at:new Date(pending.expires).toISOString(),expected_handle:pending.expected_handle};if(row)await store.cas(row,receipt);else await store.insert(key,receipt)}catch{}
    return new Response(null,{status:303,headers:{Location:origin+'/std?tab=settings&settings_tab=english_fortune&english_oauth='+result,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Set-Cookie':`air_social_oauth_v2=; Path=/api; HttpOnly; SameSite=Lax; Max-Age=0${origin.startsWith('https:')?'; Secure':''}`}})
}

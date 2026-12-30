import {randomBytes} from 'node:crypto'
import {SocialStore,socialHash,socialKey} from './socialPublishingStore'
import {SocialError,socialFail,socialProvider,socialSlot,type SocialProvider} from './socialPublishing'
import {socialGoogleApp} from './socialGoogleApp'

export class SocialRemoteError extends Error {
    constructor(public code:string,public uncertain=false,public status=502){super('채널 API 권한·계정·앱 심사 상태를 확인하세요.');this.name='SocialRemoteError'}
}
export const FACEBOOK_VERSION='v26.0'
export const FACEBOOK_GRAPH='https://graph.facebook.com/'+FACEBOOK_VERSION
const hosts=['graph.facebook.com','rupload.facebook.com','oauth2.googleapis.com','www.googleapis.com','graph.instagram.com','api.instagram.com','graph.threads.com','open.tiktokapis.com']
export async function socialRequest(url:string,init:RequestInit={},fetcher:typeof fetch=fetch){
    const u=new URL(url);if(u.protocol!=='https:'||!hosts.includes(u.hostname)||u.username||u.password)throw new SocialRemoteError('provider_host')
    let response:Response
    try{response=await fetcher(url,{...init,redirect:'error',signal:AbortSignal.timeout(25000),cache:'no-store'})}catch{throw new SocialRemoteError('provider_connection',init.method==='POST'||init.method==='PUT')}
    if(Number(response.headers.get('content-length')||0)>1048576)throw new SocialRemoteError('provider_response_size',true)
    let value:any;try{const reader=response.body?.getReader(),parts:Uint8Array[]=[];let size=0;if(reader)while(true){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>1048576){await reader.cancel();throw Error()}parts.push(r.value)}const body=Buffer.concat(parts).toString();value=body?JSON.parse(body):{}}catch{throw new SocialRemoteError('provider_response_invalid',true)}
    const error=value.error,code=typeof error==='string'?error:error?.code
    if(!response.ok||error&&code!=='ok'){const safe=String(code||response.status).replace(/[^a-zA-Z0-9_.-]/g,'').slice(0,80);throw new SocialRemoteError('provider_'+safe,response.status>=500||response.status===408||response.status===429,response.status===401?401:502)}
    return value
}
export function socialOrigin(request?:Request){
    if(request&&process.env.NODE_ENV!=='production'){const u=new URL(request.url);if(['localhost','127.0.0.1'].includes(u.hostname))return u.origin}
    const origin=process.env.SOCIAL_PUBLISH_ORIGIN||'https://studio.airing.work',u=new URL(origin)
    if(u.protocol!=='https:'||u.pathname!=='/'||u.username||u.password||u.search||u.hash)throw new SocialError('채널 게시 도메인을 확인하세요.',503)
    return u.origin
}
export const socialCallback=(origin:string,provider:SocialProvider,managed=false)=>managed&&provider==='youtube'?`${origin}/api/admin/google-drive/oauth/callback`:`${origin}/api/commerce/social/oauth/${provider}/callback`
export const SOCIAL_SCOPES:Record<SocialProvider,string[]>={facebook:['pages_show_list','pages_read_engagement','pages_manage_posts'],youtube:['https://www.googleapis.com/auth/youtube.upload','https://www.googleapis.com/auth/youtube.readonly'],instagram:['instagram_business_basic','instagram_business_content_publish'],threads:['threads_basic','threads_content_publish'],tiktok:['user.info.basic','video.publish']}
export type SocialApp={revision:number;client_id:string;client_secret:string;public_access:boolean;domain_verified:boolean;source?:'air_managed'}
export type SocialAccount={provider:SocialProvider;id:string;name:string;username:string;access_token:string;refresh_token:string;expires_at:number;connected_at:string;revision:number;app_revision:number;revoked:boolean;scope:string[];refresh_until?:number}
export class SocialOAuth {
    constructor(public readonly store=new SocialStore(),private readonly fetcher:typeof fetch=fetch,private readonly managedGoogle=socialGoogleApp){}
    async app(owner:string,provider:SocialProvider):Promise<SocialApp>{const r=await this.store.get(socialKey(owner,'apps',provider));if(!r)socialFail('먼저 이 채널의 개발자 앱 설정을 저장하세요.');const app:SocialApp=this.store.unpack(r);if(app.source==='air_managed'){if(provider!=='youtube')socialFail('운영 Google 앱은 유튜브 연결에만 사용하세요.');const current=await this.managedGoogle();if(!current||current.client_id!==app.client_id)socialFail('운영 Google 앱이 변경됐습니다. 다시 연결하세요.',409);return{...app,client_secret:current.client_secret}}return app}
    async useManaged(owner:string,input:any){const provider=socialProvider(input.channel);if(provider!=='youtube')socialFail('운영 Google 앱은 유튜브 연결에만 사용하세요.');const app=await this.managedGoogle();if(!app)socialFail('운영 Google 앱 설정이 없습니다. 직접 앱을 설정하세요.');const key=socialKey(owner,'apps',provider),row=await this.store.get(key),old=row?this.store.unpack(row):null;if((old?.revision||0)!==input.expected_revision)socialFail('앱 설정이 바뀌었습니다. 새로 불러오세요.',409);const next:SocialApp={revision:(old?.revision||0)+1,client_id:app.client_id,client_secret:'',public_access:false,domain_verified:false,source:'air_managed'};if(!(row?await this.store.cas(row,next):await this.store.insert(key,next)))socialFail('앱 설정이 변경됐습니다.',409);return this.appSummary(next)}
    async configure(owner:string,input:any){const provider=socialProvider(input.channel),key=socialKey(owner,'apps',provider),row=await this.store.get(key),old=row?this.store.unpack(row):null
        if((old?.revision||0)!==input.expected_revision)socialFail('앱 설정이 바뀌었습니다. 새로 불러오세요.',409)
        const client_id=String(input.client_id||'').trim(),client_secret=String(input.client_secret||old?.client_secret||'').trim()
        if(!/^[A-Za-z0-9._-]{3,250}$/.test(client_id)||client_secret.length<8||client_secret.length>500||/[\x00-\x20]/.test(client_secret))socialFail('앱 ID와 앱 시크릿을 확인하세요.')
        const value:SocialApp={revision:(old?.revision||0)+1,client_id,client_secret,public_access:input.public_access===true,domain_verified:input.domain_verified===true}
        if(!(row?await this.store.cas(row,value):await this.store.insert(key,value)))socialFail('앱 설정이 변경되었습니다.',409)
        return this.appSummary(value)
    }
    appSummary(app:SocialApp){return{revision:app.revision,client_id:app.client_id,configured:true,public_access:app.public_access,domain_verified:app.domain_verified,source:app.source||'custom'}}
    async summary(owner:string,provider:SocialProvider){const [a,c]=await Promise.all([this.store.get(socialKey(owner,'apps',provider)),this.store.get(socialKey(owner,'accounts',provider))]);const app=a?this.store.unpack(a):null,account=c?this.store.unpack(c):null,managed=provider==='youtube'?await this.managedGoogle():null;return{managed_available:!!managed,app:app?this.appSummary(app):{revision:0,configured:false,client_id:'',public_access:false,domain_verified:false},account:account&&!account.revoked?{id:account.id,name:account.name,username:account.username,connected_at:account.connected_at,expires_at:account.expires_at,revision:account.revision,app_revision:account.app_revision,app_current:account.app_revision===app?.revision&&(!app?.source||managed?.client_id===app.client_id)}:null}}
    async start(owner:string,provider:SocialProvider,origin:string,seriesChannel?:string,additional=false,expectedId=''){
        if(provider==='facebook'&&(typeof expectedId!=='string'||!/^\d{3,32}$/.test(expectedId)))
            socialFail('게시할 페이스북 페이지의 숫자 ID를 입력하세요.')
        if(expectedId)socialSlot(expectedId)
        if(seriesChannel&&(provider!=='youtube'||!/^UC[\w-]{22}$/.test(seriesChannel)))socialFail('예약 채널을 확인하세요.')
        const app=await this.app(owner,provider),state=randomBytes(32).toString('base64url'),nonce=randomBytes(32).toString('base64url'),key=socialKey(owner,'oauth',socialHash(state))
        const value={owner,provider,origin,seriesChannel,additional,expectedId,nonce:socialHash(nonce),app_revision:app.revision,expires:Date.now()+600000,used:false}
        if(!await this.store.insert(key,value))socialFail('연결 요청을 다시 시작하세요.',409)
        // State carries an opaque owner hash so callbacks can locate only this exact nonce.
        const stateValue=(app.source==='air_managed'?'social_yt.':'')+socialHash(owner.toLowerCase())+'.'+state,u=new URL(provider==='youtube'?'https://accounts.google.com/o/oauth2/v2/auth':provider==='instagram'?'https://www.instagram.com/oauth/authorize':provider==='threads'?'https://threads.com/oauth/authorize':provider==='facebook'?'https://www.facebook.com/'+FACEBOOK_VERSION+'/dialog/oauth':'https://www.tiktok.com/v2/auth/authorize/')
        u.searchParams.set(provider==='tiktok'?'client_key':'client_id',app.client_id);u.searchParams.set('redirect_uri',socialCallback(origin,provider,app.source==='air_managed'));u.searchParams.set('response_type','code');u.searchParams.set('state',stateValue);u.searchParams.set('scope',SOCIAL_SCOPES[provider].join(provider==='youtube'?' ':','))
        if(provider==='youtube'){u.searchParams.set('access_type','offline');u.searchParams.set('prompt','consent')}if(provider==='instagram'){u.searchParams.set('enable_fb_login','0');u.searchParams.set('force_authentication','1')}
        return{url:u.toString(),nonce}
    }
    private async request(url:string,body?:Record<string,string>,token?:string){return socialRequest(url,{...(body?{method:'POST',body:new URLSearchParams(body)}:{}),headers:{...(body?{'Content-Type':'application/x-www-form-urlencoded'}:{}),...(token?{Authorization:'Bearer '+token}:{})}},this.fetcher)}
    private async facebookPage(app:SocialApp,code:string,redirect_uri:string,pageId:string){
        // Only a Page token is persisted. Never select the first Page on the user's behalf.
        const exchange=(params:Record<string,string>)=>this.request(FACEBOOK_GRAPH+'/oauth/access_token?'+
            new URLSearchParams({client_id:app.client_id,client_secret:app.client_secret,...params}))
        const short=await exchange({code,redirect_uri})
        if(!short.access_token)socialFail('Facebook 로그인 권한을 확인하세요.')
        const user=await exchange({grant_type:'fb_exchange_token',fb_exchange_token:short.access_token})
        if(!user.access_token)socialFail('Facebook 장기 연결에 실패했습니다.')
        const grants=await this.request(FACEBOOK_GRAPH+'/me/permissions',undefined,user.access_token)
        const scope=(grants.data||[]).filter((p:any)=>p.status==='granted').map((p:any)=>p.permission)
        if(!SOCIAL_SCOPES.facebook.every(s=>scope.includes(s)))socialFail('페이지 게시 권한을 모두 허용하세요.')
        const page=await this.request(FACEBOOK_GRAPH+'/'+pageId+'?fields=id,name,access_token',undefined,user.access_token)
        if(!page.access_token||page.id!==pageId)socialFail('선택한 페이지의 관리 및 게시 권한을 확인하세요.')
        return {access_token:page.access_token,scope}
    }
    async identity(provider:SocialProvider,token:string){
        if(provider==='youtube'){const r=await this.request('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',undefined,token),items=r.items||[];if(items.length!==1)socialFail('OAuth에서 사용할 유튜브 채널 하나를 선택하세요.');return{id:String(items[0].id),name:String(items[0].snippet?.title||''),username:String(items[0].snippet?.customUrl||'')}}
        if(provider==='facebook'){
            const page=await this.request(FACEBOOK_GRAPH+'/me?fields=id,name',undefined,token)
            return {id:String(page.id||''),name:String(page.name||''),username:''}
        }
        if(provider==='instagram'){const r=await this.request('https://graph.instagram.com/me?fields=user_id,username,account_type',undefined,token);if(!['BUSINESS','MEDIA_CREATOR'].includes(r.account_type))socialFail('Instagram 비즈니스·크리에이터 계정을 연결하세요.');return{id:String(r.user_id||r.id||''),name:String(r.username||''),username:String(r.username||'')}}
        if(provider==='threads'){const r=await this.request('https://graph.threads.com/v1.0/me?fields=id,username',undefined,token);return{id:String(r.id||''),name:String(r.username||''),username:String(r.username||'')}}
        const r=await this.request('https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name',undefined,token),u=r.data?.user;return{id:String(u?.open_id||''),name:String(u?.display_name||''),username:''}
    }
    async finish(provider:SocialProvider,state:string,nonce:string,code:string,origin:string){
        if(!/^[a-f0-9]{64}\.[A-Za-z0-9_-]{43}$/.test(state)||!nonce||!code||code.length>4096)socialFail('연결 확인 정보가 없거나 만료됐습니다.')
        const [ownerHash,random]=state.split('.'),key=`air_social_v1:${ownerHash}:oauth:${socialHash(random)}`,row=await this.store.get(key),v=row?this.store.unpack(row):null
        if(!row||v.used||v.provider!==provider||v.origin!==origin||v.nonce!==socialHash(nonce)||v.expires<Date.now())socialFail('연결 요청이 만료됐습니다. 설정에서 다시 연결하세요.',409)
        const app=await this.app(v.owner,provider);if(v.app_revision!==app.revision)socialFail('앱 설정이 바뀌었습니다. 다시 연결하세요.',409)
        if(!await this.store.cas(row,{...v,used:true}))socialFail('이미 처리한 연결 요청입니다.',409)
        const callback=socialCallback(origin,provider,app.source==='air_managed'),base={client_id:app.client_id,client_secret:app.client_secret,code,grant_type:'authorization_code',redirect_uri:callback}
        let token:any
        if(provider==='youtube')token=await this.request('https://oauth2.googleapis.com/token',base)
        else if(provider==='facebook')token=await this.facebookPage(app,code,callback,v.expectedId)
        else if(provider==='tiktok'){const {client_id,...rest}=base;token=await this.request('https://open.tiktokapis.com/v2/oauth/token/',{...rest,client_key:client_id})}
        else{token=await this.request(provider==='instagram'?'https://api.instagram.com/oauth/access_token':'https://graph.threads.com/oauth/access_token',base);if(provider==='instagram'&&Array.isArray(token.data))token=token.data[0]||{};if(!token.access_token)socialFail('채널 인증 코드를 확인하지 못했습니다. 다시 연결하세요.');const u=new URL(provider==='instagram'?'https://graph.instagram.com/access_token':'https://graph.threads.com/access_token');u.searchParams.set('grant_type',provider==='instagram'?'ig_exchange_token':'th_exchange_token');u.searchParams.set('client_secret',app.client_secret);u.searchParams.set('access_token',token.access_token);token={...token,...await this.request(u.toString())}}
        if(!token.access_token)socialFail('게시 권한을 받지 못했습니다. 다시 연결하세요.')
        const granted=token.scope||token.permissions,scopes=typeof granted==='string'?granted.split(/[ ,]+/):Array.isArray(granted)?granted:SOCIAL_SCOPES[provider]
        if(!SOCIAL_SCOPES[provider].every(s=>scopes.includes(s)))socialFail('필수 게시 권한을 모두 허용하세요.')
        const identity=await this.identity(provider,token.access_token);if(!/^[A-Za-z0-9_-]{3,128}$/.test(identity.id)||!identity.name)socialFail('연결 계정 확인에 실패했습니다.')
        if(v.seriesChannel&&(provider!=='youtube'||identity.id!==v.seriesChannel||!token.refresh_token))socialFail('예약에 지정된 유튜브 채널의 오프라인 업로드 권한을 허용하세요.',409)
        if(v.expectedId&&v.expectedId!==identity.id)socialFail('다시 연결할 계정과 다른 계정입니다.',409)
        // Keep the original provider key for existing auto-publish and series workflows.
        let accountKey=socialKey(v.owner,'series_channel',v.seriesChannel)
        if(!v.seriesChannel){
            const primaryKey=socialKey(v.owner,'accounts',provider)
            const extraKey=socialKey(v.owner,'profiles',provider+':'+identity.id)
            const [primaryRow,extraRow]=await Promise.all([this.store.get(primaryKey),this.store.get(extraKey)])
            const primary=primaryRow?this.store.unpack(primaryRow):null
            const extra=extraRow?this.store.unpack(extraRow):null
            const useExtra=primary?.id!==identity.id&&(v.additional||!!extra&&!extra.revoked||!!primary?.id||!!primary&&!primary.revoked)
            accountKey=useExtra?extraKey:primaryKey
        }
        const before=await this.store.get(accountKey),old=before?this.store.unpack(before):null
        if(!v.seriesChannel&&old&&!old.revoked&&old.id!==identity.id)socialFail('다른 계정이 이미 연결되었습니다.',409)
        const account:SocialAccount={provider,...identity,access_token:token.access_token,refresh_token:token.refresh_token||'',expires_at:provider==='facebook'?0:Date.now()+Math.max(60,Number(token.expires_in)||3600)*1000,connected_at:new Date().toISOString(),revision:(old?.revision||0)+1,app_revision:app.revision,revoked:false,scope:scopes}
        if(!(before?await this.store.cas(before,account):await this.store.insert(accountKey,account)))socialFail('계정 연결이 변경됐습니다. 다시 연결하세요.',409)
        return{owner:v.owner,name:identity.name,seriesChannel:v.seriesChannel as string|undefined}
    }
    async disconnect(owner:string,provider:SocialProvider,revision:number,slot='',expectedId=''){const r=await this.store.get(socialSlot(slot)?socialKey(owner,'profiles',provider+':'+slot):socialKey(owner,'accounts',provider));if(!r)return;if((expectedId&&this.store.unpack(r).id!==expectedId)||this.store.unpack(r).revision!==revision)socialFail('최신 계정 연결을 확인하세요.',409);if(!await this.store.cas(r,{provider,id:this.store.unpack(r).id,revoked:true,revision:revision+1}))socialFail('계정 연결이 변경됐습니다.',409)}
    async access(owner:string,provider:SocialProvider,seriesChannel?:string,slot=''):Promise<SocialAccount>{
        let row=await this.store.get(seriesChannel?socialKey(owner,'series_channel',seriesChannel):socialSlot(slot)?socialKey(owner,'profiles',provider+':'+slot):socialKey(owner,'accounts',provider));if(!row)socialFail('게시 계정을 먼저 연결하세요.');let a:SocialAccount=this.store.unpack(row),app=await this.app(owner,provider)
        if((slot&&(a.provider!==provider||a.id!==slot))||(seriesChannel&&(provider!=='youtube'||a.id!==seriesChannel))||a.revoked||a.app_revision!==app.revision)socialFail('앱 설정이 바뀌었거나 연결이 해제됐습니다. 다시 연결하세요.',409)
        // Long-lived Page tokens have no scheduled expiry. Verify identity on each send.
        if(provider==='facebook')return a
        const refreshAhead=(provider==='threads'||provider==='instagram')&&Date.parse(a.connected_at)<Date.now()-86400000?7*86400000:300000
        if(a.expires_at>Date.now()+refreshAhead)return a
        const lock=(a as any).refresh_lock_until;if(lock&&lock>Date.now())socialFail('계정 연결을 갱신 중입니다. 잠시 후 다시 확인하세요.',409)
        const locked=await this.store.cas(row,{...a,refresh_lock_until:Date.now()+120000});if(!locked)socialFail('계정 갱신 상태가 변경됐습니다.',409);row=locked
        try{let token:any
            if(provider==='youtube'){if(!a.refresh_token)socialFail('유튜브 계정을 다시 연결하세요.');token=await this.request('https://oauth2.googleapis.com/token',{client_id:app.client_id,client_secret:app.client_secret,refresh_token:a.refresh_token,grant_type:'refresh_token'})}
            else if(provider==='tiktok'){if(!a.refresh_token)socialFail('틱톡 계정을 다시 연결하세요.');token=await this.request('https://open.tiktokapis.com/v2/oauth/token/',{client_key:app.client_id,client_secret:app.client_secret,refresh_token:a.refresh_token,grant_type:'refresh_token'})}
            else{if(a.expires_at<=Date.now())socialFail('채널 연결이 만료됐습니다. 다시 연결하세요.');const u=new URL(provider==='instagram'?'https://graph.instagram.com/refresh_access_token':'https://graph.threads.com/refresh_access_token');u.searchParams.set('grant_type',provider==='instagram'?'ig_refresh_token':'th_refresh_token');u.searchParams.set('access_token',a.access_token);try{token=await this.request(u.toString())}
                catch(e){if(a.expires_at>Date.now()+300000&&e instanceof SocialRemoteError){
                    await this.store.cas(row,{...a,refresh_lock_until:0})
                    return a
                }throw e}}
            if(!token.access_token)socialFail('계정 갱신에 실패했습니다. 다시 연결하세요.');const identity=await this.identity(provider,token.access_token);if(identity.id!==a.id)socialFail('갱신된 계정이 기존 계정과 다릅니다.',409)
            a={...a,access_token:token.access_token,refresh_token:token.refresh_token||a.refresh_token,expires_at:Date.now()+Number(token.expires_in||3600)*1000};delete(a as any).refresh_lock_until
            if(!await this.store.cas(row,a))socialFail('계정 연결 버전이 변경됐습니다.',409);return a
        }catch(e){await this.store.cas(row,{...a,refresh_lock_until:0}).catch(()=>null);throw e}
    }
}

export const socialNonce=(req:Request)=>/(?:^|;\s*)air_social_oauth_v2=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.get('cookie')||'')?.[1]||/(?:^|;\s*)air_social_oauth=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.get('cookie')||'')?.[1]||''
export function socialOAuthRedirect(origin:string,result:string,series=false){return new Response(null,{status:303,headers:{Location:origin+(series?'/std?tab=settings&settings_tab=daily_series&social_oauth=':'/std?social_oauth=')+result,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Set-Cookie':`air_social_oauth_v2=; Path=/api; HttpOnly; SameSite=Lax; Max-Age=0${origin.startsWith('https:')?'; Secure':''}`}})}
export async function completeSocialYoutubeOAuth(req:Request){const origin=socialOrigin(req),u=new URL(req.url),state=u.searchParams.get('state')||'';let result='failed',series=false;try{if(!u.searchParams.has('error')&&state.startsWith('social_yt.')){const saved=await new SocialOAuth().finish('youtube',state.slice('social_yt.'.length),socialNonce(req),u.searchParams.get('code')||'',origin);series=!!saved.seriesChannel;result='connected'}}catch{}return socialOAuthRedirect(origin,result,series)}

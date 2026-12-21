import {randomBytes} from 'node:crypto'
import {SocialStore,socialHash,socialKey} from './socialPublishingStore'
import {Ali1688Api,Ali1688Error,ali1688ItemId,ALI1688_CALLBACK} from './ali1688Api'
import {ali1688Catalog} from './ali1688Catalog'

type Options={country:string;price_mode:'wholesale'|'consign';purchase_quantity:number}
const DEFAULTS:Options={country:'ko',price_mode:'wholesale',purchase_quantity:1}
const key=(owner:string)=>socialKey(owner,'ali1688')
const nonceKey=(ownerHash:string,stateHash:string)=>`air_social_v1:${ownerHash}:ali1688_oauth:${stateHash}`
function fail(code:string,message:string,status=400):never{throw new Ali1688Error('ali1688_'+code,message,status)}
export function ali1688Options(v:any):Options{
    if(!v||!['ko','en','ja','zh'].includes(v.country)||!['wholesale','consign'].includes(v.price_mode)||!Number.isSafeInteger(v.purchase_quantity)||v.purchase_quantity<1||v.purchase_quantity>1000000)fail('options_invalid','1688 언어·구매 방식·실제 구매 수량을 확인하세요.')
    return{country:v.country,price_mode:v.price_mode,purchase_quantity:v.purchase_quantity}
}
export function ali1688Tokens(v:any,prior?:any){
    const now=Date.now(),seconds=Number(v.expires_in)
    if(typeof v.access_token!=='string'||v.access_token.length<8||v.access_token.length>4096||!Number.isSafeInteger(seconds)||seconds<=0||seconds>365*86400)fail('token_invalid','1688 토큰과 유효 기간을 확인하지 못했습니다.')
    const account_id=String(v.memberId||v.aliId||prior?.account_id||'');if(!account_id||prior?.account_id&&prior.account_id!==account_id)fail('account_changed','1688 계정 정보가 없거나 기존 연결과 다릅니다.',409)
    let refresh_until=prior?.refresh_until||0
    if(Object.hasOwn(v,'refresh_token_timeout')){
        const m=/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})([+-]\d{2})(\d{2})$/.exec(String(v.refresh_token_timeout))
        refresh_until=m?Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${m[7]}:${m[8]}`):0
        if(!Number.isFinite(refresh_until)||refresh_until<now||refresh_until>now+3*365*86400000)refresh_until=0
    }
    return{access_token:v.access_token,refresh_token:typeof v.refresh_token==='string'?v.refresh_token:prior?.refresh_token||'',expires_at:now+seconds*1000,refresh_until,account_id,connected_at:prior?.connected_at||new Date().toISOString()}
}
export class Ali1688Connection{
    constructor(private readonly store=new SocialStore(),private readonly api=new Ali1688Api()){}
    private async current(owner:string){const row=await this.store.get(key(owner));return{row,value:row?this.store.unpack(row):null}}
    async revision(owner:string,url:string){if(!ali1688ItemId(url))return 'public';const{value}=await this.current(owner);return '1688:'+(value?String(value.revision)+':'+String(!!value.enabled)+':'+String(!!value.account):'unconfigured')}
    private public(value:any,origin:string){const a=value?.account,refresh=!!a?.refresh_token&&a.refresh_until>Date.now(),connected=!!value?.enabled&&!!a&&(a.expires_at>Date.now()||refresh)
        return{revision:value?.revision||0,configured:!!value?.app?.app_key,app_key_suffix:value?.app?.app_key?.slice(-4)||'',connected,state:connected?'connected':value?.app?value.enabled&&a?'reconnect_required':'app_saved':'not_configured',options:value?.options||DEFAULTS,api_terms_confirmed:value?.api_terms_confirmed===true,expires_at:a?.expires_at||null,refresh_until:a?.refresh_until||null,verified_at:value?.verified_at||null,callback_url:origin+ALI1688_CALLBACK,last_error_code:value?.last_error_code||null}
    }
    async state(owner:string,origin:string){return this.public((await this.current(owner)).value,origin)}
    async configure(owner:string,b:any,origin:string){
        const{row,value}=await this.current(owner);if(b.expected_revision!==(value?.revision||0))fail('revision_changed','1688 연결 설정이 변경됐습니다. 다시 불러오세요.',409)
        b={...b,app_key:b.app_key||value?.app?.app_key};if(typeof b.app_key!=='string'||!/^[A-Za-z0-9_-]{4,64}$/.test(b.app_key))fail('app_key_invalid','발급받은 1688 App Key를 입력하세요.')
        const secret=b.app_secret|| (value?.app?.app_key===b.app_key?value.app.app_secret:'');if(typeof secret!=='string'||!/^[\x21-\x7e]{16,256}$/.test(secret))fail('app_secret_invalid','발급받은 1688 App Secret을 입력하세요.')
        if(b.api_terms_confirmed!==true)fail('terms_required','1688 콘솔에서 상품 조회 권한·호출 요금을 확인하고 체크하세요.');const same=value?.app?.app_key===b.app_key&&value?.app?.app_secret===secret,next={contract:'ali1688_connection/v1',revision:(value?.revision||0)+1,enabled:true,app:{app_key:b.app_key,app_secret:secret},options:ali1688Options(b.options),api_terms_confirmed:true,account:same?value.account:null,verified_at:null,last_error_code:null}
        if(!(row?await this.store.cas(row,next):await this.store.insert(key(owner),next)))fail('revision_changed','1688 연결 저장이 충돌했습니다.',409)
        return this.public(next,origin)
    }
    async start(owner:string,revision:number,origin:string){
        const{value}=await this.current(owner);if(!value?.app||value.revision!==revision)fail('app_required','1688 앱 설정을 먼저 저장하세요.',409)
        const random=randomBytes(32).toString('base64url'),nonce=randomBytes(32).toString('base64url'),ownerHash=socialHash(owner.toLowerCase()),state=ownerHash+'.'+random
        if(!await this.store.insert(nonceKey(ownerHash,socialHash(random)),{owner,revision,origin,nonce:socialHash(nonce),expires:Date.now()+600000,used:false}))fail('state_failed','1688 연결 요청을 준비하지 못했습니다.')
        const u=new URL('https://auth.1688.com/oauth/authorize');u.search=new URLSearchParams({site:'1688',client_id:value.app.app_key,redirect_uri:origin+ALI1688_CALLBACK,state}).toString()
        return{url:u.href,nonce}
    }
    async finish(state:string,nonce:string,code:string,origin:string){
        if(!/^[a-f0-9]{64}\.[A-Za-z0-9_-]{43}$/.test(state)||!/^[A-Za-z0-9_-]{43}$/.test(nonce)||!code||code.length>4096)fail('oauth_invalid','1688 연결 확인 정보가 올바르지 않습니다.')
        const[ownerHash,random]=state.split('.'),row=await this.store.get(nonceKey(ownerHash,socialHash(random))),v=row&&this.store.unpack(row)
        if(!row||!v||v.used||v.expires<Date.now()||v.origin!==origin||v.nonce!==socialHash(nonce)||socialHash(v.owner.toLowerCase())!==ownerHash)fail('oauth_expired','1688 연결 요청이 만료되었거나 브라우저가 다릅니다.',409)
        const current=await this.current(v.owner);if(!current.row||current.value.revision!==v.revision)fail('revision_changed','연결 중 1688 앱 설정이 변경됐습니다.',409)
        if(!await this.store.cas(row,{...v,used:true}))fail('oauth_used','이미 처리한 1688 연결 요청입니다.',409)
        const token=await this.api.token(current.value.app,{code,redirect_uri:origin+ALI1688_CALLBACK}),account=ali1688Tokens(token),next={...current.value,account,enabled:true,revision:current.value.revision+1,verified_at:null,last_error_code:null}
        if(!await this.store.cas(current.row,next))fail('revision_changed','1688 연결 중 설정이 변경됐습니다. 다시 연결하세요.',409)
        return{connected:true}
    }
    async disconnect(owner:string,revision:number,origin:string){const{row,value}=await this.current(owner);if(!row||value.revision!==revision)fail('revision_changed','1688 연결 설정을 다시 불러오세요.',409);const next={...value,enabled:false,account:null,revision:value.revision+1,verified_at:null};if(!await this.store.cas(row,next))fail('revision_changed','1688 연결 상태가 변경됐습니다.',409);return this.public(next,origin)}
    private async access(owner:string){
        const{row,value}=await this.current(owner);if(!row||!value?.enabled||!value.account)fail('authorization_required','설정 → 상품 수집·공급처에서 1688 앱을 저장하고 계정을 연결하세요.',409)
        let a=value.account;if(a.expires_at>Date.now()+30000)return{value,row}
        if(!a.refresh_token||a.refresh_until<=Date.now())fail('authorization_expired','1688 연결이 만료됐습니다. 계정을 다시 연결하세요.',401)
        if(value.refresh_lock_until>Date.now())fail('refresh_busy','1688 연결을 갱신 중입니다. 잠시 후 다시 조회하세요.',409)
        const locked=await this.store.cas(row,{...value,refresh_lock_until:Date.now()+45000});if(!locked)fail('refresh_busy','1688 연결 갱신이 진행 중입니다.',409)
        try{const token=await this.api.token(value.app,{refresh_token:a.refresh_token});a=ali1688Tokens(token,a);const next={...value,account:a,refresh_lock_until:0,last_error_code:null};const updated=await this.store.cas(locked,next);if(!updated)fail('revision_changed','1688 연결 버전이 변경됐습니다.',409);return{row:updated,value:next}}
        catch(e){await this.store.cas(locked,{...value,refresh_lock_until:0,last_error_code:e instanceof Ali1688Error?e.code:'ali1688_refresh_failed'}).catch(()=>null);throw e}
    }
    async product(owner:string,url:string){
        const item=ali1688ItemId(url);if(!item)return null
        const state=await this.current(owner);if(!state.value?.app||!state.value.enabled||!state.value.api_terms_confirmed)fail('authorization_required','설정 → 상품 수집·공급처에서 1688 앱 권한·요금을 확인하고 계정을 연결하세요.',409)
        const{value}=await this.access(owner),raw=await this.api.product(value.app,value.account.access_token,item,value.options,socialHash(owner.toLowerCase()).slice(0,32)),result=ali1688Catalog(raw,url,value.options)
        const fresh=await this.current(owner);if(!fresh.value?.enabled||fresh.value.revision!==value.revision)fail('revision_changed','상품 조회 중 1688 연결이 변경됐습니다.',409)
        return result
    }
    async verify(owner:string,url:string,origin:string){const before=await this.current(owner),result=await this.product(owner,url);if(!result)fail('authorization_required','1688 앱과 계정을 먼저 연결하세요.',409);const{row,value}=await this.current(owner),at=new Date().toISOString();if(!row||!value?.enabled||value.revision!==before.value?.revision||!await this.store.cas(row,{...value,verified_at:at,last_error_code:null}))fail('revision_changed','상품 검증 중 1688 연결이 변경됐습니다.',409);return{connection:this.public({...value,verified_at:at},origin),verification:{product_name:result.product.name,variant_count:result.variant_catalog.variants.length,stock_known:result.variant_catalog.variants.filter(v=>v.source_inventory?.stock!==null).length,stock_unknown:result.variant_catalog.variants.filter(v=>v.source_inventory?.stock===null).length,source_image_count:result.variant_catalog.photos.length,fetched_at:result.source.fetched_at,issues:result.variant_catalog.issues}}
    }
}

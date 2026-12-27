import {createHash,randomBytes} from 'node:crypto'
import {digest,getRow,insert,replace,type Row} from './webSeriesStore'

export const issuer='https://studio.airing.work'
export const resource=issuer+'/mcp'
export const metadata=issuer+'/.well-known/oauth-protected-resource/mcp'
export const client='https://chatgpt.com/oauth/client.json'
export const registeredClient='air-studio-chatgpt'
export const callback='https://chatgpt.com/connector_platform_oauth_redirect'
export const read='studio.read', write='studio.schedule'
const prefix='air_chatgpt_link_v1:'
const token=(kind:string,owner:string)=>[kind,digest(owner),randomBytes(32).toString('base64url')].join('.')
export class OAuthError extends Error {}
const invalid=()=>new OAuthError('invalid_grant')
type Consent={client:string;scope:string;challenge:string;state:string}
type Pending=Consent & {hash:string;expires:number}
type Active={client:string;scope:string;access:string;refresh:string;previous?:string;accessUntil:number;refreshUntil:number}
type Link={owner:string;pending?:Pending;active?:Active}
function scopes(value:string){
    const result=Array.from(new Set(value.split(' ').filter(Boolean)))
    if(!result.includes(read)||result.some(s=>s!==read&&s!==write))throw new OAuthError('invalid_scope')
    return result.join(' ')
}
export async function authorization(p:URLSearchParams):Promise<Consent>{
    const id=p.get('client_id')||'',challenge=p.get('code_challenge')||'',state=p.get('state')||''
    if(![client,registeredClient].includes(id)||p.get('redirect_uri')!==callback||p.get('resource')!==resource||p.get('response_type')!=='code'||p.get('code_challenge_method')!=='S256'||!/^[\w-]{43}$/.test(challenge)||state.length>2048)throw new OAuthError('invalid_request')
    if(id===client){
        const response=await fetch(client,{redirect:'error',next:{revalidate:3600},signal:AbortSignal.timeout(6000)})
        const document=response.ok&&await response.json()
        if(document.client_id!==id||!document.redirect_uris?.includes(callback))throw new OAuthError('invalid_client')
    }
    return {client:id,scope:scopes(p.get('scope')??read),challenge,state}
}
export function redirect(consent:Consent,code?:string){
    const url=new URL(callback)
    url.searchParams.set(code?'code':'error',code||'access_denied')
    if(consent.state)url.searchParams.set('state',consent.state)
    url.searchParams.set('iss',issuer)
    return url.toString()
}
function unpack(row:Row):Link{return JSON.parse(row.value)}
async function save(owner:string,row:Row|null,link:Link){
    const value=JSON.stringify(link)
    if(!(row?await replace(row,value):await insert(prefix+digest(owner),value)))throw invalid()
}
export async function linked(owner:string){
    const row=await getRow(prefix+digest(owner))
    const active=row&&unpack(row).active
    return !!active&&active.refreshUntil>Date.now()
}
export async function disconnect(owner:string){
    const row=await getRow(prefix+digest(owner))
    if(row)await save(owner,row,{owner})
}
export async function approve(owner:string,c:Consent){
    const row=await getRow(prefix+digest(owner)),code=token('code',owner)
    await save(owner,row,{...(row?unpack(row):{owner}),pending:{...c,hash:digest(code),expires:Date.now()+300000}})
    return code
}
async function lookup(raw:string,kind:string){
    const parts=raw.split('.')
    if(parts.length!==3||parts[0]!==kind||!/^[0-9a-f]{64}$/.test(parts[1])||!/^[\w-]{43}$/.test(parts[2]))throw invalid()
    const row=await getRow(prefix+parts[1])
    if(!row)throw invalid()
    const link=unpack(row)
    if(digest(link.owner)!==parts[1])throw invalid()
    return {row,link}
}
export async function bearer(raw:string,required:string){
    const {link}=await lookup(raw,'access'),a=link.active
    if(!a||a.accessUntil<=Date.now()||a.access!==digest(raw))throw invalid()
    if(!a.scope.split(' ').includes(required))throw new OAuthError('insufficient_scope')
    return link.owner
}
export async function exchange(p:URLSearchParams){
    const id=p.get('client_id')||''
    if(![registeredClient,client].includes(id))throw new OAuthError('invalid_client')
    if(p.get('resource')!==resource)throw new OAuthError('invalid_target')
    const grant=p.get('grant_type')
    if(grant!=='authorization_code'&&grant!=='refresh_token')throw new OAuthError('unsupported_grant_type')
    const refresh=grant==='refresh_token',raw=p.get(refresh?'refresh_token':'code')||''
    const {row,link}=await lookup(raw,refresh?'refresh':'code'),hash=digest(raw),now=Date.now()
    let scope:string
    if(refresh){
        const a=link.active
        if(!a||a.client!==id||a.refreshUntil<=now)throw invalid()
        if(a.previous===hash){await save(link.owner,row,{...link,active:undefined});throw invalid()}
        if(a.refresh!==hash)throw invalid()
        scope=p.has('scope')?scopes(p.get('scope')!):a.scope
        if(scope.split(' ').some(s=>!a.scope.split(' ').includes(s)))throw new OAuthError('invalid_scope')
    }else{
        const c=link.pending,verifier=p.get('code_verifier')||''
        if(!c||c.client!==id||c.hash!==hash||c.expires<=now||p.get('redirect_uri')!==callback||!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)||createHash('sha256').update(verifier).digest('base64url')!==c.challenge)throw invalid()
        scope=c.scope
        delete link.pending
    }
    const access_token=token('access',link.owner),refresh_token=token('refresh',link.owner)
    link.active={client:id,scope,access:digest(access_token),refresh:digest(refresh_token),previous:refresh?hash:undefined,accessUntil:now+3600000,refreshUntil:now+30*86400000}
    await save(link.owner,row,link)
    return {access_token,refresh_token,token_type:'Bearer',expires_in:3600,scope}
}

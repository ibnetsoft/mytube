import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto'
export const EGRESS='naver_local_egress/v1'
export type EgressRow={key:string;value:string;updated_at:string}
export type EgressStore={get:(key:string)=>Promise<EgressRow|null>;insert:(key:string,value:any)=>Promise<EgressRow|null>;cas:(row:EgressRow,value:any)=>Promise<EgressRow|null>;remove:(row:EgressRow)=>Promise<void>;pending:(prefix:string)=>Promise<EgressRow[]>;results?:(prefix:string)=>Promise<EgressRow[]>}
export type EgressConfig={owner:string;worker:string;ip:string;secret:string}
export function sealEgress(value:any,id:string,kind:string,secret:string){
    const iv=randomBytes(12),key=createHash('sha256').update('air-naver-egress/v1:'+secret).digest(),cipher=createCipheriv('aes-256-gcm',key,iv)
    cipher.setAAD(Buffer.from(EGRESS+':'+id+':'+kind));const data=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()])
    return[iv,cipher.getAuthTag(),data].map(b=>b.toString('base64url')).join('.')
}
export function openEgress(value:string,id:string,kind:string,secret:string){
    const parts=value.split('.');if(parts.length!==3)throw Error('egress_envelope_invalid')
    const[iv,tag,data]=parts.map(s=>Buffer.from(s,'base64url'));if(iv.length!==12||tag.length!==16)throw Error('egress_envelope_invalid')
    const decipher=createDecipheriv('aes-256-gcm',createHash('sha256').update('air-naver-egress/v1:'+secret).digest(),iv)
    decipher.setAAD(Buffer.from(EGRESS+':'+id+':'+kind));decipher.setAuthTag(tag)
    return JSON.parse(Buffer.concat([decipher.update(data),decipher.final()]).toString('utf8'))
}
export const egressPrefix=(c:EgressConfig)=>'naver_egress_v1:'+c.owner+':'+c.worker+':'
export function publicIpv4(ip:string){const p=ip.split('.');return p.length===4&&p.every(v=>/^\d{1,3}$/.test(v)&&Number(v)<=255)&&!['0','10','127'].includes(p[0])&&!(p[0]==='169'&&p[1]==='254')&&!(p[0]==='192'&&p[1]==='168')&&!(p[0]==='172'&&Number(p[1])>=16&&Number(p[1])<=31)&&Number(p[0])<224}
export function naverTarget(url:string){const u=new URL(url);if(u.protocol!=='https:'||u.hostname!=='api.commerce.naver.com'||u.port||u.username||u.password||u.hash||!/^\/external\/v[12]\//.test(u.pathname))throw Error('egress_target_rejected');return u.toString()}
export function validateEgressRequest(p:any,id:string,c:EgressConfig,now=Date.now()){
    if(p.contract!==EGRESS||p.id!==id||p.owner!==c.owner||p.worker!==c.worker||p.expected_ip!==c.ip||!Number.isFinite(p.expires)||p.expires<now||p.expires>now+90000)throw Error('egress_scope_or_expiry')
    if(p.kind==='probe')return p
    naverTarget(p.url)
    if(!['GET','POST','PUT','PATCH','DELETE'].includes(p.method)||typeof p.body!=='string'||p.body.length>20*1024*1024||!Array.isArray(p.headers)||p.headers.length>4
        ||p.headers.some((h:any)=>!Array.isArray(h)||h.length!==2||!['authorization','content-type','accept'].includes(h[0])||typeof h[1]!=='string'||/[\r\n]/.test(h[1])))throw Error('egress_request_invalid')
    if(!p.account||p.account.key!==`domestic_market_v1:${c.owner}:accounts:${p.account.id}`||!/^[a-f0-9-]{36}$/.test(p.account.id)||!Number.isInteger(p.account.revision))throw Error('egress_account_invalid')
    return p
}

import {randomBytes} from 'node:crypto'
import type {SocialStore} from './socialPublishingStore'
import {ensure,profileItems,rememberBindings,type Board,type Job} from './shoppingOps'

const indexKey=(prefix:string)=>'air_shop_directory_v1:'+prefix
const token=()=>randomBytes(12).toString('hex')

// The index points to an encrypted board. Only a current token on that board can resolve.
export async function prepareProfiles(store:SocialStore,boardKey:string,b:Board){
    if(!b.directory){
        const prefix=token()
        ensure(await store.insert(indexKey(prefix),{boardKey}),'상품 페이지 생성에 실패했습니다. 다시 시도하세요.',503)
        b.directory=prefix
    }
    rememberBindings(b)
    const previous=b.profiles||[]
    b.profiles=b.channels.map(c=>{
        const page=b.profiles?.find(p=>p.id===c.id)
        if(page&&(!page.account||page.account===c.account))return {...page,account:c.account}
        return {id:c.id,token:token(),account:c.account,hidden:[]}
    })
    if(b.cp)b.cp.bindings=b.cp.bindings.filter(x=>{
        const old=previous.find(p=>p.id===x.channel)
        return b.profiles?.some(p=>p.id===x.channel&&(!old||p.token===old.token))
    })
}

export async function publicProfile(store:SocialStore,slug:string){
    if(!/^[0-9a-f]{48}$/.test(slug))return null
    const ref=await store.get(indexKey(slug.slice(0,24)))
    if(!ref)return null
    const {boardKey}=store.unpack(ref)
    if(!/^air_social_v1:[a-f0-9]{64}:shoppingops:main$/.test(boardKey))return null
    const row=await store.get(boardKey)
    if(!row)return null
    const b:Board=store.unpack(row).board
    const page=b.profiles?.find(p=>b.directory!+p.token===slug)
    if(!page||page.disabled)return null
    const c=b.channels.find(x=>x.id===page.id&&x.account===page.account)
    if(!c)return null
    return {name:c.name,items:profileItems(b,page).filter(x=>!page.hidden.includes(x.id))}
}

export function changeVisibility(b:Board,channel:string,product:unknown,hidden:unknown){
    const page=b.profiles?.find(p=>p.id===channel)
    ensure(page&&typeof hidden==='boolean','페이지 설정을 확인하세요.')
    if(product===undefined){page.disabled=hidden;return}
    ensure(typeof product==='string'&&(page.hidden.includes(product)||profileItems(b,page).some(x=>x.id===product)),'등록된 상품을 선택하세요.')
    page.hidden=page.hidden.filter(x=>x!==product)
    if(hidden)page.hidden.push(product)
}

export function recordPublic(j:Job,post:any,video?:any){
    const r=post?.remote,s=post?.source,scheduled=j.preview?.privacy==='schedule'
    if(!j.approved||!j.product.cp||j.state!=='sent'||!j.post||!j.channel.account||
        !j.sha||!j.asset||!j.project||!post||post.state!=='completed'||post.channel!=='youtube'||
        post.opsId!==j.id||post.id!==j.post||post.account?.id!==j.channel.account||
        s?.sha256!==j.sha||s.asset_id!==j.asset||s.project_id!==j.project||
        r?.verified_channel_id!==j.channel.account||!/^[\w-]{11}$/.test(r.post_id)||
        !['processed','succeeded'].includes(r.verified_processing))return
    if(scheduled){
        if(post.publishAt!==j.at||!(Date.parse(j.at)<=Date.now()))return
    }else if(j.preview?.privacy!=='public'||post.settings?.privacy!=='public')return
    if(video){
        if(!scheduled||video.id!==r.post_id||video.snippet?.channelId!==j.channel.account||
            video.status?.privacyStatus!=='public'||video.status?.uploadStatus!=='processed')return
    }else if(r.verified_privacy!=='public')return
    const published=Date.parse(video?.snippet?.publishedAt||r.verified_at)
    if(!(published>0&&published<=Date.now()+60000))return
    j.publication='verified_public'
    j.listing={video:r.post_id,published,checked:Date.now()}
}

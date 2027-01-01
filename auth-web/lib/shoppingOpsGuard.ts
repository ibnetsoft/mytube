import {socialKey, type SocialStore} from './socialPublishingStore'
import {current,offer,type Board} from './shoppingOps'
export async function shoppingTransferAllowed(store:SocialStore,owner:string,v:any){
    const row=await store.get(socialKey(owner,'shoppingops'))
    if(!row)return false
    const b:Board=store.unpack(row).board,j=b.jobs.find(x=>x.id===v.opsId)
    if(!(j&&!b.paused&&j.state==='publishing'&&j.post===v.id&&j.approved&&j.sha===v.source.sha256&&
        j.channel.account===v.account.id&&(j.product.source==='feed'||!current(b,j))&&(!v.publishAt||Date.parse(v.publishAt)>Date.now()+1800000)))return false
    if(!b.channels.some(c=>c.id===j.channel.id&&c.active&&c.account===v.account.id))return false
    if(j.product.source==='feed'){
        if(!b.feed||!b.products.some(x=>x.id===j.product.id&&x.source==='feed'&&x.stock==='in_stock'))return false
        const {fetchPublicProduct}=await import('./shoppingProductSource')
        const {raw}=await fetchPublicProduct(b.feed,'json')
        if(raw.length>1000000)return false
        const data=JSON.parse(raw.toString('utf8'))
        if(!Array.isArray(data))return false
        const matches=data.filter(x=>x?.id===j.product.id)
        return matches.length===1&&!current({...b,products:[offer(matches[0],'feed')]},j)
    }
    return true
}

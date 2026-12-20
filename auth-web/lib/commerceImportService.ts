import {randomUUID,createHash} from 'node:crypto'
import sharp from 'sharp'
import {supabaseAdmin} from './supabaseAdmin'
import {commerceConnection,commerceProduct,saveCommerceProduct} from './stdCommerceIntegration'
import {commerceUuid,validatedCommerceProduct,type CommerceProduct} from './commerceCatalog'
import {DomesticMarketService} from './domesticMarketService'
import {domesticMarket,type DomesticMarket} from './domesticMarketCatalog'
import {DomesticRecordStore,domesticPrefix,domesticHash,type DomesticStored} from './domesticMarketStore'
import {parseCommerceWorkbook,type ExcelProductItem} from './commerceExcel'
import {fetchPublicProduct} from './shoppingProductSource'
import {COMMERCE_EXCEL_VERSION} from './commerceExcelFormat'

type Principal={owner:string;external:boolean;connection_id?:string}
const decode=(r:DomesticStored)=>JSON.parse(r.value)
function fail(message:string,status=400):never{throw Object.assign(Error(message),{status})}
function message(e:any){return /^[가-힣]/.test(e?.message||'')?String(e.message).slice(0,500):'해당 상품 자료를 확인하세요. 완료된 다른 상품은 보존됩니다.'}
function selected(value:any,max:number){if(!Array.isArray(value)||!value.length||value.length>100||new Set(value).size!==value.length||value.some(v=>!Number.isSafeInteger(v)||v<0||v>=max))fail('선택 상품 행을 확인하세요.');return value as number[]}
function counts(items:any[]){return{total:items.length,saved:items.filter(i=>i.state==='saved').length,failed:items.filter(i=>i.state==='failed').length,pending:items.filter(i=>i.state==='queued').length,skipped:items.filter(i=>i.state==='skipped').length,market_queued:items.filter(i=>i.market_state==='queued').length,market_failed:items.filter(i=>i.market_state==='failed').length}}
function publicBatch(b:any){const{owner,...rest}=b;return{...rest,counts:counts(b.items)}}
export type ImportCatalogPort={connection:(p:Principal,id:string)=>Promise<any>;find:(p:Principal,c:string,external:string)=>Promise<any>;save:(p:Principal,b:any)=>Promise<any>;get:(p:Principal,id:string)=>Promise<any>}
const catalogPort:ImportCatalogPort={connection:commerceConnection,save:saveCommerceProduct,get:commerceProduct,find:async(p,c,external)=>{const r=await supabaseAdmin.from('std_commerce_products').select('id,revision,external_id').eq('owner_email',p.owner).eq('connection_id',c).eq('external_id',external).abortSignal(AbortSignal.timeout(10000)).maybeSingle();if(r.error)fail('기존 상품 조회 실패',503);return r.data}}
export async function prepareExcelProduct(item:ExcelProductItem){
    const assets:CommerceProduct['assets']=[],deadline=Date.now()+90000
    for(const photo of item.photos){
        if(Date.now()>deadline)fail('원본 사진 확인 시간이 초과됐습니다. 저장된 자료로 다시 시도하세요.')
        const f=await fetchPublicProduct(photo.url,'image'),sha=createHash('sha256').update(f.raw).digest('hex'),meta=await sharp(f.raw,{limitInputPixels:32000000}).metadata()
        if(photo.sha256&&photo.sha256!==sha)fail('엑셀의 사진 해시와 실제 원본이 다릅니다: '+photo.ref)
        if(!meta.width||!meta.height||Math.min(meta.width,meta.height)<256||meta.pages&&meta.pages>1||!['jpeg','png','webp'].includes(meta.format||''))fail('사진은 짧은 변 256px 이상의 단일 JPG·PNG·WebP여야 합니다: '+photo.ref)
        assets.push({id:'xlsx-'+domesticHash([item.external_id,photo.ref,sha]),url:f.source.final_url,sha256:sha,mime_type:meta.format==='jpeg'?'image/jpeg':'image/'+meta.format,variant_ids:photo.variant_ids,role:photo.role})
    }
    return validatedCommerceProduct({...item.product,assets})
}

export class CommerceImportService{
    constructor(private readonly store=new DomesticRecordStore(),private readonly catalog:ImportCatalogPort=catalogPort,private readonly domestic=new DomesticMarketService(),private readonly prepare=prepareExcelProduct){}
    private key(p:Principal,id:string){if(!commerceUuid(id))fail('엑셀 접수 ID를 확인하세요.');return domesticPrefix(p.owner,'imports')+id}
    private async batch(p:Principal,id:string){const row=await this.store.get(this.key(p,id));if(!row)fail('내 엑셀 접수를 찾지 못했습니다.',404);const value=decode(row);await this.catalog.connection(p,value.connection_id);return{row,value}}
    async stage(p:Principal,connectionId:string,buffer:Buffer){
        await this.catalog.connection(p,connectionId);const parsed=await parseCommerceWorkbook(buffer),id=randomUUID(),items:any[]=[],own=await this.domestic.accounts(p)
        for(let index=0;index<parsed.items.length;index++){
            const input=parsed.items[index],existing=input.errors.length?null:await this.catalog.find(p,connectionId,input.external_id),drafts=existing?(await this.domestic.listings(p,existing.id)).items:[]
            for(const m of input.markets)if(m.account_id&&!own.items.some(a=>a.id===m.account_id&&a.market===m.market&&!a.revoked_at))input.errors.push({sheet:'마켓',row:input.source_rows[0].row,field:'판매자계정ID',message:'내 계정 목록의 해당 마켓 연결 ID를 입력하세요.'})
            const source={...input,expected_revision:existing?.revision||0,existing_product_id:existing?.id||null,listing_revisions:Object.fromEntries(drafts.map((d:any)=>[d.market,d.revision]))}
            await this.store.insert(domesticPrefix(p.owner,'importitems')+id+':'+index,source)
            items.push({index,external_id:input.external_id,name:input.product.name,sku_count:input.product.variants.length,photo_count:input.photos.length,classification:input.classification,errors:input.errors,warnings:input.warnings,existing_product_id:source.existing_product_id,expected_revision:source.expected_revision,markets:input.markets.map(m=>m.market),state:'review'})
        }
        const value={id,contract:COMMERCE_EXCEL_VERSION,owner:p.owner,connection_id:connectionId,file_sha256:parsed.file_sha256,state:'review',revision:1,created_at:new Date().toISOString(),global_errors:parsed.global_errors,items,voice_generation:false,video_generation:false}
        if(!await this.store.insert(this.key(p,id),value))fail('엑셀 접수 저장 실패',503);return publicBatch(value)
    }
    async status(p:Principal,id:string){const{value}=await this.batch(p,id),cancel=await this.store.get(domesticPrefix(p.owner,'importcancel')+id);return{...publicBatch(value),cancel_requested:!!cancel}}
    async list(p:Principal,connectionId:string){await this.catalog.connection(p,connectionId);return{items:(await this.store.list(domesticPrefix(p.owner,'imports'),20)).map(decode).filter(b=>b.connection_id===connectionId).map(publicBatch)}}
    async start(p:Principal,id:string,b:any){
        const{row,value}=await this.batch(p,id);if(b.expected_revision!==value.revision)fail('엑셀 접수 버전이 변경됐습니다.',409)
        if(!['review','completed_with_errors'].includes(value.state)||value.global_errors.length)fail('엑셀 전체 오류를 수정하거나 진행 상태를 확인하세요.',409)
        if(b.confirmed!==true)fail('선택한 상품의 등록 내용을 확인하세요.')
        const indices=selected(b.selected,value.items.length),own=await this.domestic.accounts(p),default_accounts:Record<string,string>={}
        if(b.default_accounts!=null&&(typeof b.default_accounts!=='object'||Array.isArray(b.default_accounts)||Object.keys(b.default_accounts).length>4))fail('기본 마켓 계정을 확인하세요.')
        for(const[k,v]of Object.entries(b.default_accounts||{})){const market=domesticMarket(k);if(v&&!own.items.some(a=>a.id===v&&a.market===market&&!a.revoked_at))fail('내 계정의 기본 마켓 연결을 선택하세요.');if(v)default_accounts[market]=v as string}
        const items=value.items.map((i:any)=>{
            if(!indices.includes(i.index))return i.state==='saved'?i:{...i,state:'skipped'}
            if(i.errors.length||i.state==='saved')fail('오류가 없고 아직 저장하지 않은 상품만 선택하세요.')
            if(i.existing_product_id&&b.update_existing!==true)fail('기존 상품 수정 포함을 선택하거나 기존 상품 행을 제외하세요.')
            return{...i,state:'queued',error:null}
        })
        const next={...value,state:'queued',phase:'catalog',revision:value.revision+1,items,default_accounts,auto_classify:b.auto_classify!==false,lease_until:null}
        if(!await this.store.cas(row,next))fail('엑셀 등록이 먼저 시작됐습니다.',409)
        await this.queue(p,id);return publicBatch(next)
    }
    private async queue(p:Principal,id:string){const key='commerce_import_queue_v1:'+domesticHash(p.owner+':'+id),before=await this.store.get(key),value={owner:p.owner,id,token:randomUUID()};if(before)await this.store.cas(before,value);else await this.store.insert(key,value)}
    async cancel(p:Principal,id:string){const{value}=await this.batch(p,id);await this.store.insert(domesticPrefix(p.owner,'importcancel')+id,{requested_at:new Date().toISOString()});return{...publicBatch(value),cancel_requested:true}}
    private async item(p:Principal,id:string,index:number){const row=await this.store.get(domesticPrefix(p.owner,'importitems')+id+':'+index);if(!row)fail('엑셀 상품 원본을 찾지 못했습니다.',503);return decode(row)}
    async marketPreview(p:Principal,id:string,b:any){
        const{row,value}=await this.batch(p,id);if(!['completed','completed_with_errors','market_review','market_queued','market_partial'].includes(value.state)||b.expected_revision!==value.revision)fail('상품원장 저장 완료 후 최신 접수에서 확인하세요.',409)
        const indices=selected(b.selected,value.items.length),markets=(b.markets||[]).map(domesticMarket);if(!markets.length||markets.length>4||new Set(markets).size!==markets.length)fail('등록할 마켓을 선택하세요.')
        const rows=[]
        for(const index of indices){const item=value.items[index];if(item.state!=='saved'||!item.result?.product_id)fail('상품원장에 저장된 행을 선택하세요.');const preview=await this.domestic.preview(p,{product_id:item.result.product_id,markets});rows.push({index,preview})}
        const preview_hash=domesticHash({batch:id,markets,rows}),review={rows,markets,preview_hash,created_at:new Date().toISOString()}
        await this.store.insert(domesticPrefix(p.owner,'importreviews')+id+':'+preview_hash,review)
        const next={...value,revision:value.revision+1,state:'market_review',market_review:{preview_hash,markets,rows:rows.map(({index,preview})=>({index,product_id:preview.product_id,ready:preview.ready,product_revision:preview.product_revision,summary:preview.summary,targets:preview.targets.map(t=>({market:t.market,name:t.name,title:t.title,category_id:t.category_id,issues:t.issues}))}))}}
        if(!await this.store.cas(row,next))fail('검토 중 접수가 변경됐습니다.',409);return publicBatch(next)
    }
    async marketStart(p:Principal,id:string,b:any){
        const{row,value}=await this.batch(p,id);if(value.state!=='market_review'||value.revision!==b.expected_revision||value.market_review?.preview_hash!==b.expected_preview_hash||b.confirmed!==true)fail('최신 마켓 등록 요약을 확인하세요.',409)
        const indices=selected(b.selected,value.items.length),review=await this.store.get(domesticPrefix(p.owner,'importreviews')+id+':'+b.expected_preview_hash);if(!review)fail('마켓 요약을 찾지 못했습니다.',409);const stored=decode(review)
        for(const index of indices){const r=stored.rows.find((r:any)=>r.index===index);if(!r?.preview.ready)fail('마켓 필수 입력 검사를 통과한 상품만 선택하세요.',409);const current=await this.domestic.preview(p,{product_id:r.preview.product_id,markets:stored.markets});if(current.preview_hash!==r.preview.preview_hash)fail('상품·판매글·계정이 변경됐습니다. 마켓 요약을 다시 확인하세요.',409)}
        const next={...value,state:'market_queueing',phase:'market',revision:value.revision+1,market_selection:indices,items:value.items.map((i:any)=>indices.includes(i.index)?{...i,market_state:'pending',market_error:null}:i),lease_until:null}
        if(!await this.store.cas(row,next))fail('마켓 접수가 먼저 변경됐습니다.',409);await this.queue(p,id);return publicBatch(next)
    }
    async process(p:Principal,id:string){
        let{row,value}=await this.batch(p,id)
        if(!['queued','running','market_queueing'].includes(value.state)||value.lease_until&&Date.parse(value.lease_until)>Date.now())return publicBatch(value)
        const cancelled=await this.store.get(domesticPrefix(p.owner,'importcancel')+id)
        if(cancelled){const next={...value,state:'cancelled',lease_until:null,revision:value.revision+1};await this.store.cas(row,next);return publicBatch(next)}
        const marketPhase=value.phase==='market',index=value.items.findIndex((i:any)=>marketPhase?i.market_state==='pending':i.state==='queued')
        if(index<0){const next={...value,state:marketPhase?value.items.some((i:any)=>i.market_state==='failed')?'market_partial':'market_queued':value.items.some((i:any)=>i.state==='failed')?'completed_with_errors':'completed',lease_until:null,revision:value.revision+1};if(!await this.store.cas(row,next))fail('엑셀 처리 상태가 변경됐습니다.',409);return publicBatch(next)}
        const claimed=await this.store.cas(row,{...value,state:marketPhase?'market_queueing':'running',lease_until:new Date(Date.now()+240000).toISOString(),lease_id:randomUUID(),revision:value.revision+1});if(!claimed)return this.status(p,id);row=claimed;value=decode(row)
        const item=value.items[index],receiptKey=domesticPrefix(p.owner,'importresults')+id+':'+index+':'+(marketPhase?value.market_review.preview_hash:'catalog')
        let result:any
        try{
            const prior=await this.store.get(receiptKey)
            if(prior)result=decode(prior)
            else if(marketPhase){
                const review=await this.store.get(domesticPrefix(p.owner,'importreviews')+id+':'+value.market_review.preview_hash);if(!review)fail('마켓 등록 요약이 만료됐습니다.');const source=decode(review),r=source.rows.find((r:any)=>r.index===index)
                const accepted=await this.domestic.publish(p,{product_id:r.preview.product_id,markets:source.markets,confirmed:true,expected_preview_hash:r.preview.preview_hash,retry_failed:false})
                result={market_state:'queued',market_jobs:accepted.items.map(j=>({id:j.id,market:j.market,state:j.state,external_id:j.external_id}))}
            }else{
                const source=await this.item(p,id,index),preparedKey=domesticPrefix(p.owner,'importprepared')+id+':'+index,stored=await this.store.get(preparedKey)
                let product:CommerceProduct=stored?decode(stored).product:await this.prepare(source)
                if(!stored)await this.store.insert(preparedKey,{product,sha256:domesticHash(product)})
                const saved=await this.catalog.save(p,{connection_id:value.connection_id,expected_revision:source.expected_revision,product}),listing_results=[]
                for(const m of source.markets){
                    try{
                        let config={...m.config},recommendation:any=null,account_id=m.account_id||value.default_accounts?.[m.market]||null
                        if(value.auto_classify&&!config.category_id){try{recommendation=await this.domestic.recommendProductCategory(p,product,m.market,account_id||undefined);if(recommendation.selected_id)config.category_id=recommendation.selected_id}catch(e){recommendation={state:'review_required',detail:message(e),selected_id:null}}}
                        let listing:any
                        try{listing=await this.domestic.saveListing(p,{product_id:saved.id,account_id,expected_revision:source.listing_revisions[m.market]||0,expected_product_revision:saved.revision,config})}
                        catch(e){const current=(await this.domestic.listings(p,saved.id)).items.find((l:any)=>l.market===m.market);if(current&&current.product_revision===saved.revision&&current.account_id===account_id&&domesticHash(current.config)===domesticHash(config))listing={listing:current,issues:[]};else throw e}
                        listing_results.push({market:m.market,state:'draft_saved',issues:listing.issues,recommendation:recommendation?{state:recommendation.state,selected_id:recommendation.selected_id,classification:recommendation.classification}:null})
                    }catch(e){listing_results.push({market:m.market,state:'needs_input',error:message(e)})}
                }
                result={state:'saved',result:{product_id:saved.id,revision:saved.revision,unchanged:!!saved.unchanged,photo_count:product.assets.length,listing_results},classification:source.classification}
            }
            await this.store.insert(receiptKey,result)
        }catch(e){result=marketPhase?{market_state:'failed',market_error:message(e)}:{state:'failed',error:message(e)}}
        const items=value.items.map((i:any,n:number)=>n===index?{...i,...result}:i),done=!items.some((i:any)=>marketPhase?i.market_state==='pending':i.state==='queued')
        const next={...value,items,lease_until:null,revision:value.revision+1,state:done?(marketPhase?items.some((i:any)=>i.market_state==='failed')?'market_partial':'market_queued':items.some((i:any)=>i.state==='failed')?'completed_with_errors':'completed'):marketPhase?'market_queueing':'running'}
        if(!await this.store.cas(row,next))return this.status(p,id);return publicBatch(next)
    }
}
export async function processCommerceImports(){
    const r=await supabaseAdmin.from('global_settings').select('key,value').like('key','commerce_import_queue_v1:%').order('updated_at').limit(1).abortSignal(AbortSignal.timeout(10000));if(r.error)fail('엑셀 대기열 조회 실패',503)
    const service=new CommerceImportService(),results=[]
    for(const entry of r.data||[]){try{const p=decode(entry as DomesticStored),result=await service.process({owner:p.owner,external:false},p.id);results.push({id:p.id,state:result.state});if(!['queued','running','market_queueing'].includes(result.state))await supabaseAdmin.from('global_settings').delete().eq('key',entry.key).eq('value',entry.value);else await supabaseAdmin.from('global_settings').update({updated_at:new Date().toISOString()}).eq('key',entry.key).eq('value',entry.value)}catch{results.push({state:'retry_later'});await supabaseAdmin.from('global_settings').update({updated_at:new Date().toISOString()}).eq('key',entry.key).eq('value',entry.value)}}
    return{processed:results}
}

import {DOME,domeCosts,domeValue} from './domemeProduct'
import {supabaseAdmin as db} from './supabaseAdmin'
import {DomesticRecordStore,domesticPrefix,domesticHash} from './domesticMarketStore'
import {commerceConnections,commerceConnection,commerceProduct,commerceProducts,saveCommerceProduct,commerceVideoPreview,requestCommerceVideo,commerceVideoStatus,controlCommerceVideo} from './stdCommerceIntegration'
import {acquireCommerceProduct} from './commerceProductAcquisition'
import {classifyCommerceProduct} from './commerceCategoryClassifier'
import {DomesticMarketService} from './domesticMarketService'
import {SocialPublishingService} from './socialPublishingService'
import {SocialStore,socialKey,socialHash} from './socialPublishingStore'
import {AUTO_MARKETS,adminRegistrationPrices} from './commerceAutopilotPolicy'
import {validatedDomesticListing} from './domesticMarketCatalog'
import {sourceRegistrationCosts,allocate1688Inventory} from './ali1688Pricing'
import {waitUntil} from '@vercel/functions'

const decode=(r:any)=>JSON.parse(r.value)
function fact(product:any,name:string){const values=[...new Set(product.facts.filter((f:any)=>f.field===name).map((f:any)=>f.value))];return values.length===1?String(values[0]):''}
export function importedListing(product:any,template:any){
    const c=structuredClone(template),option=(name:string)=>[...new Set<string>(product.variants.flatMap((v:any)=>v.options.filter((o:any)=>new RegExp(name,'i').test(o.name)).map((o:any)=>o.value)))].join(' / ')
    c.option_names=Object.fromEntries(product.variants[0].options.map((o:any)=>[o.name,template.option_names[o.name]||({color:'색상',size:'사이즈'} as Record<string,string>)[o.name]||o.name]))
    c.title=product.name.slice(0,100);c.manufacturer=fact(product,'manufacturer');c.origin=fact(product,'countryOfOrigin')||fact(product,'origin')
    const values:Record<string,string>={material:fact(product,'material'),color:option('color|색상')||fact(product,'color'),size:option('size|사이즈')||fact(product,'size'),manufacturer:c.manufacturer,packDateText:fact(product,'productionDate'),caution:fact(product,'caution')}
    c.notices=c.notices.map((n:any)=>{const f=Object.hasOwn(values,n.name)?n.name:/소재/.test(n.name)?'material':/^색상$/.test(n.name)?'color':/치수|사이즈/.test(n.name)?'size':/제조자|수입자/.test(n.name)?'manufacturer':/제조국|원산지/.test(n.name)?'origin':/제조연월/.test(n.name)?'packDateText':/세탁|취급/.test(n.name)?'caution':null
        return{...n,value:f?(f==='origin'?c.origin:values[f]):/warrantyPolicy|afterServiceDirector|품질.?보증|A\/?S|에이에스/i.test(n.name)?n.value:/\{\{fact:/.test(n.value)?n.value.replace(/\{\{fact:([\w]+)\}\}/g,(_:string,k:string)=>fact(product,k)):''}
    })
    if(c.coupang){if(product.brand.trim().toLowerCase()!==c.coupang.brand_name.trim().toLowerCase())Object.assign(c.coupang,{brand_mode:'unconfirmed',brand_id:'',brand_name:product.brand,confirmed:false});c.coupang.identifiers=product.variants.map((v:any)=>({variant_id:v.id,gtin:product.variants.length===1?fact(product,'gtin14')||fact(product,'gtin13')||fact(product,'gtin12')||fact(product,'gtin8'):'',mpn:product.variants.length===1?fact(product,'mpn'):''}))}
    return validatedDomesticListing(c)
}
export function autopilotRuntime(store=new DomesticRecordStore()){
    const domestic=new DomesticMarketService(store),social=new SocialPublishingService(),pvt=new SocialStore()
    const row=async(p:any,id:string)=>{const r=await store.get(domesticPrefix(p.owner,'autopilotjobs')+id);if(!r)throw Error('통합 작업을 찾지 못했습니다.');return decode(r)}
    const unchanged=async(p:any,j:any)=>{const v=await row(p,j.id);if(v.cancel_requested)throw Error('통합 작업 취소가 요청되었습니다.');if(v.profile_revision!==j.profile_revision||v.policy_revision!==j.policy_revision)throw Error('통합 작업 설정이 바뀌었습니다.')}
    return{
        async configuration(p:any){const connections=(await commerceConnections(p)).items,accounts=(await domestic.accounts(p)).items,publishing=(await social.state(p)).channels;let products:any[]=[]
            for(const c of connections.filter((c:any)=>!c.revoked_at&&Date.parse(c.expires_at)>Date.now()).slice(0,4))products.push(...(await commerceProducts(p,c.id)).items.map((v:any)=>({...v,connection_id:c.id})))
            return{connections,accounts,products,publishing}
        },
        async validateProfile(p:any,v:any){if(v.connection_id)await commerceConnection(p,v.connection_id);for(const id of [...new Set([v.template_product_id,...v.template_product_ids].filter(Boolean))])await commerceProduct(p,String(id));const accounts=(await domestic.accounts(p)).items;for(const m of AUTO_MARKETS)if(v.accounts[m]&&!accounts.some((a:any)=>a.id===v.accounts[m]&&a.market===m&&!a.revoked_at))throw Error(m+': 내 판매자 연결을 선택하세요.')},
        async import(p:any,j:any){let id=j.profile_snapshot.connection_id
            if(!id){const find=async()=>(await commerceConnections(p)).items.find((c:any)=>c.external_store_id==='air-domestic-catalog'&&!c.revoked_at&&Date.parse(c.expires_at)>Date.now());let c=await find();if(!c){try{c=(await commerceConnections(p,{external_store_id:'air-domestic-catalog',label:'국내 판매 상품원장'})).connection}catch(e){c=await find();if(!c)throw e}}id=c.id}
            await commerceConnection(p,id);const imported=await acquireCommerceProduct({owner:p.owner,url:j.url,connection_id:id,retry:j.source_retry||0},store),r=await db.from('std_commerce_products').select('id').eq('owner_email',p.owner).eq('connection_id',id).eq('external_id',imported.product.external_id).abortSignal(AbortSignal.timeout(10000)).maybeSingle();if(r.error)throw Error('공통 상품원장 조회 실패')
            const saved=r.data?await commerceProduct(p,r.data.id):await saveCommerceProduct(p,{connection_id:id,product:imported.product,expected_revision:0})
            return{connection_id:id,product_id:saved.id,product_revision:saved.revision,title:imported.product.name,classification:imported.classification,source_receipt:imported.source_receipt,source_prices:imported.product.variants.map((v,i)=>({variant_id:v.id,price:v.price||String(domeCosts(imported.product)[i]||''),currency:v.currency||(v.source_inventory?.adapter===DOME?'KRW':null)})),source_issues:imported.issues}
        },
        async prepare(p:any,j:any,profile:any,policy:any){
            await unchanged(p,j);let current=await commerceProduct(p,j.product_id);const issues:string[]=[],costs:any[]=[]
            try{costs.push(...sourceRegistrationCosts(current.product,j.source_prices,profile,policy))}catch(e:any){issues.push(e.message)}
            if(j.source_receipt?.acquisition===DOME){
                issues.push(...(j.source_issues||[]))
                if(domeValue(current.product,'source_dome_modified')!==j.source_receipt.modified||JSON.stringify(current.product.variants.map((v:any)=>[v.id,v.source_inventory?.stock]))!==j.source_receipt.inventory||JSON.stringify(domeCosts(current.product))!==j.source_receipt.costs)issues.push('도매매 원본 변경 · 공급처 재고 동기화 후 다시 확인하세요.')
            }
            if(j.source_receipt?.acquisition==='ali1688_official_api'){issues.push(...(j.source_issues||[]));if(!current.product.facts.some((f:any)=>f.field==='source_snapshot_sha'&&f.value===j.source_receipt.sha256))issues.push('1688 원본 옵션·재고가 저장 상품과 달라졌습니다. 기존 상품을 대조하고 갱신하세요. 중복 등록은 하지 않습니다.')}
            if(j.source_receipt?.acquisition==='ali1688_official_api'){
                try{const allocated=allocate1688Inventory(current.product,profile.allocation_stock);if(domesticHash(allocated)!==domesticHash(current.product)){const saved=await saveCommerceProduct(p,{connection_id:current.connection_id,product:allocated,expected_revision:current.revision});current=await commerceProduct(p,saved.id)}}catch(e:any){issues.push(e.message)}
            }
            if(profile.allocation_stock!==null&&current.product.variants.some((v:any)=>v.stock===null)){const saved=await saveCommerceProduct(p,{connection_id:current.connection_id,product:{...current.product,variants:current.product.variants.map((v:any)=>({...v,stock:v.stock??profile.allocation_stock}))},expected_revision:current.revision});current=await commerceProduct(p,saved.id)}
            if(current.product.variants.some((v:any)=>v.stock===null)||!current.product.variants.some((v:any)=>v.stock>0))issues.push('판매 가능한 실제 재고 또는 명시한 판매 할당 수량이 필요합니다. 품절 옵션은 재고 0으로 유지합니다.')
            const classification=classifyCommerceProduct(current.product),family=classification.family?.id,templates=[]
            for(const id of [...new Set([profile.template_product_id,...profile.template_product_ids].filter(Boolean))]){const t=await commerceProduct(p,String(id)),c=classifyCommerceProduct(t.product);if(family&&c.family?.id===family&&!(classification.gender==='men'&&c.gender==='women'||classification.gender==='women'&&c.gender==='men'))templates.push(t)}
            const template=templates.find(t=>t.id===profile.template_product_id)||(templates.length===1?templates[0]:null)
            if(!template)issues.push('상품 분류에 맞는 기준 상품·배송·고시 템플릿을 선택하거나 현재 상품의 마켓 설정을 직접 보완하세요.')
            const accounts=(await domestic.accounts(p)).items,existing=(await domestic.listings(p,current.id)).items,pricing:any={}
            for(const market of AUTO_MARKETS){
                if(!accounts.some((a:any)=>a.id===profile.accounts[market]&&a.market===market&&a.state==='authenticated'&&!a.revoked_at)){issues.push(market+': 판매자 API 인증 연결 필요');continue}
                let priced;try{priced=adminRegistrationPrices(current.product,market,policy,costs);pricing[market]=priced.quote}catch(e:any){issues.push(e.message);continue}
                const prior=existing.find((l:any)=>l.market===market)
                if(!prior){if(!template)continue;const base=(await domestic.listings(p,template.id)).items.find((l:any)=>l.market===market);if(!base){issues.push(market+': 기준 상품의 판매글 설정이 필요합니다.');continue}if(base.account_id!==profile.accounts[market]){issues.push(market+': 기준 상품의 배송·판매자 연결이 선택한 계정과 다릅니다.');continue}
                    const category=await domestic.recommendProductCategory(p,current.product,market,profile.accounts[market]);if(!category.selected_id){issues.push(market+': 새 상품의 공식 카테고리 후보를 확인하세요.');continue}
                    const config=importedListing(current.product,base.config);config.category_id=category.selected_id
                    await domestic.saveListing(p,{product_id:current.id,account_id:profile.accounts[market],config,expected_revision:0,expected_product_revision:current.revision,use_admin_pricing:true,purchase_costs:costs})
                }else if(prior.account_id!==profile.accounts[market])issues.push(market+': 현재 판매글과 자동 실행 판매자 연결이 다릅니다.')
                else if(!prior.registration_pricing||prior.product_revision!==current.revision||prior.registration_pricing.policy_revision!==policy.revision||domesticHash(prior.registration_pricing.costs)!==domesticHash(costs))await domestic.saveListing(p,{product_id:current.id,account_id:prior.account_id,config:prior.config,expected_revision:prior.revision,expected_product_revision:current.revision,use_admin_pricing:true,purchase_costs:costs})
            }
            const publishing=j.execution_mode==='market_only'?[]:(await social.state(p)).channels,channels=j.execution_mode==='market_only'?[]:profile.channels.map((id:string)=>publishing.find(c=>c.id===id))
            for(const c of channels){if(!c?.settings.enabled)issues.push((c?.name||'플랫폼')+': 채널 사용 설정 필요');if(c?.mode!=='manual'&&!c?.account?.app_current)issues.push(c?.name+': 게시 계정 연결 필요')}
            let marketPreview:any=null,videoPreview:any=null
            if(!issues.length){marketPreview=await domestic.preview(p,{product_id:current.id,markets:[...AUTO_MARKETS]});for(const t of marketPreview.targets)issues.push(...t.issues.map((s:string)=>t.name+': '+s))}
            if(!issues.length&&j.execution_mode!=='market_only')videoPreview=await commerceVideoPreview(p,current.id,{variant_id:current.product.variants[0].id,settings:profile.video})
            return{issues:[...new Set(issues)],pricing,product_revision:current.revision,marketPreview,videoPreview,channels:channels.filter(Boolean).map((c:any)=>({id:c.id,revision:c.revision,mode:c.mode,account:c.account?{id:c.account.id,revision:c.account.revision}:null}))}
        },
        async startMarkets(p:any,j:any){await unchanged(p,j);return(await domestic.publish(p,{product_id:j.product_id,markets:[...AUTO_MARKETS],confirmed:true,expected_preview_hash:j.prepared.marketPreview.preview_hash})).items},
        async startVideo(p:any,j:any){if(j.execution_mode==='market_only')throw Error('상품 등록 전용 작업은 영상·음성을 생성하지 않습니다.');await unchanged(p,j);const v=j.prepared.videoPreview;return requestCommerceVideo(p,{id:j.video_request_id,product_id:j.product_id,variant_id:v.variant_id,expected_revision:v.product_revision,settings:j.profile_snapshot.video,expected_settings_hash:v.settings_hash,confirmed:true},{workflow_id:j.id})},
        async progress(p:any,j:any){
            const markets=[],links:any={},issues:string[]=[]
            for(const m of j.markets){const next=await domestic.processOwned(p,m.id);markets.push(next);if(['failed','needs_reconcile'].includes(next?.state))issues.push(m.market+': '+next.error_code);else if(next?.external_id&&next.verified_at){const receipt=await domestic.publicationReceipt(p,next.id);if(receipt.ready)links[m.market]=receipt}}
            if(j.execution_mode==='market_only')return{markets,market_links:links,state:issues.length?'needs_input':AUTO_MARKETS.every(m=>links[m])?'completed':'running',issues,due_at:Date.now()+30000}
            const video=await commerceVideoStatus(p,j.video_request_id)
            if(['failed','waiting_input','cancelled'].includes(video.state))issues.push(video.detail||'영상 제작 상태 확인 필요')
            if(issues.length)return{markets,video,state:'needs_input',issues}
            if(!video.result||AUTO_MARKETS.some(m=>!links[m]))return{markets,video,market_links:links,state:'running',issues:[],due_at:Date.now()+30000}
            await unchanged(p,j)
            const source=await social.source.resolve(p.owner,video.project_id);if(source.publication_workflow_id!==j.id||source.asset_id!==video.result.asset_id||source.sha256!==video.result.sha256)throw Error('통합 작업의 최종 영상·상품 연결이 다릅니다.')
            const body=[source.title,'구매 링크',...AUTO_MARKETS.map(m=>`${m==='naver'?'스마트스토어':'쿠팡'}: ${links[m].url}`),'AI를 활용한 상품 홍보 영상입니다.'].join('\n')
            const release={project_id:source.project_id,asset_id:source.asset_id,sha256:source.sha256,channels:Object.fromEntries(j.prepared.channels.map((c:any)=>[c.id,c.revision])),market_links:Object.fromEntries(AUTO_MARKETS.map(m=>[m,{url:links[m].url,external_id:links[m].external_id}])),edit:{title:source.title,body}},k=socialKey(p.owner,'commercereleases',j.id),old=await pvt.get(k)
            if(old&&socialHash(pvt.unpack(old))!==socialHash(release))throw Error('통합 발행 승인 자료가 변경됐습니다. 새로 확인하세요.')
            if(!old)await pvt.insert(k,release)
            const posts:any[]=[]
            for(const c of j.prepared.channels){await unchanged(p,j);const prior=j.posts.find((r:any)=>r.channel===c.id);let r=prior?(await social.status(p,prior.id)).job:null
                if(!r){const out=await social.prepareSaved(p,{channel:c.id,project_id:source.project_id,expected_revision:c.revision,account_id:c.account?.id,account_revision:c.account?.revision,edit:{title:source.title,body}});r=out.job}
                if(['queued','uploading','processing','publishing','needs_reconcile'].includes(r.state))waitUntil(social.drain(p,r.id).catch(()=>{}));posts.push(r)
            }
            const action=posts.some(r=>['manual_ready','awaiting_confirmation'].includes(r.state)),failed=posts.some(r=>r.state==='failed'),done=posts.length===j.prepared.channels.length&&posts.every(r=>r.state==='completed')
            return{markets,market_links:links,video,posts,state:done?'completed':failed?'needs_input':action?'action_required':'publishing',issues:failed?['플랫폼 발행 결과를 확인하세요. 새 게시를 만들지 않고 기존 작업부터 조회합니다.']:action?['틱톡은 영상별 확인, 블로그는 준비된 게시 자료로 등록을 마쳐야 합니다.']:[],due_at:Date.now()+30000}
        },
        async cancel(p:any,j:any){let pending=false;const issues=[]
            const rk=socialKey(p.owner,'commercereleases',j.id),release=await pvt.get(rk);if(release)await pvt.cas(release,{...pvt.unpack(release),revoked:true});else await pvt.insert(rk,{revoked:true})
            const markets=j.markets.length?j.markets:(await domestic.jobs(p)).items.filter((m:any)=>m.product_id===j.product_id&&m.account_id===j.profile_snapshot.accounts[m.market])
            for(const m of markets){const r=await domestic.cancelPending(p,m.id);if(r.pending){pending=true;issues.push(m.market+': 기존 접수 여부 확인 필요')}if(r.accepted)issues.push(m.market+': 이미 등록된 상품은 보존했습니다. 판매자센터에서 관리하세요.')}
            if(j.execution_mode!=='market_only')try{const v=await commerceVideoStatus(p,j.video_request_id);if(!['completed','cancelled'].includes(v.state)){await controlCommerceVideo(p,j.video_request_id,{action:'cancel',expected_revision:v.revision,expected_run_revision:v.run_revision});pending=true}}catch(e:any){if(e.status!==404)throw e}
            for(const post of j.posts||[]){const s=await social.status(p,post.id);if(!['completed','cancelled','failed'].includes(s.job.state)){try{await social.cancel(p,{id:post.id,expected_revision:s.job.revision})}catch{issues.push('이미 플랫폼에 접수한 게시물은 플랫폼에서 관리하세요.')}}}
            return{pending,issues}
        },
        async notify(j:any){const id=socialHash(['commerce-autopilot',j.id,j.state,j.issues||[]]);await pvt.insert(socialKey(j.owner,'notices',id),{id,channel:'commerce',job_id:j.id,project_id:j.video?.project_id||null,title:j.title,state:j.state,detail:j.state==='completed'?(j.execution_mode==='market_only'?'쿠팡·스마트스토어 상품 등록 결과·판매 상태·구매 링크를 확인했습니다.':'쿠팡·스마트스토어 판매 가격·판매 상태·구매 링크와 플랫폼 발행 결과를 확인했습니다.'):(j.issues||[]).join(' · '),permalink:'/std?tab=topic_submissions&autopilot_job='+j.id,created_at:new Date().toISOString(),read_at:null})}
    }
}

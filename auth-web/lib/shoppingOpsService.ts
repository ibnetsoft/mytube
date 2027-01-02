import {randomUUID} from 'node:crypto'
import {supabaseAdmin as db} from './supabaseAdmin'
import {SocialStore,socialHash,socialKey} from './socialPublishingStore'
import {SocialPublishingService} from './socialPublishingService'
import {startShoppingProduction,controlShoppingProduction} from './stdShoppingProduction'
import {fetchPublicProduct,publicProductUrl} from './shoppingProductSource'
import {scheduled,runCoupang,autoCoupang,preserveCoupang} from './shoppingCoupang'
import {blank,OpsError,ensure,amount,channels,str,offer,merge,day,reserve,production,current,noticeFor,https,type Board,type Job,type Offer} from './shoppingOps'
import {authorizePlan,queueTomorrow,strategyFor,validatePlan} from './shoppingPlanner'
import {trackProfiles,refreshProfiles,bindHistory} from './shoppingHistory'
import {prepareProfiles,recordPublic,changeVisibility} from './shoppingProfiles'
const store=new SocialStore()
const key=(owner:string)=>socialKey(owner,'shoppingops')
const pointer=(owner:string)=>'air_shopping_ops_v1:'+socialHash(owner)
const social=new SocialPublishingService()
function youtubeAccess(owner:string){
    return async(id:string)=>{
        const primary=await store.get(socialKey(owner,'accounts','youtube'))
        const slot=primary&&store.unpack(primary).id===id?'':id
        const a=await social.oauth.access(owner,'youtube',undefined,slot)
        ensure(a.id===id&&a.provider==='youtube'&&a.access_token,'연결된 YouTube 계정을 확인하세요.')
        return a.access_token
    }
}
async function access(owner:string){
    const row=await store.get(socialKey(owner,'shoppingnaver'))
    if(row)return store.unpack(row) as {appId:string;secret:string}
    return {appId:process.env.NAVER_SHOPPING_CLIENT_ID,secret:process.env.NAVER_SHOPPING_CLIENT_SECRET}
}
const log=(b:Board,msg:string)=>{b.log=[new Date().toISOString()+' '+msg,...b.log].slice(0,60)}
const safe=(e:any)=>e instanceof OpsError||['SocialError','ProductReadError','ProductionPlanError','SocialRemoteError'].includes(e?.name)?e.message:'연결 실패. 상태를 새로고침한 뒤 다시 시도하세요.'
async function targets(owner:string){
    const s=await social.state({owner})
    return [...s.channels,...s.additional].filter((x:any)=>x.id==='youtube'&&x.account).map((x:any)=>({id:x.account.id,name:x.account.name,enabled:!!x.settings.enabled}))
}
export async function readOps(owner:string){
    const k=key(owner)
    let row=await store.get(k)
    if(!row)row=await store.insert(k,{board:blank(),version:0,lease:0})||await store.get(k)
    ensure(row,'운영 정보를 새로고침하세요.',409)
    let data=store.unpack(row)
    if(!data.board.directory&&!(data.lease>Date.now())){
        await prepareProfiles(store,k,data.board)
        if(!await store.cas(row,data)){
            const latest=await store.get(k)
            ensure(latest,'운영 정보를 새로고침하세요.',409)
            data=store.unpack(latest)
        }
    }
    const board:Board=data.board,{appId,secret}=await access(owner)
    // Restore scheduling for existing boards whose upload queue has already drained.
    if(trackProfiles(board)&&!await store.get(pointer(owner)))await store.insert(pointer(owner),{owner})
    return {board,version:data.version,accounts:await targets(owner).catch(()=>null),naver:!!(appId&&secret)}
}
async function discover(b:Board,owner:string){
    const {appId,secret}=await access(owner)
    const problems:string[]=[];let total=0
    if(b.feed)try{
        const {raw}=await fetchPublicProduct(b.feed,'json')
        ensure(raw.length<=1000000,'피드는 1MB 이하로 연결하세요.')
        const data=JSON.parse(raw.toString('utf8'))
        ensure(Array.isArray(data)&&data.length<=300,'피드는 최대 300개 상품 배열이어야 합니다.')
        const offers:Offer[]=data.map(v=>offer(v,'feed'))
        ensure(offers.every(v=>!b.products.some(old=>old.id===v.id&&old.source!=='feed')),'직접 등록한 상품과 피드의 코드가 겹칩니다.')
        for(const x of b.products)if(x.source==='feed')x.stock='unknown'
        merge(b,offers);total+=offers.length
    }catch(e){for(const x of b.products)if(x.source==='feed')x.stock='unknown';problems.push('판매자 피드 확인 필요 · '+safe(e))}
    if(appId&&secret){
        const active=b.channels.filter(c=>c.active)
        for(const c of active){
            const terms=c.keywords.split(',').filter(k=>k.trim()),term=terms[Math.floor((Date.now()+32400000)/86400000)%terms.length]
            try{
                const r=await fetch('https://openapi.naver.com/v1/search/shop.json?display=10&query='+encodeURIComponent(term.trim()),{headers:{'X-Naver-Client-Id':appId,'X-Naver-Client-Secret':secret},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(4000)})
                ensure(r.ok,'네이버 쇼핑 검색 연결을 확인하세요.')
                const rows=await r.json()
                for(const v of rows.items||[]){
                    const id='N'+v.productId
                    if(b.products.some(x=>x.id===id)||!v.link?.startsWith('https://'))continue
                    const name=String(v.title).replace(/<[^>]*>/g,'').slice(0,100)
                    merge(b,[offer({id,name,url:v.link,category:c.category,stock:'unknown'},'naver')]);total++
                }
            }catch(e){problems.push(c.name+' · '+safe(e));if(problems.length>=3)break}
        }
    }
    ensure(b.feed||appId&&secret,'판매자 피드를 등록하거나 네이버 쇼핑 검색 키를 연결하세요.')
    b.lastScan=Date.now()
    b.notice='발굴·갱신 '+total+'건 '+problems.join(' / ')
    log(b,b.notice)
}
function pending(j:Job){
    return ['queued','running','publishing'].includes(j.state)||(j.state==='sent'&&j.preview?.privacy==='schedule'&&!j.listing&&j.publication!=='verified_public'&&Date.now()<Date.parse(j.at)+86400000)
}
async function verifyScheduled(b:Board,owner:string){
    const waiting=b.jobs.filter(j=>pending(j)&&j.state==='sent'&&Date.now()>=Date.parse(j.at)&&Date.now()-(j.lastCheck||0)>=300000)
        .sort((a,b)=>(a.lastCheck||0)-(b.lastCheck||0)).slice(0,5)
    for(const j of waiting){
        j.lastCheck=Date.now()
        try{
            const account=await social.oauth.access(owner,'youtube',undefined,j.preview.slot)
            ensure(account.id===j.channel.account,'채널 변경')
            const row=await store.get(socialKey(owner,'jobs',j.post!))
            const post=row&&store.unpack(row),id=post?.remote?.post_id
            ensure(id,'영상 번호 없음')
            const r=await fetch('https://www.googleapis.com/youtube/v3/videos?part=snippet,status&id='+encodeURIComponent(id),{
                headers:{Authorization:'Bearer '+account.access_token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)})
            const video=(await r.json())?.items?.[0]
            ensure(r.ok&&video?.id===id&&video.snippet?.channelId===account.id,'영상 확인 불가')
            const live=video.status.privacyStatus==='public'&&video.status.uploadStatus==='processed'
            j.publication=live?'verified_public':'waiting_public'
            if(live)recordPublic(j,post,video)
            j.detail=live?'예약 시각 이후 공개 상태를 확인했습니다.':'예약 이후에도 공개되지 않았습니다. YouTube Studio를 확인하세요.'
        }catch{j.detail='예약 이후 공개 여부 조회 실패 · YouTube Studio에서 확인하세요.'}
    }
}
async function sync(b:Board,owner:string){
    await verifyScheduled(b,owner)
    const running=b.jobs.filter(x=>x.run&&['running','failed','waiting_input'].includes(x.state)).slice(-40)
    if(running.length){
        const r=await db.from('std_ai_chat_production_runs').select('id,plan_id,state,stage,revision,project_id,detail,final_asset_id,final_sha256').eq('owner_email',owner).in('id',running.map(j=>j.run!))
        ensure(!r.error,'제작 현황 조회 실패',503)
        for(const j of running){
            const v=r.data?.find(x=>x.id===j.run&&x.plan_id===j.id)
            if(!v)continue
            j.project=v.project_id;j.revision=v.revision;j.detail=[v.stage,v.detail].filter(Boolean).join(' · ').slice(0,500)
            if(v.state==='completed'&&v.final_asset_id&&v.final_sha256){
                const a=await db.from('std_project_assets').select('id,notes:metadata->review->quality_notes').eq('id',v.final_asset_id).eq('project_id',v.project_id).maybeSingle()
                if(!a.data)continue
                j.asset=v.final_asset_id;j.sha=v.final_sha256;j.state='review'
                j.notes=Array.isArray(a.data.notes)?a.data.notes.map(String).slice(0,20):[]
                log(b,j.product.id+' 검수 대기')
            }else j.state=['cancelled','failed','waiting_input'].includes(v.state)?v.state:'running'
        }
    }
    const posting=b.jobs.filter(j=>j.state==='publishing'&&j.post).slice(0,30)
    if(posting.length){
        const rows=await store.jobsById(owner,posting.map(j=>j.post!))
        for(const j of posting){
            const row=rows.find(x=>x.key===socialKey(owner,'jobs',j.post!))
            if(!row)continue
            const post=store.unpack(row),v=social.publicJob(post)
            j.publication=v.state;j.detail=v.detail;j.revision=v.revision;j.remote=v.remote.permalink
            if(v.state==='completed'){j.state='sent';recordPublic(j,post)}
            if(['cancelled','failed'].includes(v.state))j.state='publish_'+v.state
        }
    }
}
async function advance(b:Board,owner:string,persist?:()=>Promise<void>){
    if(b.paused)return
    await autoCoupang(b,store,owner)
    if(b.daily&&day(b.lastScan)!==day()&&new Date(Date.now()+32400000).getUTCHours()>=6)await discover(b,owner)
    if(persist&&queueTomorrow(b,randomUUID))await persist()
    if(b.jobs.some(j=>j.state==='running'))return
    const j=b.jobs.find(x=>x.state==='queued')
    if(!j)return
    if(j.automatic&&(!b.channels.some(c=>c.id===j.channel.id&&c.active&&c.account===j.channel.account)||
        b.profiles?.some(p=>p.id===j.channel.id&&(p.disabled||p.hidden.includes(j.product.id)))||Date.parse(j.at)<=Date.now()+1800000)){
        j.state='hold';j.detail='자동 제작의 채널, 상품 노출 또는 남은 예약 시간을 확인하세요.';return
    }
    const issue=current(b,j)
    if(issue){j.state='hold';j.detail=issue;return}
    try{
        publicProductUrl(j.product.url)
        if(j.automatic)await youtubeAccess(owner)(j.channel.account)
        const result=await startShoppingProduction(owner,production(j,j.id))
        j.run=result.id;j.state='running';j.detail='제작 워커에 전달했습니다.'
        log(b,j.product.id+' 제작 접수')
    }catch(e:any){
        j.detail=String(e.message||'제작 요청 실패').slice(0,300)
        if(e.status!==409||!j.detail.includes('진행 중'))j.state='hold'
    }
}
async function review(b:Board,owner:string,j:Job,input:any){
    ensure(j.state==='review'&&j.asset&&j.project&&j.sha,'완성된 영상을 확인하세요.')
    const c=b.channels.find(x=>x.id===j.channel.id)
    ensure(c?.account&&c.active,'활성 채널에 YouTube 계정을 연결하세요.')
    const privacy=input.privacy
    ensure(['private','unlisted','public','schedule'].includes(privacy),'공개 범위를 확인하세요.')
    const at=privacy==='schedule'?new Date(str(input.at,16,true)+':00+09:00').getTime():Date.now()
    ensure(privacy!=='schedule'||(at>Date.now()+1800000&&at<Date.now()+7*86400000),'30분 이후 7일 이내의 예약 시각을 선택하세요.')
    ensure(!b.jobs.some(x=>x!==j&&x.channel.id===c.id&&x.at===new Date(at).toISOString()&&x.state!=='cancelled'),'이미 사용 중인 예약 시간입니다.')
    j.at=new Date(at).toISOString()
    ensure(!current(b,j),current(b,j))
    const title=str(input.title,100,true),body=str(input.body,5000,true)
    ensure(body.includes(noticeFor(j.product))&&body.includes(j.product.id),'제휴 고지와 상품번호를 본문에 남겨 주세요.')
    const v=await social.shoppingPreview({owner},j.project,j.asset,j.sha,c.account,{title,body})
    j.channel.account=c.account
    j.preview={slot:v.slot,preview_id:v.preview_id,batch:v.batch,source:v.source,account:v.account,content:v.content,expires_at:v.expires_at,settings:v.settings,privacy}
}
async function publish(b:Board,owner:string,j:Job,preview:string){
    const v=j.preview
    ensure(j.state==='review'&&v&&v.preview_id===preview&&v.expires_at>Date.now(),'미리보기가 변경되었거나 만료됐습니다.')
    ensure(!current(b,j)&&b.channels.some(c=>c.active&&c.id===j.channel.id&&c.account===j.channel.account),'상품과 채널 상태를 다시 확인하세요.')
    const result=await social.shoppingStart({owner},v,j.id,v.privacy==='schedule'?j.at:undefined)
    j.post=result.id;j.revision=result.revision;j.state='publishing';j.approved=Date.now();j.detail='게시 승인 · 전송 대기'
    log(b,j.product.id+' 게시 승인 · '+v.account.name+' · '+v.privacy+' · '+j.at)
}

export async function writeOps(owner:string,input:any,cron=false){
    const k=key(owner),init={board:blank(),version:0,lease:0}
    let row=await store.get(k)||await store.insert(k,init)
    ensure(row,'새로고침 후 다시 시도하세요.',409)
    const data=store.unpack(row),b:Board=data.board
    ensure(data.lease<Date.now(),'다른 처리가 진행 중입니다. 잠시 후 새로고침하세요.',409)
    ensure(cron||input.version===data.version,'변경된 내역이 있습니다. 새로고침 후 다시 시도하세요.',409)
    const before=socialHash(b)
    const lock=await store.cas(row,{...data,lease:Date.now()+310000})
    ensure(lock,'동시 변경이 발생했습니다. 새로고침하세요.',409)
    row=lock
    async function commit(lease=0){
        const saved=await store.cas(row!,{board:b,lease,version:data.version+(before!==socialHash(b)?1:0)})
        ensure(saved,'저장 상태를 새로 확인하세요.',409)
        row=saved
    }
    const action=cron?'tick':input.action
    try{
        const selected=(id:string)=>{const j=b.jobs.find(x=>x.id===id);ensure(j,'내 작업을 확인하세요.');return j}
        if(action==='performancePlan'){
            authorizePlan(b,input)
            if(b.recurring?.enabled){
                const accounts=await targets(owner)
                ensure(b.recurring.channels.every(c=>accounts.some(a=>a.id===c.account&&a.enabled)),'채널 관리에서 해당 YouTube 계정의 사용 설정을 확인하세요.')
            }
            log(b,b.recurring?.enabled?'성과 기반 반복 제작 승인 · 하루 최대 '+b.recurring.limit+'편':'성과 기반 반복 제작 중지')
        }else if(action==='profileScan'){
            await refreshProfiles(b,youtubeAccess(owner),str(input.channel,32,true))
        }else if(action==='profileBind'){
            await bindHistory(b,youtubeAccess(owner),input)
        }else if(action==='profileVisibility'){
            changeVisibility(b,input.channel,input.product,input.hidden)
            log(b,input.channel+' '+(input.product||'페이지')+(input.hidden?' 숨김':' 표시'))
        }else if(typeof action==='string'&&action.startsWith('cp')){
            await runCoupang(b,store,owner,input)
            log(b,action==='cpRemove'?'쿠팡 파트너스 연결 해제':b.cp?.message||'쿠팡 파트너스 처리')
        }else if(action==='naver'){
            const name=socialKey(owner,'shoppingnaver'),old=await store.get(name)
            if(input.remove===true){
                if(old)await store.remove(old)
                if(!b.feed)b.daily=false
            }else{
                const appId=str(input.appId,150,true),secret=str(input.secret,200,true)
                ensure(/^[a-zA-Z0-9_-]+$/.test(appId+secret),'검색 키 형식을 확인하세요.')
                const r=await fetch('https://openapi.naver.com/v1/search/shop.json?query=desk&display=1',{headers:{'X-Naver-Client-Id':appId,'X-Naver-Client-Secret':secret},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(6000)})
                ensure(r.ok,'네이버 쇼핑 검색 권한과 키를 확인하세요.')
                ensure(await (old?store.cas(old,{appId,secret}):store.insert(name,{appId,secret})),'키 저장을 다시 시도하세요.')
            }
            log(b,'개인 쇼핑 검색 연결 변경')
        }else if(action==='config'){
            const next=channels(input.channels)
            ensure(b.jobs.every(j=>['cancelled','sent','publish_cancelled','publish_failed'].includes(j.state)||next.some(c=>c.id===j.channel.id)),'진행 중인 채널을 삭제할 수 없습니다.')
            const feed=input.feed?https(input.feed):''
            if(feed)publicProductUrl(feed)
            if(b.feed!==feed){for(const x of b.products)if(x.source==='feed')x.stock='unknown';b.lastScan=0}
            b.channels=next;b.feed=feed;b.daily=input.daily===true
            const {appId,secret}=await access(owner)
            ensure(!b.daily||feed||appId&&secret,'자동 발굴용 피드나 검색 계정을 연결하세요.')
            b.unit=amount(input.unit,1000000);b.budget=amount(input.budget,100000000)
            log(b,'운영 설정 저장 · '+next.length+'개 채널')
        }else if(action==='products'){
            ensure(Array.isArray(input.items)&&input.items.length>0&&input.items.length<=300,'상품은 한 번에 1~300개를 등록하세요.')
            const rows=input.items.map((x:any)=>offer(x,'manual'))
            for(const v of rows){publicProductUrl(v.url);if(v.link)publicProductUrl(v.link)}
            preserveCoupang(b,rows)
            merge(b,rows);log(b,'상품 '+rows.length+'건 저장')
        }else if(action==='remove'){
            ensure(!b.jobs.some(j=>j.product.id===input.id&&!['cancelled','sent','publish_cancelled','publish_failed'].includes(j.state)),'진행 중인 상품입니다.')
            b.products=b.products.filter(p=>p.id!==input.id)
        }else if(action==='discover'){
            ensure(!b.paused&&Date.now()-b.lastScan>60000,'운영 재개 후 1분 간격으로 발굴할 수 있습니다.')
            await discover(b,owner)
        }else if(action==='reserve'){
            ensure(input.confirmed===true&&!b.paused&&Array.isArray(input.ids),'제작 설정 확인이 필요합니다.')
            const now=Date.now()
            reserve(b,input.date,input.ids,randomUUID,now,strategyFor(b,now))
            log(b,'제작 시작 승인 · '+input.ids.length+'편')
        }else if(action==='pause'){
            b.paused=input.paused===true;log(b,b.paused?'신규 처리 중지':'운영 재개')
        }else if(action==='control'){
            const j=selected(input.id)
            ensure(['retry','cancel'].includes(input.cmd),'처리 작업을 선택하세요.')
            if(j.state==='publishing'&&j.post&&input.cmd==='cancel'){
                await social.cancel({owner},{id:j.post,expected_revision:j.revision});j.state='publish_cancelled'
            }else if(j.run&&['running','waiting_input','failed'].includes(j.state)){
                await controlShoppingProduction(owner,{id:j.run,expected_revision:j.revision,action:input.cmd})
                j.state=input.cmd==='retry'?'running':'cancelled'
            }else if(input.cmd==='cancel'&&['queued','hold','review'].includes(j.state)){j.state='cancelled';delete j.preview}
            else if(input.cmd==='retry'&&j.state==='hold'&&!current(b,j)){j.state='queued'}
            else if(input.cmd==='retry'&&['publish_cancelled','publish_failed'].includes(j.state)){
                j.state='review';delete j.preview;delete j.post;delete j.approved
            }else throw new OpsError('상품·진행 상태를 새로 확인하세요.')
            j.detail=input.cmd==='retry'?'재시도 대기':'취소 요청 처리'
            log(b,j.product.id+' '+j.detail)
        }else if(action==='preview'){
            await review(b,owner,selected(input.id),input)
        }else if(action==='publish'){
            ensure(!b.paused&&input.confirmed===true&&Array.isArray(input.items)&&input.items.length&&input.items.length<=12,'최종 게시 조건을 확인하세요.')
            for(const item of input.items){
                const j=selected(item.id)
                try{await publish(b,owner,j,item.preview)}
                catch(e){j.detail=safe(e);log(b,j.product.id+' '+j.detail)}
                await commit(Date.now()+310000)
            }
        }else if(action==='receipts'){
            ensure(Array.isArray(input.items)&&input.items.length<=1000,'정산 자료를 확인하세요.')
            const map=new Map(b.receipts.map(v=>[v.ref,v]))
            for(const v of input.items){
                const ref=str(v.ref,100,true),job=selected(str(v.job,50,true)).id
                ensure(!map.has(ref)||map.get(ref)?.job===job,'이미 다른 영상에 귀속된 정산 번호입니다.')
                map.set(ref,{job,ref,amount:amount(v.amount,100000000,-100000000)})
            }
            ensure(map.size<=5000,'정산 내역을 정리하세요.')
            b.receipts=[...map.values()];log(b,'정산 '+input.items.length+'건 반영')
        }else if(action!=='tick')throw new OpsError('작업을 확인하세요.')
        if(action==='config'||!b.directory)await prepareProfiles(store,k,b)
        validatePlan(b)
        const needs=scheduled(b)||b.daily||b.jobs.some(pending)||trackProfiles(b)
        const ptr=pointer(owner)
        if(needs&&!cron){const existing=await store.get(ptr);if(existing)await store.cas(existing,{owner});else await store.insert(ptr,{owner})}
        if(action==='reserve')await commit(Date.now()+310000)
        if(action==='tick'||action==='reserve'){
            if(action==='tick'&&trackProfiles(b)){
                await refreshProfiles(b,youtubeAccess(owner))
                if(before!==socialHash(b))await commit(Date.now()+310000)
            }
            await sync(b,owner)
            await advance(b,owner,action==='tick'?()=>commit(Date.now()+310000):undefined)
        }
        await commit()
        return {board:b,...(action==='naver'?{naver:!!(await access(owner)).appId}:{}),version:data.version+(before!==socialHash(b)?1:0)}
    }catch(e){
        if(e instanceof OpsError&&e.status===429&&b.cp&&String(action).startsWith('cp')){
            b.cp.cooldown=Date.now()+86400000
            b.cp.message='쿠팡 한도 응답으로 24시간 호출 중지'
            await commit()
            throw e
        }
        const fresh=store.unpack(row!)
        await store.cas(row!,{...fresh,lease:0})
        throw e
    }
}
export function errorResult(e:any){
    return Response.json({error:safe(e)},{status:e.status>=400&&e.status<=599?e.status:400,headers:{'Cache-Control':'no-store'}})
}
export async function runOps(){
    const rows=await db.from('global_settings').select('key,value,updated_at').like('key','air_shopping_ops_v1:%').order('updated_at').limit(3)
    ensure(!rows.error,'작업 목록 연결 실패',503)
    let processed=0,failed=0
    for(const row of rows.data||[]){
        try{
            const {owner}=store.unpack(row)
            ensure(row.key===pointer(owner),'계정 확인 실패')
            const next=await writeOps(owner,{},true)
            if(!scheduled(next.board)&&!next.board.daily&&!next.board.jobs.some(pending)&&!trackProfiles(next.board))await store.remove(row)
            else await store.cas(row,{owner})
            processed++
        }catch{failed++}
    }
    return {processed,failed}
}

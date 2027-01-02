
export type Job=Pick & {listing?:{video:string;published:number;checked?:number};lastCheck?:number;id:string;state:string;cost:number;created:number;detail:string;run?:string;revision?:number;project?:string;asset?:string;sha?:string;notes?:string[];preview?:any;post?:string;remote?:string;publication?:string;approved?:number}
export type Receipt={ref:string;job:string;amount:number}
export type CoupangRow={date:string;trackingCode:string;subId:string;click:number;order:number;cancel:number;gmv:number;commission:number}
export type CoupangProduct={productId:string;channel:string;connection:string;subId:string;price?:number;rank?:number;rocket?:boolean;vendorName?:string}
export type VideoTag={published?:number;channel:string;page:string;subId:string;video?:string;product?:string;link?:string;since?:number}
export type PerformanceReport={start:string;end:string;updated:number;rows:CoupangRow[]}
export type CoupangState={manualAttempt?:number;planning?:PerformanceReport;videoTags?:VideoTag[];priorIds?:{channel:string;page:string;subId:string}[];tagError?:string;connection:string;autoSearch:boolean;autoReport:boolean;bindings:{channel:string;subId:string}[];report?:PerformanceReport;reportError?:string;attempt?:number;lastSearch?:number;lastLink?:number;message?:string;cooldown?:number;searches?:number[]}
export function rememberBindings(b:Board){
    const c=b.cp
    if(!c)return
    const prior=c.priorIds??=[]
    for(const binding of c.bindings){
        const page=b.profiles?.find(p=>p.id===binding.channel)
        if(page&&binding.subId&&!prior.some(x=>x.subId===binding.subId))prior.push({...binding,page:page.token})
    }
}
export type ShopVideo={video:string;published:number;checked:number;state:string;title?:string;product?:string;identity?:string;method:string}
export type ShopHistory={videos:ShopVideo[];cursor?:string;playlist?:string;scanned:number;finished?:number;attempt?:number;error?:string;lastCheck?:number;limited?:boolean}
export type ShopProfile={history?:ShopHistory;id:string;token:string;account:string;disabled?:boolean;hidden:string[]}
export type RecurringPlan={enabled:boolean;approved:number;channels:Channel[];connection:string;limit:number;unit:number;budget:number;last?:string;message?:string}
export type Board={recurring?:RecurringPlan;directory?:string;profiles?:ShopProfile[];cp?:CoupangState;channels:Channel[];feed:string;daily:boolean;unit:number;budget:number;paused:boolean;products:Offer[];jobs:Job[];receipts:Receipt[];lastScan:number;notice:string;log:string[]}
export function blank():Board{return {channels:defaults(),feed:'',daily:false,unit:1500,budget:15000,paused:false,products:[],jobs:[],receipts:[],lastScan:0,notice:'',log:[]}}
export function validSource(b:Board,p:Offer){
    if(!p.cp)return true
    const meta=p.cp
    return meta.connection===b.cp?.connection&&(b.cp.bindings.find(x=>x.channel===meta.channel)?.subId||'')===meta.subId
}
export function current(b:Board,j:Job){
    const p=b.products.find(x=>x.id===j.product.id)
    if(!p||['name','model','url','link','facts','rights','expires'].some(k=>p[k as keyof Offer]!==j.product[k as keyof Offer]))return '상품 또는 증빙 변경'
    if(j.product.cp&&(!p.cp||!validSource(b,p)||p.cp.channel!==j.channel.id||p.cp.subId!==j.product.cp.subId||p.cp.connection!==j.product.cp.connection))return '쿠팡 계정 또는 채널 연결 변경'
    return blocked(p,Date.parse(j.at))
}
export function reserve(b:Board,date:string,ids:string[],uuid:()=>string,now=Date.now(),strategy?:PlanStrategy){
    ensure(/^\d{4}-\d\d-\d\d$/.test(date)&&date>=day(now)&&date<=day(now+7*86400000),'오늘부터 7일 이내의 편성일을 선택하세요.')
    const choices=plan(b.channels,b.products.filter(p=>validSource(b,p)),b.jobs,date,now,strategy).filter(x=>ids.includes(x.channel.id+'|'+x.product.id+'|'+x.at))
    ensure(choices.length&&choices.length===ids.length,'편성이 변경되었습니다. 새로고침 후 다시 선택하세요.',409)
    const spent=b.jobs.filter(j=>day(j.created)===day(now)&&j.state!=='cancelled').reduce((a,j)=>a+j.cost,0)
    ensure(spent+choices.length*b.unit<=b.budget,'오늘의 예상 제작비 한도를 초과합니다.')
    ensure(b.jobs.length+choices.length<=500,'최근 작업 한도입니다. 이전 기록을 정리하세요.')
    choices.sort((a,b)=>Number(!!b.performance?.winner)-Number(!!a.performance?.winner)||a.at.localeCompare(b.at))
    b.jobs.push(...choices.map(x=>({...x,plannedAt:x.at,id:uuid(),state:'queued',created:now,cost:b.unit,detail:'제작 시작 승인됨'})))
}
export function merge(b:Board,rows:Offer[]){
    ensure(new Set(rows.map(x=>x.id)).size===rows.length,'상품 코드 중복을 확인하세요.')
    const map=new Map(b.products.map(x=>[x.id,x]))
    for(const p of rows){
        const old=map.get(p.id)
        if(old?.model&&p.model&&norm(old.model)!==norm(p.model)&&b.jobs.some(j=>j.product.id===p.id))throw new OpsError('사용한 상품번호는 다른 모델에 재사용할 수 없습니다.')
        map.set(p.id,p)
    }
    ensure(map.size<=500,'후보가 500개를 초과합니다. 미사용 후보를 먼저 정리하세요.')
    b.products=Array.from(map.values())
}

export type Channel={id:string;name:string;category:string;keywords:string;angle:string;tone:string;seconds:number;slots:string;format:string;look:string;account:string;active:boolean}
export type Offer={cp?:CoupangProduct;id:string;model:string;name:string;category:string;url:string;link:string;stock:string;rights:string;facts:string;expires:string;demand:number;commission:number;checked:number;source:string}
export const formats={problem_solution:'문제 해결',feature_focus:'기능 분석',purchase_check:'구매 체크'}
export const looks={natural_lifestyle:'내추럴 라이프스타일',futuristic_tech:'테크',clean_studio:'스튜디오',minimal_premium:'미니멀',bold_colorful:'컬러풀'}
export const disclosure='이 영상의 제휴 링크를 통해 구매하면 일정액의 수수료를 받을 수 있습니다.'
export function defaults():Channel[]{
    return [
        ['살림 한 칸','주방·청소·수납','틈새 브러시,싱크대 선반,칸막이','설치 전 잴 치수','차분한 설명','25','12:10','problem_solution','natural_lifestyle'],
        ['쓸모 실험실','데스크·아이디어','케이블 홀더,멀티탭 정리함,접이식 거치대','기능과 사용 조건','경쾌한 해설','22','18:20','feature_focus','futuristic_tech'],
        ['차 안 정리소','차량 수납·세차','트렁크 수납함,세차 타월,차량용 휴지통','차종과 설치 조건','간결한 안내','28','20:10','purchase_check','clean_studio']
    ].map(([name,category,keywords,angle,tone,seconds,slots,format,look],i)=>({id:'C0'+(i+1),name,category,keywords,angle,tone,seconds:+seconds,slots,format,look,account:'',active:true}))
}
export class OpsError extends Error{constructor(message:string,readonly status=400){super(message)}}
export function ensure(ok:unknown,msg:string,status=400):asserts ok{if(!ok)throw new OpsError(msg,status)}
export function str(v:unknown,max=160,required=false){
    ensure(typeof v==='string'&&v.length<=max&&(!required||v.trim()),'필수 입력이나 글자 수를 확인하세요. 최대 '+max+'자')
    return v.trim()
}
export function amount(v:unknown,max:number,min=0){
    ensure(typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max,min+'~'+max+' 사이의 정수를 입력하세요.')
    return v
}
export function https(v:unknown){
    const s=str(v,2048,true)
    try{const u=new URL(s);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.hostname.includes('.')&&!u.hostname.endsWith('.local')&&!/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname))return u.href}catch{}
    throw new OpsError('공개 HTTPS 주소를 입력하세요.')
}
export const times=(s:string)=>s.split(',').map(x=>x.trim()).filter(Boolean).sort()
export const day=(date=Date.now())=>new Date(date+32400000).toISOString().slice(0,10)
export function channels(raw:any):Channel[]{
    ensure(Array.isArray(raw)&&raw.length>0&&raw.length<=50,'채널은 1~50개까지 등록할 수 있습니다.')
    const seen=new Set<string>()
    return raw.map(c=>{
        const id=str(c.id,32,true),name=str(c.name,60,true),account=str(c.account,128),slots=times(str(c.slots,40))
        ensure(/^[a-zA-Z0-9_-]+$/.test(id)&&!seen.has('id'+id)&&!seen.has('name'+name)&&(!account||!seen.has('yt'+account)),'채널 코드·이름·YouTube 계정이 중복되거나 잘못됐습니다.')
        seen.add('id'+id);seen.add('name'+name);seen.add('yt'+account)
        ensure(slots.length<=4&&(!c.active||slots.length)&&slots.every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t))&&new Set(slots).size===slots.length,'하루 1~4개의 시각을 12:30,18:00 형태로 입력하세요.')
        ensure(Object.hasOwn(formats,c.format)&&Object.hasOwn(looks,c.look),'구성과 화면 스타일을 확인하세요.')
        return {id,name,account,slots:slots.join(','),active:c.active===true,category:str(c.category,80,true),keywords:str(c.keywords,250,true),angle:str(c.angle,180,true),tone:str(c.tone,60,true),seconds:amount(c.seconds,60,10),format:c.format,look:c.look}
    })
}
export const norm=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
export function offer(v:any,source:string,now=Date.now()):Offer{
    const id=str(v.id,90,true),model=str(v.model??'',120),expires=str(v.expires??'',10)
    ensure(/^[a-zA-Z0-9가-힣._-]+$/.test(id)&&(!expires||/^\d{4}-\d\d-\d\d$/.test(expires)&&Number.isFinite(Date.parse(expires))&&new Date(expires).toISOString().startsWith(expires)),'상품 코드 또는 사용 만료일을 확인하세요.')
    ensure(['in_stock','out_of_stock','unknown'].includes(v.stock),'재고 상태를 확인하세요.')
    return {id,model,name:str(v.name,100,true),category:str(v.category,120,true),url:https(v.url),link:v.link?https(v.link):'',stock:v.stock,
        rights:str(v.rights??'',240),facts:str(v.facts??'',1200),expires,demand:amount(v.demand??50,100),commission:amount(v.commission??0,10000000),checked:now,source}
}
export function blocked(p:Offer,at=Date.now(),now=Date.now()){
    if(!norm(p.model))return '모델 미확인'
    if(!p.rights||!p.expires||p.expires<day(at))return '사용권·기한 확인'
    if(!p.facts||!p.link)return '근거·제휴 링크 확인'
    if(p.stock!=='in_stock')return '재고 확인'
    if(now-p.checked>86400000)return '재고 정보 24시간 경과'
    return ''
}
export function rank(c:Channel,p:Offer,all:Offer[],history:Offer[]){
    if(p.cp&&p.cp.channel!==c.id)return 0
    const direct=c.keywords.split(',').some(k=>norm(k)&&norm(p.name+' '+p.category).includes(norm(k)))
    const fit=direct||p.cp?.channel===c.id?30:c.category.split(/[·,]/).some(k=>norm(k)&&norm(p.category).includes(norm(k)))?15:0
    const similar=all.filter(x=>x.category===p.category&&x.commission)
    const income=p.commission&&similar.length>1?similar.filter(x=>x.commission<=p.commission).length/similar.length:0.5
    const unique=history.some(x=>norm(x.name)===norm(p.name))?0:15
    return fit&&unique?Math.round(fit+p.demand*.2+(p.facts?14:0)+15*income+unique):0
}
export type Performance={click:number;order:number;cancel:number;commission:number;channelClick:number;channelOrder:number;channelCommission:number;videos:number;bonus:number;winner:boolean;start:string;end:string}
export type PlanStrategy={products:Map<string,Performance>;hours:Map<string,Map<string,number>>;excluded:Set<string>}
export type Pick={plannedAt?:string;channel:Channel;product:Offer;at:string;score:number;performance?:Performance;preferred?:boolean;automatic?:boolean}
export function plan(cs:Channel[],ps:Offer[],jobs:Job[],date:string,now=Date.now(),strategy?:PlanStrategy){
    const recent=jobs.filter(j=>j.state!=='cancelled'&&Date.parse(j.at)>now-30*86400000)
    const history=recent.map(j=>j.product)
    const used=new Set(history.map(p=>norm(p.model))),urls=new Set(history.map(p=>p.url))
    const usedProducts=new Set(history.map(p=>p.cp?.productId).filter(Boolean))
    const result:Pick[]=[]
    const candidates=ps.filter(p=>!blocked(p,Date.parse(date+'T00:00:00+09:00'),now))
    const scores=cs.filter(c=>c.active).map(c=>{
        const items=candidates.flatMap(p=>{
            if(strategy?.excluded.has(p.id))return []
            const base=rank(c,p,candidates,history)
            if(!base||p.cp&&usedProducts.has(p.cp.productId)||used.has(norm(p.model))||urls.has(p.url))return []
            const performance=p.cp?.channel===c.id?strategy?.products.get(p.id):undefined
            const score=base+(performance?.bonus||0)
            return score>=70?[{p,score,performance}]:[]
        })
        const hours=strategy?.hours.get(c.id)
        const slots=times(c.slots)
        if(hours&&items.some(i=>i.performance?.winner))slots.sort((a,b)=>(hours.get(b)||0)-(hours.get(a)||0))
        return {c,items,slots,hours}
    })
    for(let round=0;round<4;round++){
        const pool:Pick[]=[]
        for(const {c,items,slots,hours} of scores){
            const t=slots[round];if(!t)continue
            const at=new Date(date+'T'+t+':00+09:00').toISOString()
            if(Date.parse(at)<now+1800000||recent.some(j=>j.channel.id===c.id&&j.at===at))continue
            for(const {p,score,performance} of items)pool.push({channel:c,product:p,at,score,performance,preferred:!!(performance?.winner&&hours?.get(t))})
        }
        for(const x of pool.sort((a,b)=>Number(!!b.performance?.winner)-Number(!!a.performance?.winner)||b.score-a.score||a.product.id.localeCompare(b.product.id))){
            if((x.product.cp&&usedProducts.has(x.product.cp.productId))||used.has(norm(x.product.model))||urls.has(x.product.url)||result.some(r=>r.channel.id===x.channel.id&&r.at===x.at))continue
            if(x.product.cp)usedProducts.add(x.product.cp.productId)
            used.add(norm(x.product.model));urls.add(x.product.url);result.push(x)
        }
    }
    return result
}
export const coupangDisclosure='이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.'
export function noticeFor(p:Offer){
    return p.cp?coupangDisclosure:disclosure
}
export function production(x:Pick,id:string){
    const {channel:c,product:p}=x
    return {id,locale:'ko',confirmed:true,title:p.name,settings:{contract:'shopping_video_settings/v1',product_url:p.url,audience:c.category,
        selling_points:c.angle+' · '+c.tone+' · 한국어, 한국, 현재. 장면마다 다른 상품 세부를 설명하고 근거 없는 실측·후기·시연을 만들지 마세요. 첫 장면에 다음 고지를 표시하세요. '+noticeFor(p)+' 마지막에 프로필 상품번호 '+p.id+' 안내.',
        product_details:[p.name,p.model,p.facts].join('\n'),look:c.look,format:c.format,visual_style:'product_closeup',length_mode:'fixed',target_seconds:c.seconds,
        source_video_policy:'images_only',source_strategy:'product_originals',video_scene_count:0,paid_voice_review:false,music:'none',publication_scope:'save_only'}}
}

export const checkLifetime=86400000
export function productIdentity(p:Offer){
    return JSON.stringify([p.cp?.connection,p.cp?.channel,p.cp?.subId,p.cp?.productId,p.url,p.link,p.model,p.name])
}
export function availableForProfile(b:Board,page:ShopProfile,p:Offer,now=Date.now()){
    return !!page.account&&p.cp?.channel===page.id&&validSource(b,p)&&p.stock==='in_stock'&&!!p.rights&&!!p.facts&&
        !!p.expires&&p.expires>=day(now)&&/^https:\/\/(link\.coupang\.com|coupa\.ng)\/[^/\s]/.test(p.link)
}
export type ShopItem={id:string;name:string;link:string;video:string;published:number}
export function profileItems(b:Board,page:ShopProfile,now=Date.now()){
    const products=new Map(b.products.map(p=>[p.id,p]))
    const items=new Map<string,ShopItem>()
    function add(p:Offer,listing:{video:string;published:number;checked?:number}){
        if(!availableForProfile(b,page,p,now)||!/^[\w-]{11}$/.test(listing.video)||!(listing.published<=now)||
            (listing.checked??listing.published)+checkLifetime<=now)return
        if((items.get(p.id)?.published||0)<listing.published)
            items.set(p.id,{id:p.id,name:p.name,link:p.link,video:listing.video,published:listing.published})
    }
    for(const j of b.jobs){
        const p=products.get(j.product.id)
        if(j.listing&&j.state==='sent'&&j.approved&&j.publication==='verified_public'&&
            j.channel.id===page.id&&j.channel.account===page.account&&p&&productIdentity(p)===productIdentity(j.product))
            add(p,j.listing)
    }
    for(const v of page.history?.videos||[]){
        const p=v.product&&products.get(v.product)
        if(p&&v.state==='public'&&v.identity===productIdentity(p))add(p,v)
    }
    for(const tag of b.cp?.videoTags||[]){
        if(tag.page!==page.token||tag.channel!==page.id||!tag.link||!tag.product)continue
        const item=items.get(tag.product)
        if(item&&item.video===tag.video&&/^https:\/\/(link\.coupang\.com|coupa\.ng)\/[^/\s]/.test(tag.link))item.link=tag.link
    }
    return Array.from(items.values()).sort((x,y)=>y.published-x.published)
}

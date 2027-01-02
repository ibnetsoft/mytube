import {accountScope,booking,clearance,connection,customsInput,receipt,shipment,verifyForwarder,waybills,type ForwardConfig} from './japanForwarder'
import {domesticHash,domesticPrefix,type DomesticRecordStore,type DomesticStored} from './domesticMarketStore'
import {buyerSchema,limitSchema,parcelSchema,buyingPayload,eligibleOrder,japanAsin,parseBuyingResult,type Buyer,type Limits} from './japanBuying'
import {JapanBuyingClient} from './japanBuyingClient'
import {shipmentInput,type OrderSnapshot} from './commerceOrders'

type Order={row:DomesticStored;v:any}
type Port={
    open:(r:DomesticStored)=>any
    wrap:(v:any)=>any
    order:(id:string)=>Promise<Order>
    fresh:(id:string)=>Promise<OrderSnapshot>
    save:(o:Order,v:any)=>Promise<Order>
    public:(v:any)=>any
    start:(id:string,revision:number,hash:string)=>Promise<any>
}
const delay=3600000
const groupId=(c:Buyer)=>domesticHash([c.clientId,c.group,c.email])
function check(test:unknown,reason:string):asserts test{if(!test)throw Error(reason)}
const locked=(v:any)=>Date.parse(v.lease_until)>Date.now()||v.data.action&&!['completed','cancelled'].includes(v.data.action.state)
const destination=(c:Buyer)=>domesticHash([c.postalCode,c.stateOrRegion,c.city,c.addressLine1,c.addressLine2])
const pointer=(owner:string,account:string)=>'jp_buy_watch_v1:'+domesticHash([owner,account])
export class JapanBuyingFlow{
    constructor(private store:DomesticRecordStore,private owner:string,private account:string,private port:Port,private client=new JapanBuyingClient()){}
    private async settings(){
        const key=domesticPrefix(this.owner,'jpbuyer')+this.account,row=await this.store.get(key)
        const value=row?this.port.open(row):{revision:0,data:{rules:{},buyer:null}}
        return {key,row,value}
    }
    private async update(s:Awaited<ReturnType<JapanBuyingFlow['settings']>>,data:any){
        const v=this.port.wrap({revision:s.value.revision+1,data})
        const r=s.row?await this.store.cas(s.row,v):await this.store.insert(s.key,v)
        check(r,'구매 설정이 변경됐습니다. 최신 상태를 조회하세요.')
        return r
    }
    async state(){
        const {value:v}=await this.settings(),c=v.data.buyer
        return {revision:v.revision,connected:!!c,easy:!!c?.easyKey,destination:c?[c.stateOrRegion,c.city,c.addressLine1,c.addressLine2,c.fullName].filter(Boolean).join(' '):'',
            rules:Object.values(v.data.rules),forward:this.publicForward(v.data.forward)}
    }
    private publicForward(c?:ForwardConfig){
        if(!c)return null
        const {token,customsKey,...settings}=c
        return {...settings,customs:!!customsKey}
    }
    async configure(b:any){
        const s=await this.settings(),v=s.value
        check(b.revision===v.revision&&b.confirmed===true,'최신 구매 설정과 확인 항목을 점검하세요.')
        if(b.mode==='forwardConnect'){
            const parsed=connection.safeParse(b.forward)
            check(parsed.success&&v.data.buyer&&b.safeguards===true&&(!parsed.data.carrier||v.data.buyer.easyKey&&b.allowTracking===true),
                '창고 승인·상품 ID·자동 신청 조건과 추적 동의를 확인하세요.')
            const forward={...parsed.data,from:Date.now()}
            await verifyForwarder(forward)
            await this.update(s,{...v.data,forward})
        }else if(b.mode==='forwardDisconnect'){
            await this.update(s,{...v.data,forward:null})
        }else if(b.mode==='disconnect')await this.update(s,{buyer:null,rules:{}})
        else if(b.mode==='connect'){
            const result=buyerSchema.safeParse(b.buyer)
            check(result.success&&b.safeguards===true,'일본 수령지·구매 계정과 가격 보호 설정을 확인하세요.')
            const c=result.data
            await this.client.session(c)
            await this.store.insert(pointer(this.owner,this.account),{owner:this.owner,account:this.account,after:''})
            await this.update(s,{buyer:c,rules:{}})
        }else{
            check(v.data.buyer,'일본 아마존 비즈니스 연결이 필요합니다.')
            const rules={...v.data.rules}
            if(b.mode==='remove'){
                check(/^[A-Z0-9]{10}$/.test(b.asin)&&rules[b.asin],'자동 구매 상품을 확인하세요.')
                delete rules[b.asin]
            }else{
                const r=limitSchema.safeParse(b.limits)
                check(b.mode==='enable'&&r.success&&b.safeguards===true&&Number.isInteger(b.count)&&b.count>=1&&b.count<=50,'금액·수량·자동 구매 횟수와 결제 동의를 확인하세요.')
                check(!rules[r.data.asin]&&Object.keys(rules).length<100,'기존 규칙을 해제하거나 등록 상품 수를 확인하세요.')
                rules[r.data.asin]={limits:r.data,remaining:b.count,from:Date.now(),until:Date.now()+7*86400000}
            }
            await this.update(s,{...v.data,rules})
        }
        return this.state()
    }
    private async send(o:Order,s:Awaited<ReturnType<JapanBuyingFlow['settings']>>,limits:Limits,automatic:boolean){
        const {buyer:c,rules}=s.value.data
        const old=o.v.data,snap:OrderSnapshot=old.snapshot
        check(c&&!old.jp&&!locked(o.v)&&(!old.purchase||!automatic&&old.purchase.state==='approved'&&old.purchase.supplier==='일본 아마존'),'이미 처리한 주문이거나 다른 발주·송장이 진행 중입니다.')
        const qty=eligibleOrder(snap,limits)
        check(!old.private_expired&&Date.parse(snap.placed_at)>Date.now()-7*86400000,'최근 7일 내 결제 주문을 확인하세요.')
        const session=await this.client.session(c)
        const fresh=await this.port.fresh(snap.remote_id)
        check(eligibleOrder(fresh,limits)===qty&&fresh.order_id===snap.order_id&&fresh.remote_id===snap.remote_id&&fresh.gross===snap.gross&&fresh.placed_at===snap.placed_at&&domesticHash(fresh.receiver)===domesticHash(snap.receiver),'주문이 변경됐습니다. 네이버에서 다시 확인하세요.')
        const rule=rules[limits.asin]
        if(automatic){
            check(rule?.remaining>0&&Date.now()<rule.until&&Date.parse(fresh.placed_at)>rule.from,'자동 구매 기간·수량 확인 필요')
            rule.remaining--
        }
        // Reserve capacity against the same settings revision before any paid operation.
        const lease_until=new Date(Date.now()+90000).toISOString()
        const held=await this.port.save(o,{...o.v,lease_until,data:{...old,preview:null}})
        const fence=automatic?await this.update(s,s.value.data):s.row!
        const key='jp_buy_once_v1:'+domesticHash(['naver',fresh.remote_id])
        const ref='AIR'+domesticHash(key).slice(0,26)
        const payload=buyingPayload(c,ref,limits,qty)
        const buy={ref,asin:limits.asin,quantity:qty,scope:groupId(c),destination:destination(c),automatic,started:Date.now(),next:Date.now()+300000,
            limit:qty*limits.unit+limits.shipping+limits.tax,state:'unknown',orders:[],boxes:[]}
        const jp={...old.jp,buy}
        check((await this.store.get(s.key))?.updated_at===fence.updated_at,'결제 전 설정이 변경되었습니다.')
        // One immutable claim per SmartStore product order, including reconnects and uncertain responses.
        check(await this.store.insert(key,{ref}),'이미 구매를 시도한 상품주문입니다. 아마존에서 주문을 확인하세요.')
        const reserved=await this.port.save(held,{...held.v,lease_until,
            data:{...old,preview:null,jp,snapshot:fresh}})
        let result
        try{
            check((await this.store.get(s.key))?.updated_at===fence.updated_at,'설정 변경')
            result=parseBuyingResult(await session.place(payload),qty)
        }catch{
            return this.record(reserved,{...jp,warning:'구매 결과 미확인 · 재결제 없이 주문번호로 조회합니다.'})
        }
        return this.record(reserved,{...jp,buy:{...buy,...result,checked:Date.now()}})
    }
    private async record(o:Order,jp:any){
        const d=o.v.data,buy=jp.buy
        let purchase=d.purchase
        if(buy?.state==='accepted'&&(!purchase||purchase.state==='approved')){
            purchase={state:'accepted',supplier:'일본 아마존',reference:buy.orders.join(', ').slice(0,100),gross:d.snapshot.gross,settlement:0,expenses:0,at:new Date().toISOString()}
        }
        if(buy&&buy.yen!=null&&buy.yen>buy.limit)jp.warning='결제액이 예상 한도를 넘었습니다. 아마존 보호 설정을 확인하세요.'
        const purchaseHistory=purchase!==d.purchase?[...(d.purchaseHistory||[]),purchase].slice(-30):d.purchaseHistory
        const saved=await this.port.save(o,{...o.v,lease_until:null,data:{...d,jp,purchase,purchaseHistory,preview:null}})
        return {item:this.port.public(saved.v)}
    }
    private async sync(o:Order,c:Buyer,force=false){
        const jp=structuredClone(o.v.data.jp),now=Date.now()
        check(jp&&!locked(o.v),'진행 중인 주문 작업을 확인하세요.')
        const buy=jp.buy,parcel=jp.parcel
        let changed=false
        if(buy&&(force||buy.next&&buy.next<=now)){
            changed=true
            buy.next=now+delay
            try{
                check(buy.scope===groupId(c),'아마존 구매 그룹이 다릅니다.')
                const session=await this.client.session(c)
                const result=parseBuyingResult(await session.detail(buy.ref),buy.quantity)
                check(!buy.orders.some((id:string)=>!result.orders.includes(id)),'기존 아마존 주문번호가 다릅니다.')
                const boxes=result.boxes
                let missed=false
                for(const [i,box] of boxes.entries()){
                    const prev=buy.boxes.find((x:any)=>x.order===box.order&&x.number===box.number&&x.shipment===box.shipment)
                    if(prev?.status==='DELIVERED'){boxes[i]=prev;continue}
                    if(!box.packageId){missed=true;continue}
                    try{boxes[i]=await session.track(box)}catch{missed=true;if(prev)boxes[i]=prev}
                }
                const complete=result.state==='accepted'&&result.shipped===buy.quantity&&boxes.length>0&&boxes.every(x=>x.status==='DELIVERED')
                check(!buy.boxes.some((old:any)=>!boxes.some(x=>x.order===old.order&&x.number===old.number)),'배송 조회 결과 일부 누락')
                Object.assign(buy,result,{next:complete||result.state==='rejected'?null:now+delay,checked:now})
                jp.warning=missed?'일부 송장 상세 상태 미제공 · 다음 조회에서 재확인':null
            }catch{jp.warning='아마존 주문 조회 보류 · 구매 계정 및 응답 확인 필요. 재결제하지 않습니다.'}
        }
        if(parcel&&(force||parcel.next&&parcel.next<=now)){
            changed=true
            try{
                const current=await this.client.parcel(c.easyKey,parcel.number,parcel.carrier,parcel.id)
                jp.parcel={...current,next:['delivered','return_to_sender','cancelled'].includes(current.status)?null:now+delay}
            }catch{jp.parcel={...parcel,next:now+delay,error:'국제배송 연결·송장 확인 필요'}}
        }
        if(changed)return this.record(o,jp)
        throw Error('조회할 구매나 국제 송장이 없습니다.')
    }
    private async waitForCustoms(o:Order,s:Awaited<ReturnType<JapanBuyingFlow['settings']>>,b:any){
        const d=o.v.data,prev=d.preview,jp=structuredClone(d.jp),f=jp?.forward,config=s.value.data.forward
        if(b.mode==='stopWaiting'){
            check(d.waitForClearance&&f?.release==='waiting','대기 중인 국내 송장이 없습니다.')
            f.release='stopped'
            return this.record({...o,v:{...o.v,data:{...d,waitForClearance:null}}},jp)
        }
        check(config?.customsKey&&f?.scope===accountScope(config)&&!f.hold&&f.customs?.hbl&&f.shipment?.numbers.length===1&&
            !d.waitForClearance&&prev?.input.kind==='dispatch'&&prev.hash===b.preview_hash&&prev.expires_at>Date.now()&&
            prev.source_hash===domesticHash(d.snapshot)&&b.domesticConfirmed===true,'통관 연결과 최신 국내 송장 요약을 확인하세요.')
        const input=shipmentInput(prev.input)
        check(![...f.shipment.numbers,...f.payload.tracking_codes,...jp.buy.boxes.map((x:any)=>x.number)].includes(input.tracking),
            '국제·일본 송장과 구분되는 국내 택배 송장을 확인하세요.')
        f.release='waiting'
        f.next=Date.now()
        const waitForClearance={prev,configFrom:config.from,hbl:f.customs.hbl,year:f.customs.year}
        return this.record({...o,v:{...o.v,data:{...d,waitForClearance}}},jp)
    }
    private async forward(o:Order,s:Awaited<ReturnType<JapanBuyingFlow['settings']>>,b:any){
        const config:ForwardConfig=s.value.data.forward,c=s.value.data.buyer
        const d=o.v.data,jp=structuredClone(d.jp),buy=jp?.buy,snap=d.snapshot
        check(config&&buy&&buy.scope===groupId(c)&&!locked(o.v),'배송대행 설정과 아마존 주문을 확인하세요.')
        const scope=accountScope(config),now=Date.now()
        let f=jp.forward
        const create=b.mode==='inbound'
        if(create){
            check(!f?.attempted&&b.confirmed===true&&buy.state==='accepted'&&buy.shipped===buy.quantity&&buy.boxes.length&&
                buy.asin===japanAsin(snap)&&config.items.some(x=>x.asin===buy.asin)&&!d.private_expired&&
                Date.parse(snap.placed_at)>now-90*86400000,'신청 이력·전체 출고 수량·창고 상품 연결을 확인하세요.')
            check(!config.sameAddress||buy.destination===destination(c),'아마존 주문 당시 수령지 확인이 필요합니다. 재발송 송장을 사용하세요.')
            const numbers=waybills.safeParse(b.numbers??(config.sameAddress?buy.boxes.map((x:any)=>x.number):[]))
            check(numbers.success&&(config.sameAddress||numbers.data.every(n=>!buy.boxes.some((x:any)=>x.number.toUpperCase()===n.toUpperCase()))),
                '창고로 배송되는 실제 일본 택배 송장번호를 확인하세요.')
            const payload=booking(config,buy,numbers.data)
            f=jp.forward={scope,payload,next:now+delay,checked:now,attempted:false}
        }else{
            check(f&&f.scope===scope&&f.payload.identifier===buy.ref,'신청한 물류 계정과 창고로 연결하세요.')
            if(b.mode==='customs'){
                const input=customsInput.safeParse(b.customs)
                check(!d.waitForClearance&&input.success&&config.customsKey&&f.shipment&&b.confirmed===true,'발급된 H B/L 번호와 연도, 관세청 인증 설정을 확인하세요.')
                f.customs=input.data
            }
        }
        f.checked=now
        f.next=now+delay
        f.warning=null
        let fresh:OrderSnapshot
        try{fresh=await this.port.fresh(snap.remote_id)}
        catch{
            f.warning='네이버 주문 확인 실패 · 입고 전송 보류'
            if(create)f.next=null
            return this.record(o,jp)
        }
        if(fresh.remote_id!==snap.remote_id||fresh.order_id!==snap.order_id||fresh.placed_at!==snap.placed_at||
            fresh.claim||fresh.unsupported.length||japanAsin(fresh)!==buy.asin||fresh.items[0].quantity!==buy.quantity||
            fresh.items[0].held||fresh.items[0].cancelled||fresh.gross!==snap.gross||
            domesticHash(fresh.receiver)!==domesticHash(snap.receiver)||!['PAYED','DELIVERING','DELIVERED','PURCHASE_DECIDED'].includes(fresh.status)||
            buy.state!=='accepted'||buy.shipped!==buy.quantity||(!f.attempted&&(!fresh.jpEligible||fresh.status!=='PAYED'||fresh.items[0].tracking||
            fresh.items[0].option||fresh.items[0].id!==fresh.remote_id||d.purchase?.state!=='accepted'))){
            f.warning='취소·반품 또는 주문 변경 감지 · 자동 처리 중지. 기존 입고·출고는 물류사에서 확인하세요.'
            f.next=null
            f.hold=true
            if(d.waitForClearance){
                f.release='stopped'
                d.waitForClearance=null
            }
            return this.record(o,jp)
        }
        f.hold=false
        if(!f.attempted){
            check(create,'아직 전송되지 않은 입고 건입니다.')
            // Persist the attempt before POST. A lost response is reconciled only via GET.
            f.attempted=true
            f.warning='입고 접수 확인 중 · 재전송 금지'
            const held=await this.port.save(o,{...o.v,lease_until:new Date(now+90000).toISOString(),
                data:{...d,preview:null,jp}})
            o=held
            check((await this.store.get(s.key))?.updated_at===s.row?.updated_at,'입고 전 설정이 변경됐습니다. 접수 여부를 확인하세요.')
            check(await this.store.insert('jp_inbound_once_v1:'+domesticHash(buy.ref),{ref:buy.ref}),'기존 입고 신청을 조회하세요.')
            f.warning=null
        }
        if(!f.shipment){
            try{
                const id=f.receipt?.id||b.receiptId||undefined
                const r=await receipt(config,f.payload,create,id)
                f.receipt=r
                if(/cancel|return|error/i.test(r.status)){
                    f.next=null
                    f.warning='창고 취소·반송·오류 내역 확인 필요'
                }else if(!create&&r.received===buy.quantity){
                    const out=await shipment(config,f.payload)
                    if(out){
                        check(out.numbers.every(n=>!buy.boxes.some((x:any)=>x.number.toUpperCase()===n.toUpperCase())),'일본 송장 중복')
                        f.shipment=out
                        if(jp.parcel&&!out.numbers.includes(jp.parcel.number))f.warning='기존 추적 송장과 다릅니다. 운송장을 확인하세요.'
                        else if(config.carrier&&c.easyKey&&!jp.parcel&&out.numbers.length===1){
                            // Do not create a second paid tracker on retry or after a crash.
                            const key='jp_forward_tracker_v1:'+domesticHash([buy.ref,out.numbers[0]])
                            if(await this.store.insert(key,{ref:buy.ref})){
                                try{
                                    const parcel=await this.client.parcel(c.easyKey,out.numbers[0],config.carrier)
                                    jp.parcel={...parcel,next:now+delay}
                                }catch{f.warning='국제 송장 수집 완료 · EasyPost에서 등록 결과 확인 필요'}
                            }else f.warning='국제 송장 등록 이력 확인 필요'
                        }
                    }
                }
            }catch{
                f.warning=f.receipt?'창고 수량·출고 응답과 한국행 연결 번호를 확인하세요.':'입고 접수 미확인 · 재전송 없이 조회합니다. 필요시 입고 ID로 연결하세요.'
            }
        }
        if(f.shipment){
            if(jp.parcel&&!f.shipment.numbers.includes(jp.parcel.number))f.warning='기존 추적 송장과 다릅니다. 운송장을 확인하세요.'
            f.next=now+24*delay
            if(f.customs&&config.customsKey){
                try{
                    f.customs=await clearance(config.customsKey,f.customs)
                    if(!/반출완료/.test(f.customs.status))f.next=now+delay
                    f.customs.error=false
                }catch{f.customs.error=true;f.next=now+delay}
            }
        }
        const pending=d.waitForClearance
        if(pending){
            const {prev}=pending
            let valid=true
            try{shipmentInput(prev.input)}catch{valid=false}
            if(!valid||pending.configFrom!==config.from||pending.hbl!==f.customs.hbl||pending.year!==f.customs.year||
                domesticHash(fresh)!==prev.source_hash||!fresh.jpEligible||jp.parcel&&['failure','return_to_sender','cancelled'].includes(jp.parcel.status)){
                f.release='stopped'
                f.warning='배송·설정 변경 또는 송장 기한 경과로 네이버 전송 예약을 해제했습니다.'
                d.waitForClearance=null
            }else if(!f.customs.error&&f.customs.checked>=now&&f.customs.status.split(' · ').includes('반출완료')){
                check((await this.store.get(s.key))?.updated_at===s.row?.updated_at,'예약 이후 설정이 변경됐습니다.')
                // Promote the approved input once. The normal sender rechecks account, order hash and claim before writing.
                f.release='review'
                const held=await this.port.save(o,{...o.v,data:{...d,jp,waitForClearance:null,preview:{...prev,expires_at:Date.now()+60000}}})
                return this.port.start(held.v.id,held.v.revision,prev.hash)
            }
        }
        return this.record(o,jp)
    }
    async action(b:any){
        if(b.mode==='state')return this.state()
        if(['connect','disconnect','enable','remove','forwardConnect','forwardDisconnect'].includes(b.mode))return this.configure(b)
        const s=await this.settings(),c=s.value.data.buyer
        const o=await this.port.order(b.id),d=o.v.data
        check(c&&s.value.revision===b.revision&&o.v.revision===b.expected_revision&&japanAsin(d.snapshot)&&!locked(o.v),'주문과 구매 설정을 새로 조회하세요.')
        if(b.mode==='sync')return this.sync(o,c,true)
        check(b.confirmed===true,'주문 변경 내용을 확인하세요.')
        if(['waitForCustoms','stopWaiting'].includes(b.mode))return this.waitForCustoms(o,s,b)
        if(['inbound','forwardSync','customs'].includes(b.mode))return this.forward(o,s,b)
        if(b.mode==='parcel'){
            const parsed=parcelSchema.safeParse(b.parcel)
            check(parsed.success&&c.easyKey&&!d.jp?.parcel,'국제 송장 번호·운송사·EasyPost 연결 및 기존 송장을 확인하세요.')
            const {number,carrier}=parsed.data
            const parcel=await this.client.parcel(c.easyKey,number,carrier)
            return this.record(o,{...d.jp,parcel:{...parcel,next:Date.now()+delay}})
        }
        if(b.mode==='untrack'){
            check(d.jp?.parcel,'연결된 국제 송장이 없습니다.')
            return this.record(o,{...d.jp,parcel:null})
        }
        const r=limitSchema.safeParse(b.limits)
        check(b.mode==='buy'&&r.success&&b.safeguards===true,'일본 아마존 결제 조건을 확인하세요.')
        return this.send(o,s,r.data,false)
    }
    async scheduled(pointerRow:DomesticStored){
        const v=JSON.parse(pointerRow.value)
        if(pointerRow.key!==pointer(this.owner,this.account))return 'invalid'
        const prefix=domesticPrefix(this.owner,'orderrows')+this.account+':'
        const s=await this.settings()
        if(!s.value.data.buyer){await this.store.cas(pointerRow,v);return 'disabled'}
        const rows=await this.store.orderPage(prefix,v.after||'',15)
        for(const row of rows){
            const order=this.port.open(row),d=order.data,asin=japanAsin(d.snapshot)
            if(!asin||locked(order)||Date.parse(d.snapshot.placed_at)<Date.now()-90*86400000)continue
            const rule=s.value.data.rules[asin],now=Date.now()
            const due=(at:number)=>at&&at<=now
            const track=due(d.jp?.buy?.next)||due(d.jp?.parcel?.next)
            const auto=rule?.remaining>0&&rule.until>now&&!d.jp&&!d.purchase&&Date.parse(d.snapshot.placed_at)>rule.from
            const config:ForwardConfig=s.value.data.forward,buy=d.jp?.buy,f=d.jp?.forward
            const inbound=config?.auto&&!f&&config.sameAddress&&buy?.state==='accepted'&&buy.scope===groupId(s.value.data.buyer)&&
                buy.shipped===buy.quantity&&buy.boxes.length>0&&buy.asin===asin&&buy.destination===destination(s.value.data.buyer)&&Date.parse(d.snapshot.placed_at)>config.from&&
                config.items.some(x=>x.asin===asin)&&waybills.safeParse(buy.boxes.map((x:any)=>x.number)).success
            const poll=config&&f?.attempted&&f.scope===accountScope(config)&&due(f.next)
            if(!track&&!auto&&!inbound&&!poll)continue
            if(auto){try{eligibleOrder(d.snapshot,rule.limits)}catch{continue}}
            if(!await this.store.cas(pointerRow,{...v,after:row.key}))return 'busy'
            const o={row,v:order}
            if(track)await this.sync(o,s.value.data.buyer)
            else if(inbound||poll){
                await this.forward(o,s,{mode:inbound?'inbound':'forwardSync',confirmed:true})
                return 'checked'
            }else await this.send(o,s,rule.limits,true)
            return track?'checked':'submitted'
        }
        await this.store.cas(pointerRow,{...v,after:rows.length<15?'':rows[14].key})
        return 'idle'
    }
}

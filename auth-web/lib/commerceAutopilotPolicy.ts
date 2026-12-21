import type {CommerceProduct} from './commerceCatalog'
import {emptyCommercePricing,validatedCommercePricing,quoteCommercePricing,type CommercePricing} from './commercePricing'
import {DomesticRecordStore,domesticHash} from './domesticMarketStore'
import {validate1688Costs} from './ali1688Pricing'

export const AUTOPILOT_POLICY_KEY='commerce_autopilot_admin_v1'
export const AUTO_MARKETS=['naver','coupang'] as const
export type AutoMarket=typeof AUTO_MARKETS[number]
export function defaultAutopilotPolicy(){const value=():CommercePricing=>({...emptyCommercePricing({variants:[]} as any),price_source:'target_margin',costs:[]});return{contract:'commerce_autopilot_policy/v1',revision:0,enabled:false,markets:{naver:value(),coupang:value()}}}
export function validateAutopilotPolicy(input:any){
    if(!input||input.contract!=='commerce_autopilot_policy/v1'||typeof input.enabled!=='boolean')throw Error('관리자 자동 판매 정책을 확인하세요.')
    const markets={} as Record<AutoMarket,CommercePricing>
    for(const m of AUTO_MARKETS){const p=validatedCommercePricing(input.markets?.[m],{variants:[]} as any);if(p.costs.length||p.price_source!=='target_margin')throw Error('관리자 정책에는 목표 마진 계산과 공통 비용만 저장하세요.');markets[m]=p
        if(input.enabled&&p.confirmed){const quote=quoteCommercePricing({variants:[]} as any,p);if(!quote.ready)throw Error(m+': '+quote.issues.join(' · '))}
    }
    if(input.enabled&&!AUTO_MARKETS.some(m=>markets[m].confirmed))throw Error('사용할 마켓의 실제 수수료·비용·마진 정책을 하나 이상 확인하세요.')
    return{contract:'commerce_autopilot_policy/v1',enabled:input.enabled,markets,...(input.ali1688_costs!==undefined?{ali1688_costs:validate1688Costs(input.ali1688_costs)}:{})}
}
export async function loadAutopilotPolicy(store=new DomesticRecordStore()){const row=await store.get(AUTOPILOT_POLICY_KEY);return row?JSON.parse(row.value):defaultAutopilotPolicy()}
export async function saveAutopilotPolicy(input:any,actor:string,store=new DomesticRecordStore()){
    const policy=validateAutopilotPolicy(input),row=await store.get(AUTOPILOT_POLICY_KEY),old=row?JSON.parse(row.value):defaultAutopilotPolicy()
    if(input.expected_revision!==old.revision)throw Object.assign(Error('관리자 마진 정책이 변경됐습니다. 다시 불러오세요.'),{status:409})
    const next={...policy,revision:old.revision+1,updated_at:new Date().toISOString(),updated_by:actor}
    if(!(row?await store.cas(row,next):await store.insert(AUTOPILOT_POLICY_KEY,next)))throw Object.assign(Error('관리자 정책 저장이 충돌했습니다.'),{status:409})
    return next
}
export function adminRegistrationPrices(product:CommerceProduct,market:AutoMarket,policy:any,costs:any){
    if(!policy.enabled||!policy.revision)throw Error('관리자 자동 판매·마진 정책을 먼저 저장하고 켜세요.')
    if(!AUTO_MARKETS.includes(market))throw Error('쿠팡·스마트스토어 가격 정책만 지원합니다.')
    const pricing=validatedCommercePricing({...policy.markets[market],costs},product),calculation={...product,variants:product.variants.map(v=>v.currency==='KRW'&&v.price&&/^\d+$/.test(v.price)?v:{...v,price:costs.find((c:any)=>c.variant_id===v.id)?.purchase_cost||'1',currency:'KRW'})},quote=quoteCommercePricing(calculation,pricing)
    if(!quote.ready)throw Error('최초 등록 가격 계산: '+[...quote.issues,...quote.rows.flatMap(r=>r.issues)].join(' · '))
    const priced={...product,variants:product.variants.map(v=>({...v,price:String(quote.rows.find(r=>r.variant_id===v.id)!.desired_price),currency:'KRW'}))}
    return{product:priced,policy_revision:policy.revision,policy_hash:domesticHash(policy),quote}
}

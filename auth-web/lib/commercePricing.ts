import type {CommerceProduct} from './commerceCatalog'

export type CommercePricing={contract:'commerce_pricing/v1';price_source:'catalog'|'target_margin';fee_basis:'goods'|'goods_and_shipping';commission_rate:string;payment_rate:string;other_rate:string;shipping_income:string;shipping_cost:string;packaging_cost:string;other_cost:string;fixed_fee:string;target_margin_rate:string;min_price:string;max_price:string;rounding:'10'|'100';costs:{variant_id:string;purchase_cost:string}[];confirmed:boolean}
export const PRICING_FIELDS=[['commission_rate','판매 수수료율(%)'],['payment_rate','결제 수수료율(%)'],['other_rate','추가 수수료율(%)'],['shipping_income','구매자 부담 배송비(원)'],['shipping_cost','실제 배송 원가(원)'],['packaging_cost','포장비(원)'],['other_cost','기타 원가(원)'],['fixed_fee','건당 고정 수수료(원)'],['target_margin_rate','목표 마진율(%)'],['min_price','최저 판매가(원)'],['max_price','최고 판매가(원)']] as const
export function emptyCommercePricing(product:CommerceProduct):CommercePricing{return{contract:'commerce_pricing/v1',price_source:'catalog',fee_basis:'goods',commission_rate:'',payment_rate:'',other_rate:'',shipping_income:'',shipping_cost:'',packaging_cost:'',other_cost:'',fixed_fee:'',target_margin_rate:'',min_price:'',max_price:'',rounding:'10',costs:product.variants.map(v=>({variant_id:v.id,purchase_cost:''})),confirmed:false}}
export function validatedCommercePricing(v:any,product:CommerceProduct):CommercePricing{
    const keys=['contract','price_source','fee_basis','rounding','costs','confirmed',...PRICING_FIELDS.map(f=>f[0])]
    if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k))||v.contract!=='commerce_pricing/v1'||!['catalog','target_margin'].includes(v.price_source)||!['goods','goods_and_shipping'].includes(v.fee_basis)||!['10','100'].includes(v.rounding)||typeof v.confirmed!=='boolean'||!Array.isArray(v.costs)||v.costs.length>100)throw Error('수수료·마진 설정 형식을 확인하세요.')
    for(const[k]of PRICING_FIELDS)if(typeof v[k]!=='string'||v[k].length>12||v[k]!==''&&!(k.endsWith('_rate')?/^\d{1,2}(?:\.\d{1,3})?$/:/^\d{1,9}$/).test(v[k]))throw Error('수수료·원가·가격은 양식의 숫자 값으로 입력하세요.')
    if(v.costs.some((c:any)=>!c||typeof c!=='object'||Object.keys(c).some(k=>!['variant_id','purchase_cost'].includes(k))||!product.variants.some(p=>p.id===c.variant_id)||typeof c.purchase_cost!=='string'||c.purchase_cost!==''&&!/^\d{1,9}$/.test(c.purchase_cost))||new Set(v.costs.map((c:any)=>c.variant_id)).size!==v.costs.length)throw Error('SKU별 매입 원가를 확인하세요.')
    return structuredClone(v)
}
// Thousandths of a percentage point preserve Npay rates such as 1.947%.
const RATE_SCALE=100000
const rateUnits=(s:string)=>{const[a,b='']=s.split('.');return Number(a)*1000+Number((b+'000').slice(0,3))}
const ceiling=(n:bigint,d:bigint)=>(n+d-1n)/d
export function quoteCommercePricing(product:CommerceProduct,input:CommercePricing){
    const r=validatedCommercePricing(input,product),issues:string[]=[],required=PRICING_FIELDS.filter(([k])=>!['min_price','max_price'].includes(k)).map(([k])=>k)
    for(const k of required)if(r[k]==='')issues.push(PRICING_FIELDS.find(f=>f[0]===k)![1]+' 입력 필요 · 해당 비용이 없으면 0 입력')
    if(!r.confirmed)issues.push('수수료·원가·배송비의 실제 입력값 확인 필요')
    const rates=[r.commission_rate,r.payment_rate,r.other_rate].map(rateUnits),target=rateUnits(r.target_margin_rate),rateSum=rates.reduce((n,v)=>n+v,0),unit=Number(r.rounding),max=r.max_price?Number(r.max_price):999999990,min=r.min_price?Number(r.min_price):unit
    if(rateSum+target>=RATE_SCALE)issues.push('수수료율과 목표 마진율의 합은 100% 미만이어야 합니다.')
    if(min>max||max<unit||max>999999990)issues.push('최저·최고 판매가 범위를 확인하세요.')
    const shipping=Number(r.shipping_income),common=Number(r.shipping_cost)+Number(r.packaging_cost)+Number(r.other_cost)+Number(r.fixed_fee)
    const rows=product.variants.map(v=>{
        const errors:string[]=[],cost=r.costs.find(c=>c.variant_id===v.id)?.purchase_cost
        if(cost===undefined||cost==='')errors.push('매입 원가 입력 필요')
        const calc=(price:number)=>{const revenue=price+shipping,basis=r.fee_basis==='goods'?price:revenue,fees=rates.map(b=>Number(ceiling(BigInt(basis)*BigInt(b),BigInt(RATE_SCALE)))),fee=fees.reduce((a,b)=>a+b,0),totalCost=Number(cost||0)+common,profit=revenue-fee-totalCost;return{price,revenue,fee_basis:basis,fees:{commission:fees[0],payment:fees[1],other:fees[2],fixed:Number(r.fixed_fee)},percentage_fee:fee,total_cost:totalCost,profit,margin_percent:revenue?Math.round(profit/revenue*10000)/100:null}}
        let recommended:number|null=null,breakEven:number|null=null
        if(!issues.length&&!errors.length){
            // Start at the exact unrounded lower bound, then account for each fee's
            // ceiling. Rounded fees can make a binary-search predicate non-monotonic.
            const solve=(margin:number)=>{const denominator=BigInt(RATE_SCALE-rateSum-margin),required=BigInt(Number(cost||0)+common)*BigInt(RATE_SCALE)-BigInt(shipping)*BigInt(RATE_SCALE-margin)+(r.fee_basis==='goods_and_shipping'?BigInt(shipping)*BigInt(rateSum):0n),lower=required>0n?Number(ceiling(required,denominator)):0;let n=Math.max(1,Math.ceil(min/unit),Math.ceil(lower/unit));const hi=Math.floor(max/unit);for(;n<=hi;n++){const c=calc(n*unit);if(BigInt(c.profit)*BigInt(RATE_SCALE)>=BigInt(c.revenue)*BigInt(margin))return n*unit}return null}
            recommended=solve(target);breakEven=solve(0);if(recommended===null)errors.push('최고 판매가 안에서 목표 마진을 충족할 수 없습니다.')
        }
        const catalogPrice=v.price!==null&&/^\d+$/.test(v.price)?Number(v.price):null
        if(catalogPrice===null||v.currency!=='KRW')errors.push('원화 정수 판매가 입력 필요')
        const price=r.price_source==='target_margin'?recommended:catalogPrice
        if(price!==null&&(price<min||price>max))errors.push('판매가가 설정한 최저·최고 범위를 벗어납니다.')
        return{variant_id:v.id,sku:v.sku,purchase_cost:cost||null,catalog_price:catalogPrice,recommended_price:recommended,break_even_price:breakEven,desired_price:price,current:!issues.length&&!errors.length&&catalogPrice!==null?calc(catalogPrice):null,proposed:!issues.length&&!errors.length&&price!==null?calc(price):null,issues:errors}
    })
    return{contract:'commerce_pricing_quote/v1',ready:!issues.length&&rows.every(r=>!r.issues.length),price_source:r.price_source,issues,rows,note:'SKU 1개 주문 기준 입력 금액 추정 · 수수료 항목별 원 단위 올림. 마진율=(상품가+배송수입−수수료−원가)/(상품가+배송수입). 부가세·소득세 정산, 쿠폰·반품·월 고정요금 및 묶음배송 배분 제외. 실제 약정 요율과 비용을 직접 입력하세요.'}
}

import type {CommerceProduct} from './commerceCatalog'

export const ALI1688_COST_FIELDS=[['cny_krw','적용 환율 (1 CNY당 원)'],['china_shipping_cny','개당 중국 내 배송비 (CNY)'],['purchase_fee_rate','매입 대행 수수료율 (%)'],['international_shipping_krw','개당 국제 배송비 (원)'],['import_other_krw','개당 관세·부가세·기타 원가 (원)']] as const
export function default1688Costs(){return{confirmed:false,cny_krw:'',china_shipping_cny:'',purchase_fee_rate:'',international_shipping_krw:'',import_other_krw:''}}
const SCALE=1000000n
function decimal(v:any){if(typeof v!=='string'||!/^\d{1,9}(?:\.\d{1,6})?$/.test(v))throw Error('1688 환율·수입 원가를 빈칸 없이 확인하세요. 비용이 없는 항목에만 0을 입력하세요.');const [a,b='']=v.split('.');return BigInt(a)*SCALE+BigInt(b.padEnd(6,'0'))}
export function validate1688Costs(v:any){
    if(!v||typeof v.confirmed!=='boolean')throw Error('1688 원가 확인 여부를 확인하세요.')
    const next=default1688Costs();next.confirmed=v.confirmed
    for(const [k] of ALI1688_COST_FIELDS){if(typeof v[k]!=='string'||v[k].length>16)throw Error('1688 원가 항목을 확인하세요.');next[k]=v[k];if(v[k]!==''||v.confirmed)decimal(v[k])}
    if(v.confirmed&&(decimal(v.cny_krw)<=0n||decimal(v.purchase_fee_rate)>100n*SCALE))throw Error('1688 환율은 양수, 매입 수수료율은 0~100%로 입력하세요.')
    return next
}
export function ali1688LandedCost(price:string,config:any){
    const c=validate1688Costs(config);if(!c.confirmed)throw Error('관리자에서 1688 실제 환율·수입 원가를 확인하세요.')
    // Fixed-point arithmetic; round up only once at the final KRW unit cost.
    const cn=decimal(price)+decimal(c.china_shipping_cny),fx=decimal(c.cny_krw),fee=100n*SCALE+decimal(c.purchase_fee_rate)
    const denominator=100n*SCALE*SCALE*SCALE
    const numerator=cn*fx*fee+(decimal(c.international_shipping_krw)+decimal(c.import_other_krw))*100n*SCALE*SCALE
    const won=(numerator+denominator-1n)/denominator
    if(won<1n||won>9999999999n)throw Error('1688 개당 원화 매입 원가 범위를 확인하세요.')
    return String(won)
}
export function sourceRegistrationCosts(product:CommerceProduct,prices:any[],profile:any,policy:any){
    return product.variants.map(v=>{
        const source=prices.find(r=>r.variant_id===v.id)
        let cost=profile.purchase_mode==='fixed'?profile.unit_cost:source?.currency==='KRW'&&/^\d+$/.test(source.price||'')?source.price:''
        if(profile.purchase_mode!=='fixed'&&source?.currency==='CNY'&&v.source_inventory?.adapter==='ali1688_official_api'){
            if(!product.facts.some(f=>f.field==='source_purchase_status'&&f.value==='ready'&&f.source==='ali1688_official_api'))throw Error('1688 구매 수량·방식에 맞는 실제 원가 확인이 필요합니다.')
            cost=ali1688LandedCost(source.price,policy.ali1688_costs)
        }
        return{variant_id:v.id,purchase_cost:cost}
    })
}
export function allocate1688Inventory(product:CommerceProduct,stock:number|null):CommerceProduct{
    if(stock===null||!Number.isSafeInteger(stock)||stock<0||stock>99999)throw Error('1688 공급처 재고를 국내 보유 재고로 사용하지 않습니다. 실제 국내 판매 할당 수량을 확인하세요.')
    return{...product,facts:[...product.facts.filter(f=>f.field!=='source_domestic_allocation'),{id:'source-domestic-allocation',field:'source_domestic_allocation',value:String(stock),source:'seller_confirmed'}],variants:product.variants.map(v=>({...v,stock:v.source_inventory?.stock===null?stock:Math.min(stock,v.source_inventory?.stock??0)}))}
}

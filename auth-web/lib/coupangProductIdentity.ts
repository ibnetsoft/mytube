import type {CommerceProduct,CommerceVariant} from './commerceCatalog'
export type CoupangProductIdentity={brand_mode:'unconfirmed'|'named'|'unbranded';brand_id:string;brand_name:string;confirmed:boolean;identifiers:{variant_id:string;gtin:string;mpn:string}[]}
export type CoupangBrand={brandId:string;brandName:string;isUIDRequired:boolean;allowedUIDTypes:string[]}
export const COUPANG_UID_NAMES={GTIN:'Global Trade Item Number',MPN:'Manufacturer Part Number'} as const
export const emptyCoupangIdentity=():CoupangProductIdentity=>({brand_mode:'unconfirmed',brand_id:'',brand_name:'',confirmed:false,identifiers:[]})
export function validGtin(value:string){if(!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(value))return false;let sum=0;for(let i=value.length-2,weight=3;i>=0;i--,weight=4-weight)sum+=Number(value[i])*weight;return(10-sum%10)%10===Number(value.at(-1))}
export function validatedCoupangIdentity(v:any):CoupangProductIdentity{
    const text=(x:any,max:number)=>{if(typeof x!=='string'||x.length>max||/[\x00-\x1f]/.test(x))throw Error('쿠팡 브랜드·식별코드 형식을 확인하세요.');return x.trim()}
    if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['brand_mode','brand_id','brand_name','confirmed','identifiers'].includes(k))||!['unconfirmed','named','unbranded'].includes(v.brand_mode)||typeof v.confirmed!=='boolean'||!Array.isArray(v.identifiers)||v.identifiers.length>100)throw Error('쿠팡 브랜드·식별코드 설정을 확인하세요.')
    const brand_id=text(v.brand_id,100);if(brand_id&&!/^[A-Za-z0-9-]+$/.test(brand_id))throw Error('쿠팡 공식 브랜드 ID를 확인하세요.')
    const identifiers=v.identifiers.map((r:any)=>{if(!r||typeof r!=='object'||Object.keys(r).some(k=>!['variant_id','gtin','mpn'].includes(k)))throw Error('SKU별 식별코드를 확인하세요.');const gtin=text(r.gtin,14),variant_id=text(r.variant_id,100),mpn=text(r.mpn,100);if(!variant_id||gtin&&!validGtin(gtin))throw Error('GTIN은 원본의 8·12·13·14자리 숫자와 검증 숫자를 확인하세요.');return{variant_id,gtin,mpn}})
    if(new Set(identifiers.map((r:any)=>r.variant_id)).size!==identifiers.length)throw Error('같은 SKU의 식별코드 행이 중복됩니다.')
    return{brand_mode:v.brand_mode,brand_id,brand_name:text(v.brand_name,160),confirmed:v.confirmed,identifiers}
}
export function coupangIdentityIssues(product:CommerceProduct,value?:CoupangProductIdentity,brand?:CoupangBrand){
    if(!value)return['쿠팡 브랜드·식별코드 설정 확인 필요'];const c=validatedCoupangIdentity(value),issues:string[]=[]
    if(!c.confirmed)issues.push('실제 상품과 브랜드·식별코드 일치 확인 필요')
    if(c.identifiers.some(i=>!product.variants.some(v=>v.id===i.variant_id)))issues.push('상품에 없는 옵션의 쿠팡 식별코드가 있습니다.')
    if(c.brand_mode==='unconfirmed')issues.push('쿠팡 브랜드 유무 확인 필요')
    if(c.brand_mode==='unbranded'){if(product.brand&&product.brand.toUpperCase()!=='GENERIC')issues.push('원장에 브랜드가 있습니다. 무브랜드로 바꾸지 말고 실제 브랜드를 조회하세요.');if(c.brand_id||c.brand_name)issues.push('무브랜드 설정에는 다른 브랜드 ID·이름을 넣지 마세요.')}
    if(c.brand_mode==='named'){
        if(!product.brand)issues.push('상품원장의 실제 브랜드 입력 필요')
        if(!c.brand_id||!c.brand_name)issues.push('쿠팡 공식 브랜드 조회·선택 필요')
        if(brand){if(brand.brandId!==c.brand_id||brand.brandName!==c.brand_name)issues.push('쿠팡 공식 브랜드 조회 결과가 선택 값과 다릅니다.');if(brand.isUIDRequired){if(!brand.allowedUIDTypes.some(t=>['GTIN','MPN'].includes(t)))issues.push('브랜드 필수 식별코드 정책을 확인할 수 없습니다.');for(const v of product.variants){const row=c.identifiers.find(r=>r.variant_id===v.id);if(!row||!brand.allowedUIDTypes.some(t=>t==='GTIN'?!!row.gtin:t==='MPN'?!!row.mpn:false))issues.push(v.sku+': 이 브랜드에 허용된 GTIN 또는 MPN 입력 필요')}}}
    }
    return issues
}
export function coupangItemAttributes(v:CommerceVariant,c:{option_names:Record<string,string>;coupang?:CoupangProductIdentity}){
    const attrs:{attributeTypeName:string;attributeValueName:string;exposed?:string}[]=v.options.map(o=>({attributeTypeName:c.option_names[o.name],attributeValueName:o.value})),uid=c.coupang?.identifiers.find(i=>i.variant_id===v.id)
    if(attrs.some(a=>Object.values(COUPANG_UID_NAMES).includes(a.attributeTypeName as any)))throw Error('GTIN·MPN은 판매 옵션명이 아니라 SKU별 식별코드 칸에 입력하세요.')
    if(uid?.gtin)attrs.push({attributeTypeName:COUPANG_UID_NAMES.GTIN,attributeValueName:uid.gtin,exposed:'NONE'})
    if(uid?.mpn)attrs.push({attributeTypeName:COUPANG_UID_NAMES.MPN,attributeValueName:uid.mpn,exposed:'NONE'})
    if(new Set(attrs.map(a=>a.attributeTypeName)).size!==attrs.length)throw Error('쿠팡 속성명이 중복됩니다.');return attrs
}

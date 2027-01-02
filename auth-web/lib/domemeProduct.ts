import type { CommerceProduct, CommerceFact } from './commerceCatalog'
import type { DomeSource } from './domemeClient'

export const DOME='domeme_official_api'
export const domeUrl=(no:string)=>'https://domeme.domeggook.com/s/'+no
export function domeNumber(value:string){
    const u=new URL(value)
    if(!['domeme.domeggook.com','supply.domeggook.com','domeme.com','www.domeme.com'].includes(u.hostname))return ''
    const no=u.pathname.match(/^\/(?:s\/)?([1-9]\d{0,13})\/?$/)?.[1]||u.searchParams.get('itemNo')||u.searchParams.get('no')
    if(!no||!(/^[1-9]\d{0,13}$/.test(no)))throw Error('도매매 상품 상세 주소에서 상품번호를 확인하세요.')
    return no
}
const fact=(field:string,value:string):CommerceFact=>({id:field,field,value,source:DOME})
export const domeValue=(product:CommerceProduct,field:string)=>product.facts.find(f=>f.source===DOME&&f.field===field)?.value
export function domeTerms(p:DomeSource,safety:number){
    return [fact('source_dome_seller',p.seller),fact('source_dome_modified',p.modified),fact('source_dome_min',String(p.minimum)),fact('source_dome_unit',String(p.unit)),fact('source_dome_safety',String(safety)),fact('source_dome_license',p.licensed?'yes':'no'),
      fact('source_dome_costs',JSON.stringify(p.options.map(o=>o.cost)))]
}
export function domeCatalog(p:DomeSource,safety=2){
    if(p.inactive||!p.options.length||!p.options.some(o=>o.visible)||p.options.length>100)throw Error('공급 중인 1~100개 옵션의 도매매 상품만 수집할 수 있습니다.')
    const now=new Date().toISOString()
    const variants=p.options.map(o=>({id:'dm-'+o.code,sku:'DM-'+p.no+'-'+o.code,options:o.code==='BASE'?[]:[{name:'option',value:o.name}],price:null,currency:null,stock:Math.max(0,o.stock-safety),source_inventory:{source_id:o.code,adapter:DOME,stock:o.stock,availability:o.stock?'in_stock':'out_of_stock',captured_at:now}}))
    const images=p.licensed&&p.image?[p.image]:[]
    return {source:{final_url:domeUrl(p.no),acquisition:DOME,fetched_at:now,modified:p.modified,inventory:JSON.stringify(variants.map(v=>[v.id,v.source_inventory.stock])),costs:JSON.stringify(p.options.map(o=>o.cost))},product:{name:p.title,images,evidence:[...domeTerms(p,safety),...(p.facts?[fact('description',p.facts)]:[])]},variant_catalog:{variants,complete:true,adapter:DOME,photos:[],issues:images.length?[]:['도매매 이미지 허용 여부와 대표 사진을 확인하세요.']}}
}
export function domeCosts(product:CommerceProduct):number[]{
    try {const values=JSON.parse(domeValue(product,'source_dome_costs')||'[]')
    return Array.isArray(values)&&values.length===product.variants.length&&values.every(x=>Number.isSafeInteger(x)&&x>0)?values:[]}catch{return []}
}
export function domeIssues(product:CommerceProduct,desired?:{price:number;stock:number}[]){
    if(!product.external_id?.startsWith('domeme-')&&!product.variants.some(v=>v.source_inventory?.adapter===DOME))return []
    const hold=domeValue(product,'source_dome_hold')
    if(hold)return [hold]
    const issues:string[]=[],costs=domeCosts(product),safety=Number(domeValue(product,'source_dome_safety')),min=Number(domeValue(product,'source_dome_min'))
    if(!costs.length||!Number.isSafeInteger(safety)||safety<0||!Number.isSafeInteger(min))issues.push('도매매 공급 조건 확인 필요')
    if(domeValue(product,'source_dome_unit')!=='1')issues.push('도매매 묶음 구매단위 별도 검토 필요')
    if(domeValue(product,'source_dome_license')!=='yes')issues.push('도매매 이미지 권한 확인 필요')
    product.variants.forEach((v,i)=>{
        const info=v.source_inventory,qty=desired?.[i]?.stock??v.stock,price=desired?.[i]?.price??Number(v.price)
        if(!info||info.adapter!==DOME||info.stock===null||qty===null||qty>Math.max(0,info.stock-safety))issues.push(v.sku+' · 도매매 가용 재고 확인 필요')
        if(price<min||price<=costs[i])issues.push(v.sku+' · 공급가와 최저 판매가 확인 필요')
    })
    return issues
}
export function holdDome(old:CommerceProduct,reason:string):CommerceProduct{
    return {...old,facts:[...old.facts.filter(f=>f.field!=='source_dome_hold'),fact('source_dome_hold',reason)]}
}
export function refreshDome(old:CommerceProduct,p:DomeSource,safety:number):CommerceProduct{
    if(old.external_id!=='domeme-'+p.no||domeValue(old,'source_dome_seller')!==p.seller)throw Error('판매자·상품번호 불일치')
    if(p.modified<(domeValue(old,'source_dome_modified')||''))return holdDome(old,'도매매 이전 응답 · 재조회 필요')
    if(p.inactive)return holdDome({...old,variants:old.variants.map(v=>({...v,stock:0,source_inventory:v.source_inventory?{...v.source_inventory,stock:0,availability:'out_of_stock'}:undefined}))},'도매매 공급 중단 · 마켓 판매 중지 확인 필요')
    const options=old.variants.map(v=>p.options.find(o=>o.code===v.source_inventory?.source_id))
    if(options.length!==p.options.length||new Set(options).size!==options.length||options.some((o,i)=>!o||old.variants[i].id!=='dm-'+o.code||old.variants[i].source_inventory?.adapter!==DOME||(o.code==='BASE'?old.variants[i].options.length:old.variants[i].options[0]?.value!==o.name)))return holdDome(old,'도매매 옵션 변경 · 상품 대조 필요')
    const ordered={...p,options:options.map(o=>o!)}
    const before=Number(domeValue(old,'source_dome_safety'))
    const variants=old.variants.map((v,i)=>{
        const info=v.source_inventory!,raw=ordered.options[i].stock
        const available=Math.max(0,raw-safety),prior=Math.max(0,(info.stock??0)-before)
        // Preserve a seller's lower allocation and never change the retail price.
        const stock=v.stock===prior?available:Math.min(v.stock??0,available)
        return {...v,stock,source_inventory:raw===info.stock?info:{...info,stock:raw,availability:raw?'in_stock' as const:'out_of_stock' as const,captured_at:new Date().toISOString()}}
    })
    const facts=[...old.facts.filter(f=>!(f.source===DOME&&f.field.startsWith('source_dome_'))),...domeTerms(ordered,safety)]
    return {...old,facts,variants}
}

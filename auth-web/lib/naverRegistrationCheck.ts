import {load} from 'cheerio'
import {naverInventory} from './domesticInventory'
import type {CommerceProduct} from './commerceCatalog'
function detail(html:string){const $=load(html||'');return{text:$.text().replace(/\s+/g,' ').trim(),images:$('img').map((_,e)=>$(e).attr('src')||'').get()}}
export function naverRegistrationExpected(payload:any){const p=payload.originProduct;return{contract:'naver_registration_check/v1',name:p.name,category:p.leafCategoryId,detail:detail(p.detailContent),images:p.images,base_price:p.salePrice,total_stock:p.stockQuantity,delivery:p.deliveryInfo,attribute:{...(p.detailAttribute.customsTaxType?{customsTaxType:p.detailAttribute.customsTaxType,certificationTargetExcludeContent:p.detailAttribute.certificationTargetExcludeContent}:{}),afterServiceInfo:p.detailAttribute.afterServiceInfo,originAreaInfo:p.detailAttribute.originAreaInfo,naverShoppingSearchInfo:p.detailAttribute.naverShoppingSearchInfo,productInfoProvidedNotice:p.detailAttribute.productInfoProvidedNotice},option_names:p.detailAttribute.optionInfo?.optionCombinationGroupNames||{},channel:payload.smartstoreChannelProduct}}
function subset(actual:any,expected:any):boolean{return expected===null||typeof expected!=='object'?actual===expected:Object.entries(expected).every(([k,v])=>subset(actual?.[k],v))}
export function naverRegistrationCheck(raw:any,expected:any,product:CommerceProduct,external:string){
    const issues:string[]=[],p=raw.originProduct||raw,d=detail(p.detailContent),at=new Date().toISOString()
    if(expected?.contract!=='naver_registration_check/v1')return{complete:false,issues:['등록 당시 검증 자료가 없습니다.'],checked_at:at}
    if(p.name!==expected.name||String(p.leafCategoryId)!==String(expected.category))issues.push('상품명·카테고리 불일치')
    if(d.text!==expected.detail.text)issues.push('상세페이지 설명·사양·옵션 사진 안내 불일치')
    if(JSON.stringify(d.images)!==JSON.stringify(expected.detail.images))issues.push('상세페이지 이미지 누락·순서·주소 불일치')
    if(p.images?.representativeImage?.url!==expected.images?.representativeImage?.url||JSON.stringify((p.images?.optionalImages||[]).map((a:any)=>a.url))!==JSON.stringify((expected.images?.optionalImages||[]).map((a:any)=>a.url)))issues.push('대표·추가 이미지 불일치')
    if(!subset(p.deliveryInfo,expected.delivery))issues.push('배송비·택배사·출고지·반품 설정 불일치')
    if(!subset(p.detailAttribute,expected.attribute))issues.push('상품 고시·원산지·제조사·A/S 불일치')
    if(!subset(p.detailAttribute?.optionInfo?.optionCombinationGroupNames||{},expected.option_names))issues.push('옵션 표시명 불일치')
    try{const v=naverInventory(raw,external,product);if(v.base_price!==expected.base_price||p.stockQuantity!==expected.total_stock||v.rows.some(r=>{const wanted=product.variants.find(v=>v.id===r.variant_id);return !wanted||r.stock!==wanted.stock||r.price!==Number(wanted.price)||r.usable===false}))issues.push('판매가·옵션가·옵션별/전체 재고·사용 여부 불일치')}catch{issues.push('옵션 조합·SKU·식별번호 불일치')}
    if(!subset(raw.smartstoreChannelProduct,expected.channel))issues.push('스토어 노출·네이버쇼핑 등록 설정 불일치')
    return{complete:issues.length===0,issues,checked_at:at,detail_image_count:d.images.length,expected_image_count:expected.detail.images.length,sku_count:product.variants.length}
}

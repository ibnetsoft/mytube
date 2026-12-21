import {emptyDomesticListing,validatedDomesticListing,SHIPPING_FIELDS,type DomesticListing,type DomesticMarket} from './domesticMarketCatalog'
export type ShippingTemplate={contract:'commerce_shipping_template/v1';market:DomesticMarket;as_phone:string;as_description:string;shipping:Record<string,string>}
export function shippingTemplate(config:DomesticListing):ShippingTemplate{const c=validatedDomesticListing(config);return{contract:'commerce_shipping_template/v1',market:c.market,as_phone:c.as_phone,as_description:c.as_description,shipping:{...c.shipping}}}
export function applyShippingTemplate(config:DomesticListing,template:ShippingTemplate){
    if(!template||template.contract!=='commerce_shipping_template/v1'||Object.keys(template).some(k=>!['contract','market','as_phone','as_description','shipping'].includes(k))||template.market!==config.market)throw Error('같은 마켓의 배송·A/S 템플릿을 선택하세요.')
    const t=validatedDomesticListing({...emptyDomesticListing(template.market),as_phone:template.as_phone,as_description:template.as_description,shipping:template.shipping}),next=structuredClone(validatedDomesticListing(config)),changes:{field:string;label:string;before:string;after:string}[]=[]
    for(const key of ['as_phone','as_description'] as const)if(!next[key]&&t[key]){changes.push({field:key,label:key==='as_phone'?'A/S 연락처':'A/S 안내',before:next[key],after:t[key]});next[key]=t[key]}
    for(const f of SHIPPING_FIELDS[config.market])if(!next.shipping[f.key]&&t.shipping[f.key]){changes.push({field:'shipping.'+f.key,label:f.label,before:next.shipping[f.key]||'',after:t.shipping[f.key]});next.shipping[f.key]=t.shipping[f.key]}
    return{config:next,changes}
}
export function marketFailureHelp(code:string){
    if(code==='registration_readback_mismatch')return{title:'상세페이지·옵션 저장 결과 불일치',action:'같은 상품번호의 상세 이미지·고시·옵션·가격·재고·배송 설정을 등록 원본과 대조하세요. 새 판매글을 만들지 마세요.',retry:false}
    if(/^http_(401|403)$|authentication|account_changed|account_missing/.test(code))return{title:'판매자 연결 확인',action:'해당 마켓 API 인증·권한·허용 IP를 확인하고 연결을 다시 검증하세요.',retry:false}
    if(/create_result_unknown|missing_product_id|needs_reconcile/.test(code))return{title:'실제 등록 결과 대조',action:'판매자센터에서 기존 상품번호를 확인해 원래 요청에 연결하세요. 신규 등록을 반복하지 마세요.',retry:false}
    if(/brand|uid|identifier/.test(code))return{title:'쿠팡 브랜드·식별코드 보완',action:'공식 브랜드를 조회하고 해당 SKU의 실제 GTIN/MPN·필수 유형을 확인하세요.',retry:false}
    if(/category|attribute|notice/.test(code))return{title:'카테고리·필수 항목 보완',action:'공식 카테고리와 고시·옵션 속성을 조회해 실제 값으로 보완하세요.',retry:false}
    if(/source_hash|source_photo|image_|photo_/.test(code))return{title:'상품 원본 사진 확인',action:'등록 당시 옵션과 사진 원본·해시를 확인하고 바뀐 사진은 새 원본으로 저장하세요.',retry:false}
    if(/existing_listing|identity|sku|duplicate|product_changed/.test(code))return{title:'기존 상품·버전 대조',action:'원장 버전·기존 마켓 상품번호·SKU를 대조하세요. 기존 판매글은 동기화 경로를 이용하세요.',retry:false}
    if(/connection_or_timeout|http_(429|500|502|503|504)/.test(code))return{title:'마켓 응답 확인',action:'저장된 요청 상태와 재시도 시각을 확인하세요. 전송 결과가 불확실하면 먼저 실제 상품을 조회하세요.',retry:false}
    return{title:'설정·결과 확인',action:'상품의 마켓 설정과 누락 항목을 확인하세요. 등록 번호가 있으면 기존 결과를 조회하세요.',retry:false}
}

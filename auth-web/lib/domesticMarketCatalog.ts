import {commercePublicUrl,type CommerceProduct} from './commerceCatalog'

export const DOMESTIC_MARKETS={
    naver:{name:'네이버 스마트스토어',seller:'https://sell.smartstore.naver.com/',docs:'https://apicenter.commerce.naver.com/docs/commerce-api/current/create-product-product',transport:'native',note:'커머스API 애플리케이션과 판매자 권한이 필요합니다.'},
    gmarket:{name:'G마켓',seller:'https://www.esmplus.com/',docs:'https://www.esmplus.com/',transport:'approval_required',note:'ESM 직접 연동 승인과 제공받은 상품 API 명세가 필요합니다.'},
    elevenst:{name:'11번가',seller:'https://soffice.11st.co.kr/',docs:'https://openapi.11st.co.kr/openapi/OpenApiFrontMain.tmall',transport:'spec_required',note:'셀러 API 승인·허용 IP와 현행 상품등록 XML 명세 확인이 필요합니다.'},
    coupang:{name:'쿠팡',seller:'https://wing.coupang.com/',docs:'https://developers.coupang.com/ko/api/products/product-creation',transport:'native',note:'Wing 판매자 코드와 OPEN API 접근 키·허용 IP가 필요합니다.'},
} as const
export type DomesticMarket=keyof typeof DOMESTIC_MARKETS
export function domesticMarket(value:unknown):DomesticMarket{if(typeof value!=='string'||!Object.hasOwn(DOMESTIC_MARKETS,value))throw Error('국내 판매 마켓을 선택하세요.');return value as DomesticMarket}
export const ACCOUNT_FIELDS:Record<DomesticMarket,{key:string;label:string;secret?:boolean}[]>={
    naver:[{key:'client_id',label:'애플리케이션 ID'},{key:'client_secret',label:'애플리케이션 시크릿',secret:true}],
    coupang:[{key:'vendor_id',label:'판매자 코드(Vendor ID)'},{key:'vendor_user_id',label:'Wing 아이디'},{key:'access_key',label:'Access Key',secret:true},{key:'secret_key',label:'Secret Key',secret:true}],
    elevenst:[{key:'seller_id',label:'판매자 아이디'},{key:'api_key',label:'셀러 API 키',secret:true}],
    gmarket:[{key:'master_id',label:'ESM 마스터 ID'},{key:'seller_id',label:'G마켓 판매자 ID'},{key:'api_key',label:'승인받은 API 키',secret:true}],
}
export const SHIPPING_FIELDS:Record<DomesticMarket,{key:string;label:string;numeric?:boolean}[]>={
    naver:[{key:'deliveryCompany',label:'택배사 코드'},{key:'outboundLocationId',label:'출고지 주소록 ID',numeric:true},{key:'returnLocationId',label:'반품지 주소록 ID',numeric:true},{key:'deliveryFee',label:'기본 배송비(원)',numeric:true},{key:'returnDeliveryFee',label:'반품 배송비(원)',numeric:true},{key:'exchangeDeliveryFee',label:'교환 배송비(원)',numeric:true}],
    coupang:[{key:'deliveryCompanyCode',label:'택배사 코드'},{key:'outboundShippingPlaceCode',label:'출고지 코드'},{key:'returnCenterCode',label:'반품지 코드'},{key:'returnChargeName',label:'반품지 이름'},{key:'companyContactNumber',label:'반품 연락처'},{key:'returnZipCode',label:'반품 우편번호'},{key:'returnAddress',label:'반품 주소'},{key:'returnAddressDetail',label:'반품 상세 주소'},{key:'deliveryCharge',label:'기본 배송비(원)',numeric:true},{key:'deliveryChargeOnReturn',label:'초도 반품비(원)',numeric:true},{key:'returnCharge',label:'반품 배송비(원)',numeric:true},{key:'outboundShippingTimeDay',label:'출고 소요일',numeric:true}],
    elevenst:[{key:'addrSeq',label:'출고지 코드'},{key:'rtngExchAddrSeq',label:'반품지 코드'},{key:'dlvCst',label:'배송비(원)',numeric:true}],
    gmarket:[{key:'shippingTemplateId',label:'ESM 출하지 템플릿 ID'},{key:'dispatchTemplateId',label:'G마켓 발송타입 템플릿 ID'},{key:'returnTemplateId',label:'반품지 템플릿 ID'}],
}
export type DomesticListing={contract:'domestic_listing/v1';market:DomesticMarket;title:string;category_id:string;manufacturer:string;origin:string;as_phone:string;as_description:string;notice_type:string;notices:{name:string;value:string}[];shipping:Record<string,string>;option_names:Record<string,string>;certification_required:boolean|null;sale_policy_confirmed:boolean}
const text=(v:any,max:number)=>{if(typeof v!=='string'||v.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v))throw Error('판매글 입력 길이와 형식을 확인하세요.');return v.trim()}
export function emptyDomesticListing(market:DomesticMarket,title=''):DomesticListing{return{contract:'domestic_listing/v1',market,title,category_id:'',manufacturer:'',origin:'',as_phone:'',as_description:'',notice_type:market==='naver'?'WEAR':'',notices:[],shipping:{},option_names:{},certification_required:null,sale_policy_confirmed:false}}
export function validatedDomesticListing(value:any):DomesticListing{
    if(!value||typeof value!=='object'||Array.isArray(value)||value.contract!=='domestic_listing/v1'||typeof value.sale_policy_confirmed!=='boolean'||Object.keys(value).some(k=>!['contract','market','title','category_id','manufacturer','origin','as_phone','as_description','notice_type','notices','shipping','option_names','certification_required','sale_policy_confirmed'].includes(k)))throw Error('국내 판매글 설정을 확인하세요.')
    const market=domesticMarket(value.market),map=(v:any,keys?:string[])=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length>32)throw Error('마켓 매핑을 확인하세요.');return Object.fromEntries(Object.entries(v).map(([k,x])=>{if(keys&&!keys.includes(k))throw Error('지원하는 배송 항목만 입력하세요.');return[text(k,100),text(x,500)]}))}
    if(!Array.isArray(value.notices)||value.notices.length>48||value.certification_required!==null&&typeof value.certification_required!=='boolean')throw Error('상품 고시·인증 정보를 확인하세요.')
    const notices=value.notices.map((n:any)=>{if(!n||Object.keys(n).some(k=>!['name','value'].includes(k)))throw Error('상품 고시 입력을 확인하세요.');return{name:text(n.name,100),value:text(n.value,1000)}})
    if(new Set(notices.map((n:any)=>n.name)).size!==notices.length)throw Error('중복된 상품 고시 항목입니다.')
    const category_id=text(value.category_id,40);if(category_id&&!/^\d+$/.test(category_id))throw Error('마켓 카테고리 번호를 확인하세요.')
    return{contract:'domestic_listing/v1',market,title:text(value.title,100),category_id,manufacturer:text(value.manufacturer,160),origin:text(value.origin,160),as_phone:text(value.as_phone,40),as_description:text(value.as_description,1000),notice_type:text(value.notice_type,100),notices,shipping:map(value.shipping,SHIPPING_FIELDS[market].map(f=>f.key)),option_names:map(value.option_names),certification_required:value.certification_required,sale_policy_confirmed:value.sale_policy_confirmed}
}
export function domesticListingIssues(product:CommerceProduct,config:DomesticListing){
    const errors:string[]=[],required=(v:any,label:string)=>{if(v==null||v==='')errors.push(label+' 입력 필요')}
    required(config.title,'판매 상품명');required(config.category_id,'마켓 카테고리');required(config.manufacturer,'제조자');required(config.origin,'원산지');required(config.as_phone,'A/S 연락처');required(config.as_description,'A/S 안내');required(config.notice_type,'상품 고시 유형')
    if(!config.sale_policy_confirmed)errors.push('새상품·일반 과세·국내 직접배송 판매 조건 확인 필요')
    if(!product.description)errors.push('상품 상세 설명 입력 필요');if(!product.assets.length)errors.push('원본 상품 사진 필요')
    for(const f of SHIPPING_FIELDS[config.market]){required(config.shipping[f.key],f.label);if(f.numeric&&config.shipping[f.key]&&!/^\d{1,12}$/.test(config.shipping[f.key]))errors.push(f.label+'는 0 이상의 정수여야 합니다.')}
    for(const v of product.variants){if(v.currency!=='KRW'||!v.price||!/^\d{1,10}$/.test(v.price)||Number(v.price)<=0)errors.push(v.sku+': 원화 판매가 필요');if(v.stock==null)errors.push(v.sku+': 판매 재고 필요');if(!product.assets.some(a=>a.variant_ids.includes(v.id)))errors.push(v.sku+': 해당 옵션 원본 사진 필요');for(const o of v.options)required(config.option_names[o.name],o.name+'의 마켓 옵션명')}
    if(config.certification_required===null)errors.push('인증 대상 여부 확인 필요');if(config.certification_required===true)errors.push('인증 대상 상품은 해당 마켓의 인증 제출 연동이 필요합니다.')
    if(!config.notices.length||config.notices.some(n=>!n.name||!n.value))errors.push('상품군별 고시 항목·실제 값 필요')
    if(config.market==='naver'){
        if(product.assets.length>10)errors.push('네이버 등록용 사진은 상세 사진을 포함해 최대 10장으로 선택하세요.')
        if(config.notice_type!=='WEAR')errors.push('현재 네이버 자동 변환은 의류(WEAR) 고시만 지원합니다. 다른 상품군 고시 매핑 필요')
        const names=['material','color','size','manufacturer','caution','packDateText','warrantyPolicy','afterServiceDirector'];for(const n of names)if(!config.notices.some(v=>v.name===n&&v.value))errors.push('네이버 의류 고시 '+n+' 필요')
        if(product.variants.some(v=>v.options.length>3))errors.push('네이버 조합 옵션은 최대 3개 옵션축으로 구성하세요.')
        const axes=product.variants[0]?.options.map(o=>o.name)||[];if(product.variants.some(v=>v.options.map(o=>o.name).join('|')!==axes.join('|')))errors.push('모든 SKU의 옵션명·순서를 통일하세요.')
    }
    if(config.market==='gmarket'||config.market==='elevenst')errors.push(DOMESTIC_MARKETS[config.market].note)
    return[...new Set(errors)]
}
export function domesticDetailHtml(product:CommerceProduct){const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));return '<section><h2>'+escape(product.name)+'</h2><p>'+escape(product.description).replace(/\r?\n/g,'<br>')+'</p>'+product.assets.map(a=>'<img src="'+escape(commercePublicUrl(a.url))+'" alt="'+escape(a.role)+'">').join('')+'</section>'}

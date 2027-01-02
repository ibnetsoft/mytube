import {domeIssues} from './domemeProduct'
import {commercePublicUrl,type CommerceProduct} from './commerceCatalog'
import {validatedCoupangIdentity,coupangIdentityIssues,type CoupangProductIdentity} from './coupangProductIdentity'

export const DOMESTIC_MARKETS={
    naver:{name:'네이버 스마트스토어',seller:'https://sell.smartstore.naver.com/',docs:'https://apicenter.commerce.naver.com/docs/commerce-api/current/create-product-product',transport:'native',note:'커머스API 애플리케이션과 판매자 권한이 필요합니다.'},
    gmarket:{name:'G마켓',seller:'https://www.esmplus.com/',docs:'https://www.esmplus.com/',transport:'approval_required',note:'ESM 직접 연동 승인과 제공받은 상품 API 명세가 필요합니다.'},
    elevenst:{name:'11번가',seller:'https://soffice.11st.co.kr/',docs:'https://openapi.11st.co.kr/openapi/OpenApiFrontMain.tmall',transport:'spec_required',note:'셀러 API 승인·허용 IP와 현행 상품등록 XML 명세 확인이 필요합니다.'},
    coupang:{name:'쿠팡',seller:'https://wing.coupang.com/',docs:'https://developers.coupang.com/ko/api/products/product-creation',transport:'native',note:'Wing 판매자 코드와 OPEN API 접근 키·허용 IP가 필요합니다.'},
} as const
export type DomesticMarket=keyof typeof DOMESTIC_MARKETS
export const DOMESTIC_ACCOUNT_SETUP:Partial<Record<DomesticMarket,{url:string;steps:string[]}>>={
    naver:{url:'https://notice.naver.com/notices/cac/16929',steps:[
        '스마트스토어 판매자 계정을 준비하고 해당 스토어의 통합 매니저로 커머스API센터에 로그인하세요.',
        '애플리케이션 → 내스토어 애플리케이션에서 실제 스토어를 선택해 앱을 등록하고 상품·카테고리·주소록 조회에 필요한 API를 선택하세요.',
        '앱의 API 호출 IP에는 실제 등록 서버의 출구 IP를 등록하세요. AIR 웹주소의 DNS IP나 다른 업체의 예시 IP를 사용하지 마세요.',
        '발급된 애플리케이션 ID·시크릿을 아래에 저장한 뒤 API 인증 확인을 실행하세요. 판매글 게시에는 실제 상품·가격·재고·고시·배송 설정이 추가로 필요합니다.',
    ]},
    coupang:{url:'https://developers-v1.coupangcorp.com/hc/ko/articles/20288952179993-OpenAPI-Key-%EB%B0%9C%EA%B8%89%EB%B0%9B%EA%B8%B0',steps:[
        'Wing 판매자 등록과 사업자 인증을 완료하세요. 일반 구매회원 계정으로는 OPEN API 키를 발급받을 수 없습니다.',
        'Wing → 판매자정보 또는 추가판매정보 → OPEN API에서 키를 발급하세요. 자체개발 입력 시 실제 운영 업체명·서비스 URL·등록 서버의 출구 IP를 사용하세요.',
        '판매자 코드(Vendor ID)·Wing 아이디·Access Key·Secret Key를 아래에 저장하고 API 인증 확인을 실행하세요. 최초 접근 권한 반영에는 24시간 이상 걸릴 수 있습니다.',
        '출고지·반품지를 판매자센터에 등록한 뒤 실제 코드와 배송비를 판매글 설정에 연결하세요. 별도 테스트 환경이 없어 등록 요청은 실제 운영 마켓으로 전송됩니다.',
    ]},
}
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
export const JP_TAX={INCLUDED:'관부가세 포함',EXCLUDED:'관부가세 미포함',NOT_APPLICABLE:'부과 대상 아님'}
export const ETC_NAMES:Record<string,string>={itemName:'품명',modelName:'모델명',manufacturer:'제조자',customerServicePhoneNumber:'소비자 상담 전화번호'}
export type DomesticListing={contract:'domestic_listing/v1';market:DomesticMarket;title:string;category_id:string;manufacturer:string;origin:string;as_phone:string;as_description:string;notice_type:string;notices:{name:string;value:string}[];shipping:Record<string,string>;option_names:Record<string,string>;certification_required:boolean|null;sale_policy_confirmed:boolean;purchase_tax?:keyof typeof JP_TAX;coupang?:CoupangProductIdentity}
const text=(v:any,max:number)=>{if(typeof v!=='string'||v.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v))throw Error('판매글 입력 길이와 형식을 확인하세요.');return v.trim()}
export function emptyDomesticListing(market:DomesticMarket,title=''):DomesticListing{return{contract:'domestic_listing/v1',market,title,category_id:'',manufacturer:'',origin:'',as_phone:'',as_description:'',notice_type:market==='naver'?'WEAR':'',notices:[],shipping:{},option_names:{},certification_required:null,sale_policy_confirmed:false}}
export function validatedDomesticListing(value:any):DomesticListing{
    if(!value||typeof value!=='object'||Array.isArray(value)||value.contract!=='domestic_listing/v1'||typeof value.sale_policy_confirmed!=='boolean'||Object.keys(value).some(k=>!['contract','market','title','category_id','manufacturer','origin','as_phone','as_description','notice_type','notices','shipping','option_names','certification_required','sale_policy_confirmed','purchase_tax','coupang'].includes(k)))throw Error('국내 판매글 설정을 확인하세요.')
    const market=domesticMarket(value.market),map=(v:any,keys?:string[])=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length>32)throw Error('마켓 매핑을 확인하세요.');return Object.fromEntries(Object.entries(v).map(([k,x])=>{if(keys&&!keys.includes(k))throw Error('지원하는 배송 항목만 입력하세요.');return[text(k,100),text(x,500)]}))}
    if(!Array.isArray(value.notices)||value.notices.length>48||value.certification_required!==null&&typeof value.certification_required!=='boolean')throw Error('상품 고시·인증 정보를 확인하세요.')
    const notices=value.notices.map((n:any)=>{if(!n||Object.keys(n).some(k=>!['name','value'].includes(k)))throw Error('상품 고시 입력을 확인하세요.');return{name:text(n.name,100),value:text(n.value,1000)}})
    if(new Set(notices.map((n:any)=>n.name)).size!==notices.length)throw Error('중복된 상품 고시 항목입니다.')
    const category_id=text(value.category_id,40);if(category_id&&!/^\d+$/.test(category_id))throw Error('마켓 카테고리 번호를 확인하세요.')
    if(value.purchase_tax!==undefined&&(market!=='naver'||typeof value.purchase_tax!=='string'||!Object.hasOwn(JP_TAX,value.purchase_tax)))throw Error('네이버 해외구매대행 관부가세 설정을 확인하세요.')
    if(value.coupang!==undefined&&market!=='coupang')throw Error('쿠팡 식별코드는 쿠팡 판매글에만 설정하세요.')
    return{contract:'domestic_listing/v1',market,title:text(value.title,100),category_id,manufacturer:text(value.manufacturer,160),origin:text(value.origin,160),as_phone:text(value.as_phone,40),as_description:text(value.as_description,1000),notice_type:text(value.notice_type,100),notices,shipping:map(value.shipping,SHIPPING_FIELDS[market].map(f=>f.key)),option_names:map(value.option_names),certification_required:value.certification_required,sale_policy_confirmed:value.sale_policy_confirmed,...(value.purchase_tax?{purchase_tax:value.purchase_tax}:{}),...(value.coupang!==undefined?{coupang:validatedCoupangIdentity(value.coupang)}:{})}
}
export function domesticListingIssues(product:CommerceProduct,config:DomesticListing){
    const errors:string[]=[],required=(v:any,label:string)=>{if(v==null||v==='')errors.push(label+' 입력 필요')}
    required(config.title,'판매 상품명');required(config.category_id,'마켓 카테고리');required(config.manufacturer,'제조자');required(config.origin,'원산지');required(config.as_phone,'A/S 연락처');required(config.as_description,'A/S 안내');required(config.notice_type,'상품 고시 유형')
    errors.push(...domeIssues(product))
    if(!config.sale_policy_confirmed)errors.push(config.purchase_tax?'해외구매대행·해외 출고지·KC 면제 요건 확인 필요':'새상품·일반 과세·국내 직접배송 판매 조건 확인 필요')
    if(product.external_id?.startsWith('amazon-jp-')||product.facts.some(f=>f.field==='source_jp_review')){
        if(config.market!=='naver')errors.push('일본 아마존 수집 상품은 네이버 전용입니다.')
        if(!config.purchase_tax)errors.push('일본 아마존 구매대행 관부가세 설정 필요')
        if(!product.facts.some(f=>f.field==='source_jp_review'&&f.value==='confirmed'&&f.source==='seller_confirmed'))errors.push('일본 아마존 판매 권한과 단일 상품 확인 필요')
    }
    if(!product.description)errors.push('상품 상세 설명 입력 필요');if(!product.assets.length)errors.push('원본 상품 사진 필요')
    if(product.facts.some(f=>f.field==='source_options_status'&&f.value!=='complete'))errors.push('원본 상품의 전체 SKU·옵션 목록을 확인해야 합니다. 공개되지 않은 옵션을 단일 상품으로 등록하지 않습니다.')
    if(product.facts.some(f=>f.field==='reference_url'&&/\.1688\.com\/offer\//i.test(f.value))){
        if(!product.facts.some(f=>f.field==='source_options_status'&&f.value==='complete'&&f.source==='ali1688_official_api')||product.variants.some(v=>v.source_inventory?.adapter!=='ali1688_official_api'))errors.push('1688 공식 API의 전체 SKU·원본 재고 확인 필요')
        if(!product.facts.some(f=>f.field==='source_purchase_status'&&f.value==='ready'&&f.source==='ali1688_official_api'))errors.push('1688 최소 주문 수량·구매 방식·SKU 원가 확인 필요')
        const allocation=product.facts.find(f=>f.field==='source_domestic_allocation'&&f.source==='seller_confirmed')
        if(!allocation||!/^\d{1,5}$/.test(allocation.value)||product.variants.some(v=>v.stock!==null&&v.stock>Number(allocation.value)))errors.push('1688 공급처 재고와 별도로 실제 국내 판매 할당 수량 확인 필요')
    }
    for(const f of SHIPPING_FIELDS[config.market]){required(config.shipping[f.key],f.label);if(f.numeric&&config.shipping[f.key]&&!/^\d{1,12}$/.test(config.shipping[f.key]))errors.push(f.label+'는 0 이상의 정수여야 합니다.')}
    for(const v of product.variants){if(v.currency!=='KRW'||!v.price||!/^\d{1,10}$/.test(v.price)||Number(v.price)<=0)errors.push(v.sku+': 원화 판매가 필요');if(v.stock==null)errors.push(v.sku+': 판매 재고 필요');if(!product.assets.some(a=>a.variant_ids.includes(v.id)))errors.push(v.sku+': 해당 옵션 원본 사진 필요');for(const o of v.options)required(config.option_names[o.name],o.name+'의 마켓 옵션명')}
    if(config.certification_required===null)errors.push('인증 대상 여부 확인 필요');if(config.certification_required===true)errors.push('인증 대상 상품은 해당 마켓의 인증 제출 연동이 필요합니다.')
    if(!config.notices.length||config.notices.some(n=>!n.name||!n.value))errors.push('상품군별 고시 항목·실제 값 필요')
    if(config.market==='naver'){
        if(product.facts.some(f=>/aliexpress\.com\/item\//i.test(f.value))&&!product.facts.some(f=>f.field==='source_options_status'&&f.value==='complete'))errors.push('AliExpress 원본의 전체 SKU 확인 필요: 이전 수동 조합은 공식 수집 결과와 대조한 뒤 등록하세요.')
        if(!['WEAR','ETC'].includes(config.notice_type))errors.push('네이버 의류 또는 기타 재화에 해당하는 고시 유형을 선택하세요.')
        if(config.notice_type==='ETC'){
            const limits:Record<string,number>={itemName:50,modelName:50,manufacturer:200,customerServicePhoneNumber:30}
            for(const n of config.notices)if(!Object.hasOwn(limits,n.name)||n.value.length>limits[n.name])errors.push('기타 재화 고시 항목과 길이 확인 필요 · '+n.name)
        }
        const names=config.notice_type==='ETC'?Object.keys(ETC_NAMES):['material','color','size','manufacturer','caution','packDateText','warrantyPolicy','afterServiceDirector'];for(const n of names)if(!config.notices.some(v=>v.name===n&&v.value))errors.push('네이버 고시 '+(ETC_NAMES[n]||n)+' 필요')
        if(product.variants.some(v=>v.options.length>3))errors.push('네이버 조합 옵션은 최대 3개 옵션축으로 구성하세요.')
        const axes=product.variants[0]?.options.map(o=>o.name)||[];if(product.variants.some(v=>v.options.map(o=>o.name).join('|')!==axes.join('|')))errors.push('모든 SKU의 옵션명·순서를 통일하세요.')
        if(new Set(product.variants.map(v=>JSON.stringify(v.options.map(o=>o.value)))).size!==product.variants.length)errors.push('네이버 옵션 조합이 중복됩니다. 실제 SKU와 옵션값을 확인하세요.')
        if(new Set(axes.map(a=>config.option_names[a]?.trim())).size!==axes.length)errors.push('네이버에 표시할 옵션명을 서로 다르게 입력하세요.')
        if(product.variants.some(v=>Number(v.price)<10||Number(v.price)>999999990))errors.push('네이버 판매가는 10원 이상 999999990원 이하로 입력하세요.')
        if(product.variants.some(v=>v.stock!==null&&(!Number.isSafeInteger(v.stock)||v.stock<0||v.stock>99999999))||product.variants.reduce((sum,v)=>sum+(v.stock||0),0)>99999999)errors.push('네이버 옵션별·전체 재고는 0 이상 99999999 이하 정수여야 합니다.')
        if(!product.variants.some(v=>(v.stock||0)>0))errors.push('판매를 시작할 옵션의 실제 재고가 필요합니다. 전체 품절 상품은 판매 중으로 신규 등록하지 않습니다.')
        const base=Number(product.variants.find(v=>(v.stock||0)>0)?.price);if(config.notice_type==='WEAR'&&base>0&&product.variants.some(v=>{const delta=Number(v.price)-base;return base<2000?delta<0||delta>base:2*delta< -base||(base<10000?delta>base:2*delta>base)}))errors.push('네이버 의류 옵션가 허용 범위를 벗어났습니다. 판매가를 임의 변경하지 않으며 상품 분리·옵션 가격 구성을 확인해야 합니다.')
    }
    if(config.market==='gmarket'||config.market==='elevenst')errors.push(DOMESTIC_MARKETS[config.market].note)
    if(config.market==='coupang'){errors.push(...coupangIdentityIssues(product,config.coupang));for(const v of product.variants){if(Number(v.price)%10)errors.push(v.sku+': 쿠팡 판매가는 10원 단위로 입력하세요.');if(v.stock!==null&&v.stock>99999)errors.push(v.sku+': 쿠팡 최초 등록 재고는 99999 이하로 입력하세요.')}}
    return[...new Set(errors)]
}
export function domesticDetailHtml(product:CommerceProduct){const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!)),facts=product.facts.filter(f=>['brand','material','model','specification','care'].includes(f.field));const theme=product.facts.find(f=>f.field==='source_detail_theme')?.value
    const header=theme==='warm'?' style="padding:30px 16px;text-align:center;background:#fcf2e7;color:#81371e"':theme==='forest'?' style="padding:30px 16px;text-align:center;background:#eef6f1;color:#16483e"':''
    return '<section style="max-width:100%;margin:0 auto;line-height:1.7;overflow-wrap:anywhere"><h2'+header+'>'+escape(product.name)+'</h2><p>'+escape(product.description).replace(/\r?\n/g,'<br>')+'</p>'+(facts.length?'<ul>'+facts.map(f=>'<li>'+escape(f.value)+'</li>').join('')+'</ul>':'')+product.assets.map(a=>{const names=a.role==='variant'?[...new Set(product.variants.filter(v=>a.variant_ids.includes(v.id)).map(v=>v.options.map(o=>o.value).join(' / ')))].filter(Boolean):[];return '<figure style="margin:0"><img style="display:block;max-width:100%;height:auto;margin:0 auto" src="'+escape(commercePublicUrl(a.url))+'" alt="'+escape(names.join(', ')||product.name)+'">'+(names.length?'<figcaption>'+escape(names.join(', '))+'</figcaption>':'')+'</figure>'}).join('')+'</section>'}

import {commerceUuid} from './commerceCatalog'
import {defaultAssetSelection} from './shoppingAssetLibrary'
import {validatedShoppingSettings} from './stdShoppingSettings'
import {SOCIAL_CHANNELS} from './socialPublishing'

export function defaultAutopilotProfile(){return{revision:0,enabled:false,connection_id:'',template_product_id:'',template_product_ids:[] as string[],accounts:{naver:'',coupang:''},purchase_mode:'source_krw',unit_cost:'',allocation_stock:null as number|null,channels:['youtube'],confirmed:false,video:{audience:'',selling_points:'',format:'auto',visual_style:'auto',look:'clean_studio',length_mode:'fixed',target_seconds:30,source_strategy:'product_originals',assets:defaultAssetSelection(),paid_voice_review:false,music:'none'}}}
export function validateAutopilotProfile(v:any){
    if(!v||typeof v.enabled!=='boolean'||typeof v.confirmed!=='boolean'||!['source_krw','fixed'].includes(v.purchase_mode)||typeof v.unit_cost!=='string'||v.unit_cost&&!/^\d{1,9}$/.test(v.unit_cost)||v.allocation_stock!==null&&(!Number.isSafeInteger(v.allocation_stock)||v.allocation_stock<0||v.allocation_stock>99999))throw Error('통합 판매의 원가·판매 할당 수량을 확인하세요.')
    for(const k of ['connection_id','template_product_id'])if(typeof v[k]!=='string'||v[k]&&!commerceUuid(v[k]))throw Error('내 상품원장·기준 상품을 선택하세요.')
    const templates=v.template_product_ids||[];if(!Array.isArray(templates)||templates.length>20||templates.some((id:any)=>!commerceUuid(id))||new Set(templates).size!==templates.length)throw Error('자동 선택할 기준 상품은 내 상품 20개 이내로 선택하세요.')
    for(const m of ['naver','coupang'])if(typeof v.accounts?.[m]!=='string'||v.accounts[m]&&!commerceUuid(v.accounts[m]))throw Error('마켓 판매자 연결을 선택하세요.')
    if(!Array.isArray(v.channels)||!v.channels.length||v.channels.length>SOCIAL_CHANNELS.length||new Set(v.channels).size!==v.channels.length||v.channels.some((c:any)=>!SOCIAL_CHANNELS.some(s=>s.id===c)))throw Error('발행 플랫폼을 선택하세요.')
    if(v.enabled&&(!v.confirmed||!v.template_product_id||!v.accounts.naver||!v.accounts.coupang))throw Error('판매자 연결·기준 상품과 실제 원가/공급 가능 수량을 확인하고 자동 실행을 켜세요.')
    if(v.video?.paid_voice_review===true)throw Error('통합 판매 영상은 유료 음성 검수를 지원하지 않습니다.')
    const s=validatedShoppingSettings({...v.video,contract:'shopping_video_settings/v1',product_url:'https://example.com/product'})
    const {contract,product_url,product_details,product_source,...video}=s
    return{enabled:v.enabled,connection_id:v.connection_id,template_product_id:v.template_product_id,template_product_ids:templates,accounts:{naver:v.accounts.naver,coupang:v.accounts.coupang},purchase_mode:v.purchase_mode,unit_cost:v.unit_cost,allocation_stock:v.allocation_stock,channels:v.channels,confirmed:v.confirmed,video}
}
export const AUTOPILOT_STATES:Record<string,string>={queued:'상품 분석 대기',analyzing:'상품·원본 사진 수집',needs_input:'연결·상품 정보 확인 필요',starting:'상품 등록·영상 제작 접수',running:'마켓 등록·영상 제작 중',publishing:'플랫폼 발행 중',action_required:'플랫폼별 확인 필요',completed:'상품 등록·홍보 발행 확인 완료',cancelling:'취소 확인 중',cancelled:'취소됨',retry_wait:'일시 오류 복구 대기'}

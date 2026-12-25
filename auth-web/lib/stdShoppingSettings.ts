import looks from './shoppingVideoLooks.json'
import {SHOPPING_CATALOG,shoppingSelection} from './shoppingShorts'
import {defaultAssetSelection,normalizeShoppingAssets} from './shoppingAssetLibrary'
import {validatedCommerceBrief,type CommerceBrief} from './commerceCatalog'

export const SHOPPING_AUTOMATION_CONTRACT='shopping_video_settings/v1'
export const SHOPPING_LOOKS=looks
export type TravelChannel={account_id:string;account_revision:number;settings_revision:number}
export type TravelSettings={profile?:'travel_vlog/v1';platform:'여기어때'|'마이리얼트립';youtube:TravelChannel|null}
export type ShoppingVideoSettings={travel?:TravelSettings;contract:typeof SHOPPING_AUTOMATION_CONTRACT;product_url:string;audience:string;selling_points:string;product_details:string;
    format:string;visual_style:string;look:keyof typeof looks;length_mode:'auto'|'fixed';target_seconds:number;assets:ReturnType<typeof defaultAssetSelection>;
    paid_voice_review:false;music:'none'|'travel_original';source_video_policy?:'auto'|'images_only';source_strategy?:'product_originals'|'ai_tryon'|'ugc_auto';publication_scope?:'save_only';product_source?:CommerceBrief;image_count?:number;video_scene_count?:number}
export function isShoppingAutomation(value:any):boolean {
    return value?.shopping?.contract===SHOPPING_AUTOMATION_CONTRACT||value?.script?.shopping?.contract===SHOPPING_AUTOMATION_CONTRACT
}
export function automaticShoppingDuration(sellingPoints:string) {
    const points=sellingPoints.split(/[\n;；]+/).filter(p=>p.trim()).length
    return points>=4?45:30
}
export function validatedShoppingSettings(value:any):ShoppingVideoSettings {
    if(!value||value.contract!==SHOPPING_AUTOMATION_CONTRACT)throw Error('쇼핑쇼츠 제작 설정을 확인하세요.')
    const text=(key:string,max:number,required=false)=>{const v=value[key]??'';if(typeof v!=='string'||v.length>max||(required&&!v.trim()))throw Error('쇼핑쇼츠 '+key+' 입력을 확인하세요.');return v.trim()}
    const product_source=value.product_source===undefined?undefined:validatedCommerceBrief(value.product_source)
    const product_url=text('product_url',2048,!product_source)
    if(!product_source)try{const url=new URL(product_url),host=url.hostname.toLowerCase(),ip=host.split('.').map(Number)
        if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.port||!host.includes('.')||host.endsWith('.local')||host.endsWith('.localhost')
            ||ip.length===4&&ip.every(Number.isInteger)&&(ip[0]===0||ip[0]===10||ip[0]===127||ip[0]>=224||ip[0]===169&&ip[1]===254||ip[0]===192&&ip[1]===168||ip[0]===172&&ip[1]>=16&&ip[1]<=31||ip[0]===100&&ip[1]>=64&&ip[1]<=127))throw Error()
    }catch{throw Error('공개 쇼핑몰 상품 페이지 URL을 입력하세요.')}
    const audience=text('audience',300),selling_points=text('selling_points',2000),product_details=text('product_details',12000)
    const selection=shoppingSelection({version:1,format:value.format||'auto',visual_style:value.visual_style||'auto'})
    if(!Object.hasOwn(looks,value.look)||!['auto','fixed'].includes(value.length_mode))throw Error('영상 스타일과 길이를 확인하세요.')
    const target_seconds=value.length_mode==='auto'?automaticShoppingDuration(selling_points):value.target_seconds
    if(!Number.isInteger(target_seconds)||target_seconds<10||target_seconds>180)throw Error('쇼핑쇼츠 길이는 10~180초입니다.')
    const vlog=value.travel?.profile==='travel_vlog/v1'
    if(value.paid_voice_review!==false||value.music!==(vlog?'travel_original':'none'))throw Error('음성 검수 및 배경음악 설정을 확인하세요.')
    if(value.travel?.profile!==undefined&&(!vlog||value.length_mode!=='fixed'||![15,30,45].includes(target_seconds)||
        value.image_count!==Math.ceil(target_seconds/6)||value.video_scene_count!==value.image_count||value.source_video_policy!=='images_only'))
        throw Error('여행쇼츠 길이와 Flow 컷 수를 확인하세요.')
    if(value.source_video_policy!==undefined&&!['auto','images_only'].includes(value.source_video_policy))throw Error('원본 영상 활용 설정을 확인하세요.')
    if(value.publication_scope!==undefined&&value.publication_scope!=='save_only')throw Error('쇼핑쇼츠 저장 범위를 확인하세요.')
    const source_strategy=selection.format==='ugc_review'?'ugc_auto':value.source_strategy||'product_originals'
    const original=source_strategy==='product_originals'
    if(value.image_count!==undefined&&(!Number.isInteger(value.image_count)||value.image_count<(original?1:4)||value.image_count>(original?24:6)))throw Error(original?'상품 원본 컷 수는 1~24컷입니다.':'착장 이미지 수는 4~6컷입니다.')
    if(!['product_originals','ai_tryon','ugc_auto'].includes(source_strategy)||source_strategy==='ugc_auto'&&selection.format!=='ugc_review')throw Error('상품 원본·착장 제작 방식을 확인하세요.')
    if(value.video_scene_count!==undefined&&(!Number.isSafeInteger(value.video_scene_count)||value.video_scene_count<0||value.video_scene_count>24))throw Error('AI 생성 영상 수는 0~24컷이며, 비워두면 상품 자료에 맞춰 정합니다.')
    if(value.image_count!==undefined&&value.video_scene_count>value.image_count)throw Error('AI 생성 영상 수는 전체 상품 컷 수 이하여야 합니다.')
    if(selection.format==='ugc_review'&&value.image_count===undefined&&value.video_scene_count>5)throw Error('UGC 기본 5컷보다 많은 동작 영상은 전체 컷 수도 함께 설정하세요.')
    const travel:TravelSettings|undefined=value.travel
    if(travel!==undefined){
        const channel=travel?.youtube
        if(!product_source||!product_url||!['여기어때','마이리얼트립'].includes(travel?.platform)||!original||
            (channel===null?value.publication_scope!=='save_only':(!channel?.account_id||typeof channel.account_id!=='string'||
            !Number.isSafeInteger(channel.account_revision)||!Number.isSafeInteger(channel.settings_revision))))
            throw Error('여행쇼츠 상품 자료와 게시 설정을 확인하세요.')
    }
    return {...(travel?{travel}:{}),contract:SHOPPING_AUTOMATION_CONTRACT,product_url,audience,selling_points,product_details,format:selection.format,visual_style:selection.visual_style,
        look:value.look,length_mode:value.length_mode,target_seconds,source_video_policy:value.source_video_policy||'auto',source_strategy,...(selection.format==='ugc_review'||value.publication_scope==='save_only'?{publication_scope:'save_only' as const}:{}),assets:normalizeShoppingAssets(value.assets??defaultAssetSelection())!,paid_voice_review:false,music:value.music,...(product_source?{product_source}: {}),...(value.image_count===undefined?(selection.format==='ugc_review'?{image_count:5}:{}):{image_count:value.image_count}),...(value.video_scene_count===undefined?{}:{video_scene_count:value.video_scene_count})}
}
export function shoppingSettingsSummary(settings:ShoppingVideoSettings) {
    return {url:settings.product_url,audience:settings.audience||'상품에 맞춰 구성',selling_points:settings.selling_points||'판매페이지의 확인된 정보에서 선택',
        format:settings.format==='auto'?'상품에 맞춰 자동 선택':(SHOPPING_CATALOG.formats as any)[settings.format].label,style:looks[settings.look].label,
        duration:settings.target_seconds,image_count:settings.image_count,video_scene_count:settings.video_scene_count,source_strategy:settings.format==='ugc_review'?'상품 근거·AI 소개 장면 자동 구성':settings.source_strategy==='ai_tryon'?'AI 모델 착장 활용':'상품 원본 사진 중심',language:'한국어',country:'한국',era:'현대',aspect:'9:16 · 1080×1920',camera:'상품 구도·디테일 이동 · 필요한 동작 영상',layers:'패럴럭스·PSD 분리 없음',
        production:'대본·이미지·선택 영상·음성·자막·커버·최종 MP4',sound:settings.travel?.profile==='travel_vlog/v1'?'유니 · 한국어 여행 브이로그 · 오리지널 배경음악':'배경음악 없음 · 유료 음성 검수 제외',publication:'저장만 진행 · 외부 공개·업로드 없음'}
}

// Shared browser/server contract. Draft preparation is deliberately distinct from publication.
export const SOCIAL_CHANNELS = [
    {id:'youtube',name:'유튜브 쇼츠',mode:'automatic',help:'Google OAuth로 내 채널을 연결합니다. 완성된 세로 MP4를 업로드하고 처리 결과를 확인합니다.'},
    {id:'instagram',name:'인스타그램 릴스',mode:'automatic',help:'Instagram 프로페셔널(비즈니스·크리에이터) 계정과 콘텐츠 게시 권한이 필요합니다.'},
    {id:'tiktok',name:'틱톡',mode:'confirmation',help:'게시물마다 영상·문구·공개 범위를 확인하고 동의한 뒤 게시합니다. 앱 심사와 동영상 도메인 검증이 필요합니다.'},
    {id:'threads',name:'스레드',mode:'automatic',help:'Threads 계정을 연결해 글만 올리거나 완성 쇼츠를 첨부합니다.'},
    {id:'facebook',name:'페이스북 페이지 릴스',mode:'automatic',help:'관리하는 페이지에 3~90초 릴스를 공개 게시합니다. 개인 프로필에는 올릴 수 없습니다.'},
    {id:'naver_blog',name:'네이버 블로그',mode:'manual',help:'일반 글쓰기 Open API가 종료되어 게시용 글·영상·이미지 목록을 준비합니다. 블로그 편집기에서 등록을 마칩니다.'},
    {id:'tistory',name:'티스토리',mode:'manual',help:'Open API가 종료되어 게시용 글·영상·이미지 목록을 준비합니다. 티스토리 편집기에서 등록을 마칩니다.'},
] as const
export type SocialChannel=typeof SOCIAL_CHANNELS[number]['id']
export type SocialProvider=Exclude<SocialChannel,'naver_blog'|'tistory'>
export class SocialError extends Error {constructor(message:string,public status=400){super(message);this.name='SocialError'}}
export function socialFail(message:string,status=400):never {throw new SocialError(message,status)}
export function socialChannel(value:unknown):SocialChannel {if(!SOCIAL_CHANNELS.some(c=>c.id===value))socialFail('게시 채널을 확인하세요.');return value as SocialChannel}
export function socialProvider(value:unknown):SocialProvider {const c=socialChannel(value);if(SOCIAL_CHANNELS.find(s=>s.id===c)!.mode==='manual')socialFail('이 블로그는 게시 패키지로 이용하세요.');return c as SocialProvider}
export const SOCIAL_CATEGORIES=['메인','유머·반전','연애·결혼','직장인 공감','동물·힐링','돈·재테크','음식·맛집','신기한 지식','미스터리·괴담','논쟁·밸런스게임']
export function socialSlot(value:unknown):string {
    if(value===undefined||value==='')return ''
    if(typeof value!=='string'||!/^[A-Za-z0-9_-]{3,128}$/.test(value))socialFail('게시 계정을 확인하세요.')
    return value
}
export const META_TIMES={threads:'09:00',instagram:'12:00',facebook:'18:00'} as const
export function metaChannel(channel:string):channel is keyof typeof META_TIMES {
    return Object.hasOwn(META_TIMES,channel)
}
export function metaSlotToday(time:string,now:number){
    const day=new Date(now+9*3600000).toISOString().slice(0,10)
    return {day,at:Date.parse(day+'T'+time+':00+09:00')}
}
export type SocialSettings={daily_time?:string;threads_text_only?:boolean;channel:SocialChannel;category?:string;enabled:boolean;auto_after_render:boolean;delay_minutes:number;title_template:string;body_template:string;tags:string;privacy:'private'|'unlisted'|'public';made_for_kids:boolean;synthetic_media:boolean;share_to_feed:boolean;blog_id:string;rights_confirmed:boolean;promotion:'none'|'own'|'paid';disclosure:string}
export function socialDefaults(channel:SocialChannel):SocialSettings {return{channel,enabled:false,...(metaChannel(channel)?{daily_time:'',threads_text_only:false}:{}),auto_after_render:false,delay_minutes:0,title_template:'{title}',body_template:metaChannel(channel)?'{product_url}':'{title}\n{product_url}',tags:'',privacy:'private',made_for_kids:false,synthetic_media:true,share_to_feed:true,blog_id:'',rights_confirmed:false,promotion:metaChannel(channel)?'none':'own',disclosure:metaChannel(channel)?'':'AI로 제작한 상품 홍보 콘텐츠입니다.'}}
function text(v:unknown,max:number,label:string){if(typeof v!=='string'||v.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v))socialFail(label+'을 확인하세요.');return v.trim()}
export function socialSettings(input:any):SocialSettings {
    const channel=socialChannel(input.channel),d=socialDefaults(channel),out={...d}
    for(const k of ['enabled','auto_after_render','made_for_kids','synthetic_media','share_to_feed','rights_confirmed'] as const){if(typeof input[k]!=='boolean')socialFail('게시 설정의 선택 항목을 확인하세요.');out[k]=input[k]}
    if(input.daily_time!==undefined&&input.daily_time!==''){
        if(!metaChannel(channel)||typeof input.daily_time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.daily_time))
            socialFail('매일 게시할 한국 시간을 확인하세요.')
        if(out.auto_after_render&&out.enabled){
            if(input.delay_minutes!==0)socialFail('매일 게시에는 추가 지연을 적용할 수 없습니다.')
            out.daily_time=input.daily_time
        }
    }
    if(input.threads_text_only===true){
        if(channel!=='threads')socialFail('글만 게시하는 설정은 스레드 전용입니다.')
        out.threads_text_only=true
    }
    if(input.category!==undefined)out.category=text(input.category,40,'카테고리')
    if(!Number.isInteger(input.delay_minutes)||input.delay_minutes<0||input.delay_minutes>10080)socialFail('예약 지연은 0~10080분으로 설정하세요.');out.delay_minutes=input.delay_minutes
    out.title_template=text(input.title_template,100,'제목');out.body_template=text(input.body_template,4500,'본문');out.tags=text(input.tags,400,'태그');out.disclosure=text(input.disclosure,200,'광고·AI 안내');out.blog_id=text(input.blog_id,64,'블로그 ID')
    if(!['private','unlisted','public'].includes(input.privacy)||!['none','own','paid'].includes(input.promotion))socialFail('공개 범위·광고 구분을 확인하세요.');out.privacy=input.privacy;out.promotion=input.promotion
    if(out.blog_id&&!/^[a-zA-Z0-9_-]+$/.test(out.blog_id))socialFail('블로그 ID는 영문·숫자·밑줄·하이픈만 입력하세요.')
    for(const s of [out.title_template,out.body_template])if((s.match(/\{[^{}]+\}/g)||[]).some(t=>!['{title}','{product_name}','{product_url}'].includes(t)))socialFail('문구 변수는 {title}, {product_name}, {product_url}만 사용할 수 있습니다.')
    if(out.enabled&&(!out.rights_confirmed||!out.title_template))socialFail('게시 권리와 제목을 확인하세요.')
    if(out.enabled&&channel==='youtube'&&out.promotion==='paid')socialFail('유료 협찬 영상은 유튜브의 유료 프로모션 표시를 직접 확인한 후 게시하세요. 자동 업로드는 지원하지 않습니다.')
    if(out.enabled&&out.promotion!=='none'&&!out.disclosure)socialFail('홍보 콘텐츠 안내 문구를 입력하세요.')
    if(out.enabled&&SOCIAL_CHANNELS.find(c=>c.id===channel)!.mode==='manual'&&!out.blog_id)socialFail('게시 패키지를 받을 블로그 ID를 입력하세요.')
    return out
}
export type SocialSource={travel_channel?:import('./stdShoppingSettings').TravelChannel;project_id:string;asset_id:string;sha256:string;title:string;product_name:string;product_url:string;width:number;height:number;duration:number;size:number;bucket:string;path:string;generation:string;images:{id:string;url:string}[];publication_workflow_id?:string;auto_publish_disabled?:boolean}
export function socialContent(settings:SocialSettings,source:SocialSource,edit?:any){
    if(settings.channel==='facebook'&&!(source.duration>=3&&source.duration<=90))socialFail('페이스북 릴스에는 3~90초 영상을 선택하세요.')
    const render=(s:string)=>s.replace(/\{(title|product_name|product_url)\}/g,(_,k)=>String((source as any)[k]||''))
    const title=text(edit?.title??render(settings.title_template),100,'게시 제목'),body=text(edit?.body??[render(settings.body_template),settings.disclosure,settings.tags].filter(Boolean).join('\n\n'),5000,'게시 본문')
    if(!title)socialFail('게시 제목을 입력하세요.')
    const caption=settings.channel==='youtube'?body:[title,body].filter(Boolean).join('\n\n')
    const limit=settings.channel==='threads'?500:settings.channel==='instagram'||settings.channel==='tiktok'?2200:5000
    if(caption.length>limit)socialFail(`이 채널의 게시 문구는 ${limit}자 이하로 작성하세요.`)
    if(settings.channel==='youtube'&&/[<>]/.test(title))socialFail('유튜브 제목에는 꺾쇠를 사용할 수 없습니다.')
    return{title,body,caption}
}
export function socialBlogPackage(settings:SocialSettings,source:SocialSource,content:ReturnType<typeof socialContent>){
    const esc=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!))
    const video=`/api/std/projects/${source.project_id}/assets/file?assetId=${source.asset_id}`
    return{state:'manual_ready',title:content.title,text:content.body,html:`<h1>${esc(content.title)}</h1><p>${esc(content.body).replace(/\n/g,'<br>')}</p>`,video_download:video,images:source.images,editor_url:settings.channel==='naver_blog'?`https://blog.naver.com/${settings.blog_id}?Redirect=Write`:`https://${settings.blog_id}.tistory.com/manage/newpost`,note:'게시용 초안입니다. 영상과 이미지를 내려받아 편집기에 첨부하고 등록을 마치세요. 자동 게시 완료가 아닙니다.'}
}
export const SOCIAL_STATE_LABELS:Record<string,string>={queued:'예약·게시 대기',preparing:'파일 확인 중',uploading:'업로드 중',processing:'플랫폼 처리 중',publishing:'게시 확인 중',completed:'플랫폼 게시 확인',manual_ready:'블로그 게시 초안 준비',awaiting_confirmation:'틱톡 게시 확인 대기',needs_reconcile:'플랫폼 결과 확인 필요',failed:'처리 오류',cancelled:'취소됨'}

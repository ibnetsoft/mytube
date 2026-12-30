'use client'
import {useCallback,useEffect,useState} from 'react'
import {startVisiblePolling,pollingSessionAllowed,denyPollingSession} from '@/lib/stdVisiblePolling'
import {metaChannel,META_TIMES,SOCIAL_CATEGORIES,SOCIAL_CHANNELS,SOCIAL_STATE_LABELS,type SocialChannel,type SocialSettings} from '@/lib/socialPublishing'

const field='w-full min-w-0 rounded-lg border border-white/15 bg-[#161821] p-3 text-sm'
const button='rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold disabled:opacity-40'
const secondary='rounded-lg border border-white/15 px-3 py-2 text-sm disabled:opacity-40'
const consoles:Record<string,string>={facebook:'https://developers.facebook.com/apps/',youtube:'https://console.cloud.google.com/apis/library/youtube.googleapis.com',instagram:'https://developers.facebook.com/apps/',threads:'https://developers.facebook.com/apps/',tiktok:'https://developers.tiktok.com/apps/'}
type Api=(path:string,body?:any)=>Promise<any>
function Check({label,value,onChange,disabled=false}:{label:string;value:boolean;onChange:(v:boolean)=>void;disabled?:boolean}){return<label className="flex items-start gap-2 text-sm leading-6"><input type="checkbox" className="mt-1.5" checked={value} disabled={disabled} onChange={e=>onChange(e.target.checked)}/><span>{label}</span></label>}
function ChannelForm({item,origin,api,refresh,onError,onSaved,onEditing}:{item:any;origin:string;api:Api;refresh:()=>Promise<void>;onError:(s:string)=>void;onSaved:(s:string)=>void;onEditing:()=>void}){
    const [form,setForm]=useState<SocialSettings>(item.settings),[busy,setBusy]=useState(false)
    const [app,setApp]=useState({client_id:item.app?.client_id||'',client_secret:'',public_access:item.app?.public_access||false,domain_verified:item.app?.domain_verified||false})
    const [pageId,setPageId]=useState<string>(item.account?.id||'')
    const channel:SocialChannel=item.id
    const manual=item.mode==='manual',connected=!!item.account?.app_current
    function update<K extends keyof SocialSettings>(k:K,v:SocialSettings[K]){setForm(f=>({...f,[k]:v}));onEditing()}
    async function run(task:()=>Promise<void>){if(busy)return;setBusy(true);onError('');try{await task()}catch(e){onError(e instanceof Error?e.message:'채널 설정을 확인하세요.')}finally{setBusy(false)}}
    if(item.recovery)return <div className="space-y-4 rounded-xl border border-amber-300/30 p-4"><h3 className="font-bold">유튜브 계정 재연결</h3><p className="text-sm">{item.connection_error} 이전 연결·게시 설정은 보존하고, 새 연결은 비공개·자동 게시 꺼짐으로 준비합니다.</p><button type="button" disabled={busy||!item.managed_available} className={button} onClick={()=>void run(async()=>{await api('reconnect/prepare',{channel:'youtube',expected_fingerprint:item.recovery.fingerprint});await refresh();onSaved('이전 연결 원본을 보존했습니다. 계정 연결에서 사용할 유튜브 채널을 승인하세요.')})}>원본 보존 후 유튜브 재연결 준비</button></div>
    return<div className="space-y-5 rounded-2xl border border-white/10 p-4 sm:p-6">
        <div><h3 className="text-lg font-bold">{item.name}</h3><p className="mt-2 text-sm leading-6 text-gray-400">{item.help}</p></div>
        {!manual&&<div className="space-y-3 rounded-xl border border-white/10 p-4"><p className="text-sm">{connected?`연결됨 · ${item.account.name}`:item.account?'앱 설정이 바뀌었습니다. 계정을 다시 연결하세요.':'게시 계정을 연결해 주세요.'}</p>{item.id==='facebook'&&<label className="block text-sm">게시할 Facebook 페이지 ID
            <input className={field+' mt-2'} inputMode="numeric" maxLength={32} placeholder="페이지 정보에 표시된 숫자 ID" value={pageId} onChange={e=>setPageId(e.target.value.trim())}/>
            <span className="mt-2 block text-xs text-gray-400">이 페이지의 콘텐츠를 만들 수 있는 Facebook 계정으로 로그인하세요. 추가 페이지에는 선택한 영상만 게시됩니다.</span>
        </label>}<div className="flex flex-wrap gap-2">{item.id==='youtube'&&item.managed_available&&item.app?.source!=='air_managed'&&<button type="button" className={secondary} disabled={busy} onClick={()=>void run(async()=>{await api('app/managed',{channel:'youtube',expected_revision:item.app?.revision||0});await refresh();onSaved('AIR 운영 Google 앱을 선택했습니다. 계정 연결을 눌러 내 채널을 승인하세요.')})}>AIR 운영 Google 앱 사용</button>}<button type="button" disabled={busy||!item.app?.configured} className={button} onClick={()=>void run(async()=>{const r=await api('oauth/start',{channel:item.id,additional:!!item.slot,account_id:item.id==='facebook'?pageId:item.account?.id});window.location.assign(r.url)})}>{connected?'계정 다시 연결':'계정 연결'}</button>{item.app?.configured&&item.account&&<button type="button" className={secondary} disabled={busy} onClick={()=>void run(async()=>{const r=await api('oauth/start',{channel:item.id,additional:true,account_id:item.id==='facebook'?pageId:undefined});window.location.assign(r.url)})}>＋ 다른 계정 연결</button>}{item.account&&<button type="button" className={secondary} disabled={busy} onClick={()=>void run(async()=>{await api('disconnect',{channel:item.id,slot:item.slot,account_id:item.account.id,expected_revision:item.account.revision});await refresh()})}>AIR 연결 해제</button>}</div><p className="text-xs text-gray-500">{item.app?.source==='air_managed'&&'AIR 운영 Google 앱 사용 중 · '}연결 해제 후 새 전송은 중지됩니다. 접수된 게시물은 해당 플랫폼에서 관리하세요.</p></div>}
        {!manual&&<details className="rounded-xl border border-white/10 p-4" open={!item.app?.configured}><summary className="cursor-pointer text-sm font-semibold">개발자 앱 연결 설정</summary><div className="mt-4 space-y-3"><p className="text-sm leading-6 text-gray-400"><a href={consoles[item.id]} target="_blank" rel="noreferrer" className="text-violet-300 underline">개발자 콘솔 열기</a>에서 해당 채널 앱을 만들고 아래 콜백 주소를 등록하세요. {item.id==='instagram'&&'Instagram Login을 설정하고 Instagram 앱 ID와 시크릿을 입력하세요. '}{item.id==='threads'&&'Threads API 사용 사례에서 Threads 앱 ID와 시크릿을 확인하세요. '}{item.id==='facebook'&&'Facebook 로그인과 페이지 관리 기능을 설정하세요. '}앱 소유자·테스터 외 계정 사용에는 권한 심사가 필요할 수 있습니다.</p><p className="break-all rounded-lg bg-black/30 p-3 text-xs select-all">{item.app?.source==='air_managed'?origin+'/api/admin/google-drive/oauth/callback':origin+'/api/commerce/social/oauth/'+item.id+'/callback'}</p>
            {metaChannel(channel)&&<p className="break-words text-xs leading-5 text-gray-300">필수 권한 · {channel==='facebook'?'pages_show_list, pages_read_engagement, pages_manage_posts':channel==='instagram'?'instagram_business_basic, instagram_business_content_publish':'threads_basic, threads_content_publish'}</p>}
            <label className="block text-sm">앱 ID / Client ID<input aria-label="채널 앱 ID" className={field+' mt-2'} value={app.client_id} maxLength={250} onChange={e=>setApp({...app,client_id:e.target.value})}/></label><label className="block text-sm">앱 시크릿<input aria-label="채널 앱 시크릿" autoComplete="new-password" type="password" className={field+' mt-2'} value={app.client_secret} maxLength={500} placeholder={item.app?.configured?'변경할 때만 입력':'앱 시크릿 입력'} onChange={e=>setApp({...app,client_secret:e.target.value})}/></label>
            {item.id==='tiktok'&&<><Check label="TikTok 앱 공개 게시 심사를 완료했습니다 (플랫폼 승인 여부를 직접 확인)" value={app.public_access} onChange={v=>setApp({...app,public_access:v})}/><Check label={`TikTok 앱에서 ${origin}/api/commerce/social/media/ 도메인 또는 URL 접두사 검증을 완료했습니다`} value={app.domain_verified} onChange={v=>setApp({...app,domain_verified:v})}/><p className="text-xs text-gray-400">심사 전에는 나만 보기만 허용됩니다. 크리에이터 대상 앱과 게시 화면에 관한 TikTok 심사 기준도 충족해야 합니다.</p></>}
            <button type="button" disabled={busy} className={secondary} onClick={()=>void run(async()=>{await api('app',{channel:item.id,expected_revision:item.app?.revision||0,...app});setApp(a=>({...a,client_secret:''}));await refresh()})}>앱 설정 저장</button><p className="text-xs text-gray-500">키는 서버에 암호화해 저장합니다. 이 플랫폼의 모든 계정이 앱 설정을 공유합니다. 변경하면 해당 계정을 다시 연결해야 합니다.</p></div></details>}
        <form className="space-y-4" onSubmit={e=>{e.preventDefault();void run(async()=>{await api('configure',{...form,slot:item.slot,account_id:item.account?.id,account_revision:item.account?.revision,expected_revision:item.revision});await refresh();onSaved('게시 설정을 저장했습니다.')})}}>
            {!manual&&<label className="block text-sm">계정 카테고리
                <input className={field+' mt-2'} list="social-categories" maxLength={40} placeholder="추천 목록에서 선택하거나 직접 입력" value={form.category||''} onChange={e=>update('category',e.target.value)}/>
                <datalist id="social-categories">{SOCIAL_CATEGORIES.map(c=><option key={c} value={c}/>)}</datalist>
            </label>}
            <Check label={manual?'이 블로그의 게시 패키지 사용':'이 채널 사용'} value={form.enabled} onChange={v=>{setForm(f=>({...f,enabled:v,...(!v&&metaChannel(channel)?{daily_time:'',auto_after_render:false}:{})}));onEditing()}}/>{item.slot?<p className="text-xs text-violet-200">추가 계정에는 직접 선택한 영상만 게시합니다.</p>:metaChannel(channel)?
            <div className="space-y-3 rounded-xl border border-violet-400/25 bg-violet-400/5 p-4">
                <label className="block text-sm font-semibold">자동 게시 방식
                    <select className={field+' mt-2'} value={!form.auto_after_render?'off':form.daily_time?'daily':'render'}
                        onChange={e=>{
                            const mode=e.target.value
                            setForm(f=>({...f,auto_after_render:mode!=='off',enabled:mode!=='off'||f.enabled,
                                daily_time:mode==='daily'?META_TIMES[channel]:'',
                                delay_minutes:mode==='daily'?0:f.delay_minutes}))
                            onEditing()
                        }}>
                        <option value="off">끔 · 직접 선택한 영상만</option>
                        <option value="daily">매일 한 편 · 한국 시간</option>
                        <option value="render">새 쇼츠가 완성될 때마다</option>
                    </select>
                </label>
                {form.daily_time&&<>
                    <label className="block text-sm">매일 전송 시작 시간 (KST)
                        <input type="time" required className={field+' mt-2 max-w-48 block'} value={form.daily_time}
                            onChange={e=>{if(e.target.value)update('daily_time',e.target.value)}}/>
                    </label>
                    <p className="text-xs leading-5 text-gray-300">설정을 켠 뒤 완성된 내 쇼츠를 한 편씩 완성 순서대로 게시합니다. 지정 시각 이후 완성된 영상은 다음 날부터 대상이 됩니다. 영상이 없으면 그날은 건너뜁니다. 저장 전용·선택 게시 전용 영상은 제외됩니다.</p>
                </>}
                {form.auto_after_render&&<p className="text-sm text-amber-200">채널 사용과 권리 확인을 켜고 저장하면 기본 계정에 별도 확인 없이 게시됩니다.</p>}
                {form.auto_after_render&&!form.enabled&&<p className="text-xs text-amber-200">위의 ‘이 채널 사용’을 켜야 자동 게시가 적용됩니다.</p>}
            </div>:<Check label={manual?'쇼츠 완성 후 게시용 초안 자동 준비':item.id==='tiktok'?'쇼츠 완성 후 게시 확인 대기열에 자동 추가':'쇼츠 완성 후 저장한 설정으로 자동 게시'} value={form.auto_after_render} onChange={v=>update('auto_after_render',v)}/>}
            {manual&&<label className="block text-sm">블로그 ID<input aria-label="블로그 ID" className={field+' mt-2'} value={form.blog_id} maxLength={64} placeholder={item.id==='naver_blog'?'blog.naver.com/ 뒤의 ID':'내블로그.tistory.com의 내블로그'} onChange={e=>update('blog_id',e.target.value)}/></label>}
            <label className="block text-sm">제목 템플릿<input aria-label="게시 제목 템플릿" className={field+' mt-2'} value={form.title_template} maxLength={100} onChange={e=>update('title_template',e.target.value)}/></label><label className="block text-sm">본문 템플릿<textarea aria-label="게시 본문 템플릿" className={field+' mt-2 min-h-28'} value={form.body_template} maxLength={4500} onChange={e=>update('body_template',e.target.value)}/></label><p className="text-xs text-gray-400">변수: {'{title}, {product_name}, {product_url}'}. 스레드는 제목·본문·안내·태그를 합해 500자까지입니다.</p>
            <div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm">해시태그<input aria-label="게시 해시태그" className={field+' mt-2'} value={form.tags} maxLength={400} placeholder="#쇼핑 #신상품" onChange={e=>update('tags',e.target.value)}/></label>{!manual&&!form.daily_time&&item.id!=='tiktok'&&<label className="block text-sm">완성 후 게시까지 지연 (분)<input type="number" aria-label="게시 지연 분" min={0} max={10080} className={field+' mt-2'} value={form.delay_minutes} onChange={e=>update('delay_minutes',Number(e.target.value))}/></label>}</div>
            {item.id==='youtube'&&<><label className="block text-sm">공개 범위<select aria-label="유튜브 공개 범위" className={field+' mt-2'} value={form.privacy} onChange={e=>update('privacy',e.target.value as any)}><option value="private">비공개</option><option value="unlisted">일부 공개</option><option value="public">전체 공개</option></select></label><Check label="아동용 콘텐츠입니다" value={form.made_for_kids} onChange={v=>update('made_for_kids',v)}/><Check label="사실적으로 보이는 AI·합성 콘텐츠 표시" value={form.synthetic_media} onChange={v=>update('synthetic_media',v)}/></>}
            {item.id==='threads'&&<Check label="스레드에는 완성 쇼츠의 제목과 본문만 게시 (영상 첨부 안 함)" value={!!form.threads_text_only} onChange={v=>update('threads_text_only',v)}/>}
            {item.id==='instagram'&&<Check label="릴스를 프로필 피드에도 공유" value={form.share_to_feed} onChange={v=>update('share_to_feed',v)}/>}
            <label className="block text-sm">홍보 구분<select aria-label="홍보 콘텐츠 구분" className={field+' mt-2'} value={form.promotion} onChange={e=>update('promotion',e.target.value as any)}><option value="none">일반 콘텐츠</option><option value="own">내 사업·상품 홍보</option><option value="paid">제3자 유료 협찬</option></select></label><label className="block text-sm">광고·AI 안내 문구<input aria-label="광고 AI 안내 문구" className={field+' mt-2'} value={form.disclosure} maxLength={200} onChange={e=>update('disclosure',e.target.value)}/></label>
            <Check label="이 채널에 게시할 영상·상품 사진·음성·음악의 사용 권한을 확인했습니다." value={form.rights_confirmed} onChange={v=>update('rights_confirmed',v)}/><button disabled={busy} className={button}>{busy?'설정 처리 중…':'게시 설정 저장'}</button>
        </form>
    </div>
}
async function download(headers:Record<string,string>,url:string,name:string){const r=await fetch(url,{headers});if(!r.ok)throw Error('파일 다운로드에 실패했습니다.');const local=URL.createObjectURL(await r.blob()),a=document.createElement('a');a.href=local;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(local),1000)}
function exportText(value:string,name:string,type:string){const local=URL.createObjectURL(new Blob([value],{type})),a=document.createElement('a');a.href=local;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(local),1000)}
function PreviewVideo({url,headers}:{url:string;headers:Record<string,string>}){const [src,setSrc]=useState(''),[error,setError]=useState('');useEffect(()=>{const abort=new AbortController();let local='';setSrc('');setError('');void(async()=>{try{const r=await fetch(url,{headers,signal:abort.signal});if(!r.ok)throw Error();local=URL.createObjectURL(await r.blob());if(!abort.signal.aborted)setSrc(local);else URL.revokeObjectURL(local)}catch{if(!abort.signal.aborted)setError('영상 미리보기를 불러오지 못했습니다.')}})();return()=>{abort.abort();if(local)URL.revokeObjectURL(local)}},[url,headers]);return src?<video aria-label="게시할 최종 쇼츠 미리보기" controls playsInline preload="metadata" src={src} className="mx-auto max-h-[32rem] w-full max-w-64 rounded-xl bg-black"/>:<p role="status" className="text-sm text-gray-400">{error||'최종 영상 불러오는 중…'}</p>}
function TikOptions({preview,tik,setTik,uploadConsent,setUploadConsent,musicConsent,setMusicConsent}:{preview:any;tik:any;setTik:(v:any)=>void;uploadConsent:boolean;setUploadConsent:(v:boolean)=>void;musicConsent:boolean;setMusicConsent:(v:boolean)=>void}){
    return <div className="space-y-3 rounded-xl border border-white/10 p-4"><p className="text-sm">TikTok · {preview.creator.creator_nickname||preview.account?.name} · 최대 {preview.creator.max_video_post_duration_sec}초</p><label className="block text-sm">공개 범위 (게시물마다 선택)<select aria-label="틱톡 게시 공개 범위" className={field+' mt-2'} value={tik.privacy_level} onChange={e=>setTik({...tik,privacy_level:e.target.value})}><option value="">선택하세요</option>{preview.creator.privacy_level_options.map((v:string)=><option key={v} value={v}>{({PUBLIC_TO_EVERYONE:'전체 공개',MUTUAL_FOLLOW_FRIENDS:'맞팔로우 친구',FOLLOWER_OF_CREATOR:'팔로워',SELF_ONLY:'나만 보기'} as any)[v]||v}</option>)}</select></label>{(['comment','duet','stitch'] as const).map(k=><Check key={k} label={k==='comment'?'댓글 허용':k==='duet'?'듀엣 허용':'이어 붙이기 허용'} disabled={!!preview.creator[k+'_disabled']} value={!tik[('disable_'+k) as 'disable_comment']&&!preview.creator[k+'_disabled']} onChange={v=>setTik({...tik,['disable_'+k]:!v})}/>)}<Check label="홍보 콘텐츠 표시" value={tik.commercial_disclosure} onChange={v=>{setTik({...tik,commercial_disclosure:v,brand_organic_toggle:false,brand_content_toggle:false});setMusicConsent(false)}}/>{tik.commercial_disclosure&&<><Check label="내 사업·상품 홍보 표시 (홍보 콘텐츠로 표시됩니다)" value={tik.brand_organic_toggle} onChange={v=>setTik({...tik,brand_organic_toggle:v})}/><Check label="제3자 유료 파트너십 표시 (유료 파트너십으로 표시됩니다)" disabled={tik.privacy_level==='SELF_ONLY'} value={tik.brand_content_toggle} onChange={v=>{setTik({...tik,brand_content_toggle:v});setMusicConsent(false)}}/></>}<Check label="AI 생성 콘텐츠 표시" value={tik.is_aigc} onChange={v=>setTik({...tik,is_aigc:v})}/><Check label="이 영상·게시 문구·공개 범위를 확인하고 내 TikTok 계정으로 업로드하는 데 동의합니다." value={uploadConsent} onChange={setUploadConsent}/><Check label={tik.brand_content_toggle?"게시하면 TikTok 브랜디드 콘텐츠 정책과 음악 사용 확인에 동의합니다.":"게시하면 TikTok 음악 사용 확인에 동의합니다."} value={musicConsent} onChange={setMusicConsent}/><p className="text-xs text-gray-400"><a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noreferrer" className="underline">음악 사용 확인</a>{tik.brand_content_toggle&&<> · <a href="https://www.tiktok.com/legal/page/global/bc-policy/en" target="_blank" rel="noreferrer" className="underline">브랜디드 콘텐츠 정책</a></>}</p></div>
}

export default function SocialPublishingPanel({headers,projectId}:{headers:Record<string,string>;projectId?:string}){
    const [recent,setRecent]=useState<any[]>([])
    const [slot,setSlot]=useState(''),[additional,setAdditional]=useState<any[]>([])
    const [channels,setChannels]=useState<any[]>([]),[jobs,setJobs]=useState<any[]>([]),[preservedHistory,setPreservedHistory]=useState(0),[projects,setProjects]=useState<any[]>([]),[selected,setSelected]=useState<SocialChannel>('youtube'),[target,setTarget]=useState(projectId||''),[origin,setOrigin]=useState('https://studio.airing.work')
    const [error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[preview,setPreview]=useState<any>(null),[edit,setEdit]=useState<{title:string;body:string}|null>(null),[previewClean,setPreviewClean]=useState(true),[saveNotice,setSaveNotice]=useState('')
    const [tik,setTik]=useState({privacy_level:'',confirmed:false,commercial_disclosure:false,disable_comment:true,disable_duet:true,disable_stitch:true,brand_content_toggle:false,brand_organic_toggle:false,is_aigc:true}),[uploadConsent,setUploadConsent]=useState(false),[musicConsent,setMusicConsent]=useState(false)
    const api=useCallback<Api>(async(path,body)=>{const r=await fetch('/api/commerce/social/'+path,{method:body?'POST':'GET',headers:{...headers,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});const d=await r.json();if(!r.ok)throw Error(d.error||'채널 요청을 확인하세요.');return d},[headers])
    const refresh=useCallback(async()=>{const [s,p]=await Promise.all([api('state'),api('projects')]);setChannels(s.channels);setAdditional(s.additional||[]);setJobs(s.jobs);setPreservedHistory(s.preserved_history||0);setOrigin(s.origin);setProjects(p.items);setRecent(p.recent||p.items)},[api])
    useEffect(()=>{void refresh().catch(e=>setError(e.message));const result=new URLSearchParams(window.location.search).get('social_oauth');if(result)setMessage(result==='connected'?'게시 계정을 연결했습니다. 게시 설정을 저장해 주세요.':'계정 연결에 실패했습니다. 앱의 콜백 주소·권한·테스터 설정을 확인하고 다시 연결하세요.')},[refresh])
    const pollingKey=JSON.stringify(headers)
    useEffect(()=>{
        const requestHeaders=JSON.parse(pollingKey)
        if(!pollingSessionAllowed(requestHeaders))return
        let active=true
        const stop=startVisiblePolling(async signal=>{
            const response=await fetch('/api/commerce/social/state',{headers:requestHeaders,signal,cache:'no-store'})
            if(response.status===401||response.status===403)throw denyPollingSession(requestHeaders)
            if(!response.ok)throw Error('게시 상태 조회 실패')
            const data=await response.json()
            if(active&&!signal.aborted)setJobs(data.jobs)
            return(data.jobs||[]).some((job:any)=>!['completed','failed','cancelled','manual_ready','awaiting_confirmation'].includes(job.state))?15000:60000
        },15000,{initialDelayMs:15000})
        const update=()=>stop.refresh()
        window.addEventListener('air:social-updated',update)
        return()=>{active=false;stop();window.removeEventListener('air:social-updated',update)}
    },[pollingKey])
    function reset(channel=selected,project=target,newSlot=''){setSlot(newSlot);setSaveNotice('');setSelected(channel);setTarget(project);setPreview(null);setEdit(null);setPreviewClean(true);setUploadConsent(false);setMusicConsent(false);setTik(t=>({...t,privacy_level:'',confirmed:false}))}
    async function run(task:()=>Promise<void>){if(busy)return;setBusy(true);setError('');setMessage('');try{await task();window.dispatchEvent(new Event('air:social-updated'))}catch(e){setError(e instanceof Error?e.message:'게시 요청을 확인하세요.')}finally{setBusy(false)}}
    async function loadPreview(){const r=await api('preview',{channel:selected,project_id:target,...(edit?{edit}:{})});setPreview(r);setEdit(r.content);setPreviewClean(true);setUploadConsent(false);setMusicConsent(false);setTik(t=>({...t,privacy_level:'',confirmed:false,commercial_disclosure:false,brand_content_toggle:false,brand_organic_toggle:false,is_aigc:r.settings.synthetic_media}))}
    const accounts=[...channels,...additional]
    const item=additional.find(c=>c.id===selected&&c.slot===slot)||channels.find(c=>c.id===selected)
    const profileList=accounts.filter(c=>c.id===selected)
    async function publishYoutube(){const r=await api('publish',{channel:'youtube',project_id:target,expected_revision:item.revision,confirmed:true});setMessage(r.job.state==='completed'?'이미 확인된 게시 결과를 불러왔습니다. 같은 최종 파일은 다시 업로드하지 않습니다.':'게시 작업을 접수했습니다. 화면을 닫아도 자동 업로드·결과 확인·알림이 이어집니다.');setPreview(null);setEdit(null);await refresh();return r}
    return<section className="space-y-6" aria-label="채널 자동 게시 설정"><div><h2 className="text-xl font-bold">채널 · 자동 게시</h2><p className="mt-2 text-sm leading-6 text-gray-400">최종 MP4가 저장된 쇼츠를 채널별로 준비하고 게시합니다. 자동 설정은 켠 이후 완성되는 쇼츠부터 적용됩니다. 기존 영상은 직접 선택해 미리보기와 게시를 요청할 수 있습니다.</p></div>
        {error&&<div role="alert" className="rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-200">{error}</div>}{message&&<p role="status" className="rounded-xl border border-violet-400/30 p-4 text-sm">{message}</p>}
        <ProjectPublishingMode projects={recent} api={api} projectId={projectId}/>
        <BatchPublisher headers={headers} accounts={accounts} projects={projects} projectId={projectId} api={api} jobs={jobs} refresh={refresh}/>
        <h3 className="text-lg font-bold">계정 연결 · 카테고리 설정</h3>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{SOCIAL_CHANNELS.map(c=><button type="button" key={c.id} onClick={()=>reset(c.id)} className={`rounded-xl border p-4 text-left ${selected===c.id?'border-violet-400 bg-violet-500/10':'border-white/10 bg-white/[.025]'}`}><span className="block font-semibold">{c.name}{c.mode!=='manual'&&' · '+accounts.filter(a=>a.id===c.id&&a.account).length+'개'}</span><span className="mt-2 block text-xs text-gray-400">{channels.find(a=>a.id===c.id)?.settings.daily_time?'매일 '+channels.find(a=>a.id===c.id).settings.daily_time+' · 한국 시간':metaChannel(c.id)?'매일 한 편 또는 완성 후 게시':c.mode==='automatic'?'완성 후 자동 게시':c.mode==='confirmation'?'영상별 확인 후 게시':'게시 초안·파일 준비'}</span></button>)}</div>
        {profileList.length>1&&<div className="flex flex-wrap gap-2">{profileList.map(c=><button key={c.slot||'primary'} type="button" className={item===c?button:secondary} onClick={()=>reset(selected,target,c.slot||'')}>{!c.slot?'기본 · ':''}{c.account?.name||'계정 연결'} · {c.settings.category||'미분류'}</button>)}</div>}
        {item?<ChannelForm key={selected+':'+item.slot+':'+item.account?.id+':'+item.revision+':'+item.app?.revision+':'+item.account?.revision} item={item} origin={origin} api={api} refresh={refresh} onError={setError} onSaved={setSaveNotice} onEditing={()=>setSaveNotice('')}/>:<p className="text-sm text-gray-400">설정을 불러오는 중…</p>}
        {saveNotice&&<p role="status" className="rounded-xl border border-emerald-400/20 p-3 text-sm text-emerald-300">{saveNotice}</p>}
        {!item?.slot&&<div className="space-y-4 rounded-2xl border border-white/10 p-4 sm:p-6"><h3 className="font-bold">완성 쇼츠 게시 · 미리보기</h3><p className="text-sm text-gray-400">1080×1920 · 180초 이하 · 128MB 이하의 최종 MP4를 사용합니다. 기존 롱폼과 음성은 변경하지 않습니다.</p><div className="flex flex-wrap gap-3"><select aria-label="게시할 쇼츠 프로젝트" className={field+' flex-1'} value={target} onChange={e=>reset(selected,e.target.value)}><option value="">완성 쇼츠 선택</option>{projects.map(p=><option key={p.id} value={p.id}>{p.topic_queue_id?'#'+p.topic_queue_id+' · ':''}{p.title}</option>)}{target&&!projects.some(p=>p.id===target)&&<option value={target}>현재 프로젝트</option>}</select><button type="button" className={button} disabled={busy||!target||!item?.settings.enabled} onClick={()=>void run(loadPreview)}>게시 미리보기</button>{selected==='youtube'&&<button type="button" className={button} disabled={busy||!target||!item?.settings.enabled} onClick={()=>void run(publishYoutube)}>저장 설정으로 유튜브 자동 업로드</button>}<button type="button" className={secondary} disabled={busy} onClick={()=>void run(refresh)}>새로고침</button></div>
            {preview&&<div className="grid gap-5 lg:grid-cols-[minmax(180px,260px)_1fr]"><PreviewVideo key={preview.source.asset_id} url={preview.source.video_url} headers={headers}/><div className="space-y-3"><p className="text-sm font-semibold">{preview.account?.name||item?.name} · {preview.source.duration.toFixed(1)}초{preview.settings.threads_text_only?' · 글만 게시':selected==='facebook'?' · 페이지에 공개 게시':''}</p><label className="block text-sm">게시 제목<input aria-label="최종 게시 제목" className={field+' mt-2'} value={edit?.title||''} maxLength={100} onChange={e=>{setEdit(v=>({...v!,title:e.target.value}));setPreviewClean(false)}}/></label><label className="block text-sm">게시 본문<textarea aria-label="최종 게시 본문" className={field+' mt-2 min-h-32'} value={edit?.body||''} maxLength={5000} onChange={e=>{setEdit(v=>({...v!,body:e.target.value}));setPreviewClean(false)}}/></label><p className="text-xs text-gray-400">{preview.content.caption.length}자 · {selected==='youtube'?({private:'비공개',public:'전체 공개',unlisted:'일부 공개'} as any)[preview.settings.privacy]:selected==='tiktok'?'게시물 공개 범위를 선택하세요':item?.mode==='manual'?'블로그 초안':'연결된 프로필에 게시'}</p>{!previewClean&&<button type="button" className={secondary} disabled={busy} onClick={()=>void run(loadPreview)}>변경 문구로 미리보기 갱신</button>}
                {selected==='tiktok'&&preview.creator&&<TikOptions {...{preview,tik,setTik,uploadConsent,setUploadConsent,musicConsent,setMusicConsent}}/>}
                <button type="button" className={button} disabled={busy||!previewClean||selected==='tiktok'&&(!tik.privacy_level||!uploadConsent||!musicConsent||tik.commercial_disclosure&&!tik.brand_organic_toggle&&!tik.brand_content_toggle||preview.source.duration>preview.creator.max_video_post_duration_sec)} onClick={()=>void run(async()=>{const r=await api('start',{preview_id:preview.preview_id,confirmed:true,...(selected==='tiktok'?{tiktok:{...tik,confirmed:true},upload_consent:uploadConsent,music_consent:musicConsent,branded_consent:tik.brand_content_toggle&&musicConsent}:{})});setMessage((SOCIAL_STATE_LABELS[r.job.state]||r.job.state)+' · '+r.job.detail);setPreview(null);setEdit(null);await refresh()})}>{item?.mode==='manual'?'게시용 초안·파일 준비':preview.settings.delay_minutes?`${preview.settings.delay_minutes}분 뒤 게시 예약`:'이 설정으로 게시 시작'}</button>
            </div></div>}
        </div>}
        <div className="space-y-3"><h3 className="font-bold">게시 이력 · 최근 50건</h3>{preservedHistory>0&&<p className="text-sm text-amber-200">이전 게시 이력 {preservedHistory}건은 원본을 보존하고 있습니다. 현재 연결 설정으로 내용을 읽을 수 없어 게시 결과를 확인할 수 없습니다.</p>}{!jobs.length&&!preservedHistory&&<p className="text-sm text-gray-400">게시 작업이 없습니다. 계정을 연결하고 자동 게시를 켜거나 완성 쇼츠를 선택하세요.</p>}{jobs.map(j=><article key={j.id} className="space-y-3 rounded-xl border border-white/10 p-4"><div className="flex flex-wrap justify-between gap-2"><p className="font-semibold">{SOCIAL_CHANNELS.find(c=>c.id===j.channel)?.name} · {j.source.title}</p><span className="text-sm text-violet-200">{SOCIAL_STATE_LABELS[j.state]||j.state}</span></div><p className="text-sm text-gray-400">{j.detail}</p>{j.channel==='youtube'&&<div className="text-xs leading-6 text-gray-400"><p>작업 ID: <span className="break-all font-mono">{j.id}</span></p>{j.remote.session_received&&<p>업로드 세션 접수됨 · 확인된 전송량 {j.remote.offset||0} / {j.source.size}바이트</p>}{j.remote.resume_status&&<p>업로드 상태 응답: HTTP {j.remote.resume_status}</p>}{j.remote.verified_at&&<p>실제 공개 범위: {({private:'비공개',unlisted:'일부 공개',public:'전체 공개'} as any)[j.remote.verified_privacy]||j.remote.verified_privacy} · 처리: {j.remote.verified_processing} · 확인: {new Date(j.remote.verified_at).toLocaleString('ko-KR')}</p>}{j.remote.verified_channel_id&&<p>확인 채널 ID: {j.remote.verified_channel_id}</p>}</div>}<p className="text-xs text-gray-500">{j.account?.name||'블로그 초안'} · {j.category&&j.category+' · '} {new Date(j.created_at).toLocaleString('ko-KR')}{j.state==='queued'&&` · 예정 ${new Date(j.due_at).toLocaleString('ko-KR')}`}</p><div className="flex flex-wrap gap-2">{j.remote.permalink&&<a className={secondary} target="_blank" rel="noreferrer" href={j.remote.permalink}>게시물 열기</a>}{j.state==='awaiting_confirmation'&&<button type="button" className={secondary} onClick={()=>{reset(j.channel,j.source.project_id);document.querySelector('[aria-label="채널 자동 게시 설정"]')?.scrollIntoView({block:'start'})}}>틱톡 게시 확인하기</button>}{['queued','uploading','processing','publishing','needs_reconcile'].includes(j.state)&&<button type="button" className={secondary} disabled={busy} onClick={()=>void run(async()=>{await api('process',{id:j.id,reconcile_now:true});await refresh()})}>결과 조회·진행</button>}{['queued','awaiting_confirmation','manual_ready'].includes(j.state)&&<button type="button" className={secondary} disabled={busy} onClick={()=>void run(async()=>{await api('cancel',{id:j.id,expected_revision:j.revision});await refresh()})}>대기 취소</button>}</div>
            {j.package&&<div className="space-y-3 rounded-xl bg-black/20 p-4"><p className="text-sm text-gray-400">{j.package.note}</p><h4 className="font-semibold">{j.package.title}</h4><p className="whitespace-pre-wrap break-words text-sm">{j.package.text}</p><div className="flex flex-wrap gap-2"><button type="button" className={secondary} onClick={()=>void run(async()=>{await navigator.clipboard.writeText(j.package.title+'\n\n'+j.package.text);setMessage('제목과 본문을 복사했습니다.')})}>글 복사</button><button type="button" className={secondary} onClick={()=>exportText(j.package.html,'blog-draft.html','text/html;charset=utf-8')}>HTML 내려받기</button><button type="button" className={secondary} onClick={()=>exportText(JSON.stringify(j.package,null,2),'blog-package.json','application/json')}>첨부 목록 내려받기</button><button type="button" disabled={busy} className={secondary} onClick={()=>void run(()=>download(headers,j.package.video_download,'shorts.mp4'))}>영상 내려받기</button><a className={secondary} href={j.package.editor_url} target="_blank" rel="noreferrer">블로그 편집기 열기</a>{j.package.images.map((im:any,index:number)=><button type="button" key={im.id} className={secondary} disabled={busy} onClick={()=>void run(()=>download(headers,im.url,`blog-image-${index+1}.png`))}>이미지 {index+1}</button>)}</div></div>}
        </article>)}</div>
    </section>
}

function ProjectPublishingMode({projects,api,projectId}:{projects:{id:string;title:string}[];api:Api;projectId?:string}){
    const [id,setId]=useState(projectId||'')
    const [state,setState]=useState<{manual:boolean;revision:number}|null>(null)
    const [error,setError]=useState(''),[busy,setBusy]=useState(false)
    useEffect(()=>{
        let active=true
        setState(null);setError('')
        if(id)void api('project-mode',{project_id:id}).then(r=>{if(active)setState(r)}).catch(e=>{if(active)setError(e.message)})
        return()=>{active=false}
    },[id,api])
    async function change(){
        if(!state)return
        setBusy(true);setError('')
        try{setState(await api('project-mode',{project_id:id,expected_revision:state.revision,manual:!state.manual}))}
        catch(e:any){setError(e.message)}finally{setBusy(false)}
    }
    return <details className="rounded-xl border border-white/10 p-4">
        <summary className="cursor-pointer font-semibold">완성 전 자동 게시 제외 {state?.manual&&'· 선택 게시만 적용 중'}</summary>
        <p className="mt-3 text-sm text-gray-300">인스타 전용 영상은 완성 전에 해당 프로젝트를 ‘선택 게시만’으로 설정하세요. 기본 계정의 완성 후 자동 게시에서 제외됩니다. 이미 전송한 작업이나 별도 예약은 변경되지 않습니다.</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
            <select aria-label="자동 게시 제외 프로젝트" className={field+' sm:max-w-sm'} value={id} disabled={busy} onChange={e=>{setState(null);setId(e.target.value)}}>
                <option value="">제작 중인 쇼츠 선택</option>
                {projects.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}
                {id&&!projects.some(p=>p.id===id)&&<option value={id}>현재 프로젝트</option>}
            </select>
            {state&&<><span role="status" className="text-sm text-violet-200">{state.manual?'선택 게시만 적용 중':'기본 자동 게시 설정 적용 중'}</span>
                <button type="button" disabled={busy} className={secondary} onClick={()=>void change()}>{state.manual?'다음 완성부터 기본 설정 사용':'이 프로젝트는 선택 게시만'}</button></>}
        </div>
        {error&&<p role="alert" className="mt-2 text-sm text-red-200">{error}</p>}
    </details>
}

type Destination={id:SocialChannel;name:string;slot?:string;revision:number;account:{id:string;name:string;revision:number;app_current:boolean};settings:SocialSettings}
const keyOf=(a:Destination)=>a.id+':'+a.account.id
function BatchPublisher({accounts,projects,projectId,api,headers,refresh,jobs}:{
    accounts:Destination[];projects:{id:string;title:string}[];projectId?:string;api:Api;headers:Record<string,string>;refresh:()=>Promise<void>;jobs:any[]
}){
    const [project,setProject]=useState(projectId||'')
    const [mode,setMode]=useState<'selected'|'instagram'>('selected')
    const [category,setCategory]=useState('')
    const [keys,setKeys]=useState<string[]>([])
    const [busy,setBusy]=useState(false),[error,setError]=useState('')
    const [batch,setBatch]=useState<any>(null),[results,setResults]=useState<any[]>([])
    const [edits,setEdits]=useState<Record<string,{title:string;body:string}>>({})
    const [consents,setConsents]=useState<Record<string,any>>({})
    const [dirty,setDirty]=useState(false)
    const connected=accounts.filter(a=>a.account)
    const eligible=connected.filter(a=>mode==='selected'||a.id==='instagram')
    const choices=eligible.filter(a=>!category||(a.settings.category||'미분류')===category)
    const ready=(a:Destination)=>a.account.app_current&&a.settings.enabled
    const selected=choices.filter(a=>ready(a)&&keys.includes(keyOf(a)))
    const selectedKeys=selected.map(keyOf)
    const signature=JSON.stringify([mode,project,selected.map(a=>[keyOf(a),a.slot,a.revision,a.account.revision])])
    const review=batch?.signature===signature?batch:null
    const source=review?.previews[0].source
    const existing=source?jobs.filter(j=>j.source.project_id===project&&j.source.sha256===source.sha256&&!['failed','cancelled'].includes(j.state)):[]
    const automatic=accounts.filter(a=>a.settings.enabled&&a.settings.auto_after_render)
    function reset(next:string[]=[]){
        setKeys(next);setBatch(null);setEdits({});setConsents({});setError('');setResults([]);setDirty(false)
    }
    async function prepare(){
        setBusy(true);setError('');setResults([])
        try{
            const targets=selected.map(a=>({channel:a.id,slot:a.slot,account_id:a.account.id,account_revision:a.account.revision,
                settings_revision:a.revision,edit:edits[keyOf(a)]}))
            const data=await api('batch/preview',{project_id:project,mode,targets})
            const next:Record<string,any>={},tik:Record<string,any>={}
            for(const v of data.previews){
                next[v.channel+':'+v.account.id]={title:v.content.title,body:v.content.body}
                if(v.channel==='tiktok')tik[v.preview_id]={upload_consent:false,music_consent:false,tiktok:{
                    privacy_level:'',confirmed:true,commercial_disclosure:false,disable_comment:true,disable_duet:true,
                    disable_stitch:true,brand_content_toggle:false,brand_organic_toggle:false,is_aigc:v.settings.synthetic_media}}
            }
            setBatch({...data,signature});setEdits(next);setConsents(tik);setDirty(false)
        }catch(e:any){setError(e.message)}finally{setBusy(false)}
    }
    function agreed(v:any){
        if(v.channel!=='tiktok')return true
        const c=consents[v.preview_id],t=c?.tiktok
        return c?.upload_consent&&c.music_consent&&t.privacy_level&&(!t.commercial_disclosure||t.brand_organic_toggle||t.brand_content_toggle)&&
            !(t.privacy_level==='SELF_ONLY'&&t.brand_content_toggle)&&v.source.duration<=v.creator.max_video_post_duration_sec
    }
    async function start(){
        if(!review||dirty||busy||!review.previews.every(agreed))return
        setBusy(true);setError('')
        try{
            const targets=review.previews.map((v:any)=>{
                const c=consents[v.preview_id]
                return{preview_id:v.preview_id,confirmed:true,...c,branded_consent:!!(c?.music_consent&&c.tiktok.brand_content_toggle)}
            })
            const data=await api('batch/start',{mode,batch_id:review.batch_id,confirmed:true,targets})
            reset();setResults(data.results)
            window.dispatchEvent(new Event('air:social-updated'))
            await refresh()
        }catch(e:any){setError(e.message+' 게시 이력을 확인하세요.')}finally{setBusy(false)}
    }
    return <fieldset disabled={busy} className="min-w-0 space-y-4 rounded-2xl border border-violet-400/30 bg-violet-500/5 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-lg font-bold">영상별 선택 게시</h3>
            <div className="flex gap-2">{(['selected','instagram'] as const).map(m=>
                <button type="button" key={m} aria-pressed={mode===m} className={mode===m?button:secondary}
                    onClick={()=>{if(mode!==m){setMode(m);setCategory('');reset()}}}>{m==='selected'?'여러 플랫폼':'인스타만'}</button>)}</div>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
            <label className="min-w-0 text-sm sm:col-span-2">완성 쇼츠
                <select aria-label="선택 게시 영상" className={field+' mt-2'} value={project} onChange={e=>{setProject(e.target.value);reset()}}>
                    <option value="">영상을 선택하세요</option>
                    {projects.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}
                    {project&&!projects.some(p=>p.id===project)&&<option value={project}>현재 프로젝트</option>}
                </select>
            </label>
            <label className="min-w-0 text-sm">카테고리
                <select aria-label="게시 계정 필터" className={field+' mt-2'} value={category} onChange={e=>{setCategory(e.target.value);reset()}}>
                    <option value="">전체 카테고리</option>
                    {[...new Set(eligible.map(a=>a.settings.category||'미분류'))].map(c=><option key={c}>{c}</option>)}
                </select>
            </label>
        </div>
        {automatic.length>0&&<p className="text-sm text-amber-200">완성 후 자동 게시 사용 중 · {automatic.map(a=>a.name).join(', ')}. 전용 영상은 완성 전에 위에서 ‘선택 게시만’을 설정하세요. 이미 전송된 게시물은 유지됩니다.</p>}
        {!choices.length?<p className="text-sm text-gray-300">아래에서 {mode==='instagram'?'인스타그램':'플랫폼'} 계정을 연결하고 카테고리와 채널 사용 설정을 저장하세요.</p>:<>
            <div className="flex flex-wrap items-center gap-2">
                <span className="mr-auto text-sm font-semibold">게시 대상 {selected.length}개</span>
                <div className="flex gap-2">
                    <button type="button" className={secondary} onClick={()=>reset(choices.filter(ready).map(keyOf))}>목록 전체 선택</button>
                    <button type="button" className={secondary} onClick={()=>reset()}>선택 해제</button>
                </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{choices.map(a=>{
                const k=keyOf(a),active=selectedKeys.includes(k)
                return <label key={k} className={'flex min-w-0 gap-3 rounded-xl border p-3 '+(active?'border-violet-400 bg-violet-500/15':'border-white/10')}>
                    <input type="checkbox" disabled={!ready(a)} checked={active} onChange={()=>reset(active?selectedKeys.filter(x=>x!==k):[...selectedKeys,k])}/>
                    <span className="min-w-0 break-words text-sm"><span className="block text-xs text-violet-200">{a.name} · {a.settings.category||'미분류'}</span>
                        {a.account.name} {a.account.id!==a.account.name&&<span className="text-xs text-gray-400">· {a.account.id.slice(-6)}</span>}
                        {!ready(a)&&<span className="block text-amber-200">{a.account.app_current?'채널 사용 꺼짐':'재연결 필요'}</span>}
                    </span>
                </label>
            })}</div>
            {!review&&<button type="button" className={button} disabled={!project||!selected.length||busy} onClick={()=>void prepare()}>선택 계정 미리보기</button>}
        </>}
        {review&&<div className="space-y-4">
            <h4 className="break-words font-bold">{source.title} · {source.duration.toFixed(1)}초</h4>
            <PreviewVideo url={source.video_url} headers={headers}/>
            {existing.length>0&&<p className="text-sm text-amber-200">이 영상의 기존 작업 · {existing.map((j:any)=>[j.channel,j.account?.name,SOCIAL_STATE_LABELS[j.state]].join(' ')).join(', ')}. 접수된 영상은 중복 등록하지 않습니다.</p>}
            {review.previews.map((v:any)=>{
                const k=v.channel+':'+v.account.id,c=consents[v.preview_id]
                const change=(patch:any)=>setConsents(old=>({...old,[v.preview_id]:{...old[v.preview_id],...patch}}))
                const edit=(patch:any)=>{setEdits(old=>({...old,[k]:{...old[k],...patch}}));setDirty(true)}
                return <div className="space-y-3 rounded-xl border border-white/10 bg-black/10 p-4 text-sm" key={v.preview_id}>
                    <strong>{SOCIAL_CHANNELS.find(a=>a.id===v.channel)?.name} · {v.account.name} · {v.settings.category||'미분류'}</strong>
                    <p className="break-all text-xs text-gray-300">{v.account.id} · {v.settings.delay_minutes?v.settings.delay_minutes+'분 뒤 예약':'즉시 접수'}
                        {v.channel==='youtube'&&' · '+({private:'비공개',unlisted:'일부 공개',public:'전체 공개'} as any)[v.settings.privacy]}
                        {v.channel==='threads'&&v.settings.threads_text_only&&' · 글만 게시'}{v.channel==='facebook'&&' · 페이지에 공개 게시'}{v.channel==='instagram'&&(v.settings.share_to_feed?' · 피드에도 공유':' · 릴스 게시')}</p>
                    <label className="block">게시 제목<input className={field+' mt-1'} maxLength={100} value={edits[k].title} onChange={e=>edit({title:e.target.value})}/></label>
                    <label className="block">게시 본문<textarea className={field+' mt-1'} rows={4} maxLength={5000} value={edits[k].body} onChange={e=>edit({body:e.target.value})}/></label>
                    {c&&!dirty&&<TikOptions preview={v} tik={c.tiktok} setTik={tiktok=>change({tiktok,upload_consent:false,music_consent:false})}
                        uploadConsent={c.upload_consent} setUploadConsent={upload_consent=>change({upload_consent})}
                        musicConsent={c.music_consent} setMusicConsent={music_consent=>change({music_consent})}/>}
                </div>
            })}
            {dirty?<button type="button" className={button} onClick={()=>void prepare()}>변경 문구로 다시 확인</button>:
            <button type="button" className={button} disabled={busy||!review.previews.every(agreed)} onClick={()=>void start()}>
                {mode==='instagram'?'인스타그램':'선택 계정'} {selected.length}개에 게시 시작</button>}
        </div>}
        {busy&&<p role="status">계정과 영상을 확인하고 있습니다…</p>}
        {error&&<p role="alert" className="break-words text-sm text-red-200">{error}</p>}
        {results.length>0&&<div role="status" className="space-y-1 text-sm">
            {results.map((r,i)=>{
                const entry=jobs.find(j=>j.id===r.job?.id)||r.job||r
                return <p key={i}>{SOCIAL_CHANNELS.find(a=>a.id===entry.channel)?.name} · {entry.account?.name} — {r.error||SOCIAL_STATE_LABELS[entry.state]||entry.state}</p>
            })}
        </div>}
    </fieldset>
}

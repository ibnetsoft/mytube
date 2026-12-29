'use client'
import type {CategorySelection} from '@/lib/videoCategories'
import {useCallback,useEffect,useRef,useState} from 'react'
import {Check,MapPin,Plane,RefreshCw,Youtube} from 'lucide-react'
import {SOCIAL_STATE_LABELS} from '@/lib/socialPublishing'
import type {TravelChannel} from '@/lib/stdShoppingSettings'
import {travelComplaintRule,travelReviewRule,type TravelReviews} from '@/lib/travelReviews'

type Photo={sha256:string;mime_type:string;url:string;thumb:string}
type Draft={url:string;platform:string;kind:string;name:string;description:string;photos:Photo[];reviews:TravelReviews}
type Channel={name:string;privacy:string;delay:number;target:TravelChannel}
type Run={id:string;title:string;state:string;stage:string;revision:number;detail:string;video_url?:string;upload:boolean;changed:boolean;platform:string;quality_notes:string[];youtube?:{state:string;detail:string;link?:string}}
const endpoint='/api/std/travel-shorts'
const label:Record<string,string>={script:'여행 대본',images:'사진 편집·Flow 영상',voice:'내레이션·자막',postproduction:'커버·편집',render:'MP4 제작',completed:'제작 완료',cancelled:'취소됨',cancelling:'취소 중',failed:'오류',waiting_input:'확인 필요',queued:'제작 대기',running:'제작 중',private:'비공개',unlisted:'일부 공개',public:'전체 공개'}
const input='block w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3 text-sm text-white outline-none focus:border-teal-300'
const button='rounded-xl bg-teal-300 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-teal-200 disabled:opacity-50'
const card='min-w-0 space-y-4 rounded-2xl border border-white/10 bg-[#191e27] p-5 sm:p-6'
async function read(r:Response){
    const data=await r.json()
    if(!r.ok)throw Error(data.error||'요청을 처리하지 못했습니다.')
    return data
}
export default function TravelShortsStudio({headers,selection}:{headers:Record<string,string>;selection?:CategorySelection}){
    const [url,setUrl]=useState(''),[draft,setDraft]=useState<Draft|null>(null),[selected,setSelected]=useState<string[]>([])
    const [files,setFiles]=useState<File[]>([]),[rights,setRights]=useState(false),[localSeconds,setSeconds]=useState(30)
    const seconds=selection?.length ?? localSeconds
    const quickSeconds=selection?.length ?? 30
    const [channel,setChannel]=useState<Channel|null>(null),[upload,setUpload]=useState('')
    const [items,setItems]=useState<Run[]>([]),[busy,setBusy]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('')
    const request=useRef({id:'',key:''}),lock=useRef(false),sequence=useRef(0)
    const refresh=useCallback(async()=>{
        const id=++sequence.current
        const data=await read(await fetch(endpoint,{headers,cache:'no-store'}))
        if(id===sequence.current){setChannel(data.channel);setItems(data.items)}
    },[headers])
    const running=items.some(r=>!['failed','waiting_input','cancelled','completed'].includes(r.state)||
        (r.state==='completed'&&r.upload&&!r.changed&&!['completed','failed','cancelled','needs_reconcile'].includes(r.youtube?.state||'')))
    useEffect(()=>{
        const reload=()=>refresh().catch(e=>setError(e.message))
        void reload()
        const timer=running?setInterval(()=>{if(!document.hidden)void reload()},15000):undefined
        return ()=>{clearInterval(timer);sequence.current++}
    },[refresh,running])
    async function post(body:unknown){
        return read(await fetch(endpoint,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)}))
    }
    async function run(title:string,task:()=>Promise<void>){
        if(lock.current)return
        lock.current=true;setBusy(title);setError('');setNotice('')
        try{await task()}catch(e){setError(e instanceof Error?e.message:'연결을 확인하세요.')}
        finally{setBusy('');lock.current=false}
    }
    function reset(){setDraft(null);setRights(false);setFiles([]);setUpload('');setSelected([]);setError('');setNotice('')}
    const count=selected.length+files.length
    const channelKey=channel?JSON.stringify(channel.target):''
    const uploading=!!upload&&upload===channelKey
    async function start(quick?:Draft){
        const source=quick||draft
        if(!source?.reviews?.eligible||(!quick&&(!rights||!count||count>8||upload&&!uploading)))throw Error('후기 기준과 사진, 최종 설정을 다시 확인하세요.')
        const photos:any[]=source.photos.filter(p=>quick||selected.includes(p.sha256)).map(({thumb,...p})=>p)
        if(!quick&&files.length){
            const {connection_id}=await post({action:'files',rights})
            for(const file of files){
                const form=new FormData();form.set('connection_id',connection_id);form.set('file',file)
                const h=new Headers(headers);h.delete('Content-Type')
                const photo=await read(await fetch('/api/commerce/source-photo',{method:'POST',headers:h,body:form}))
                photos.push({uploaded:true,sha256:photo.sha256,mime_type:photo.mime_type})
            }
        }
        const body={action:'start',category_selection:selection,url:source.url,name:source.name,description:source.description,photos,seconds:quick?quickSeconds:seconds,rights:!!quick||rights,confirmed:true,youtube:!quick&&uploading?channel!.target:null}
        const key=JSON.stringify(body)
        if(request.current.key!==key)request.current={key,id:crypto.randomUUID()}
        await post({...body,id:request.current.id})
        request.current={key:'',id:''}
        reset();setUrl('');setNotice('제작 요청을 접수했습니다. 아래에서 영상과 업로드 상태를 확인하세요.')
        await refresh()
    }
    return <section className="mx-auto w-full max-w-4xl space-y-5 pb-10 text-gray-100">
        <header className="flex items-center gap-4">
            <Plane className="shrink-0 text-teal-300" size={30}/>
            <div><h1 className="text-2xl font-bold">여행쇼츠</h1><p className="mt-1 text-sm text-gray-400">마이리얼트립 · 여기어때 상품을 9:16 세로 영상으로 만드세요.</p></div>
        </header>
        <form className={card} onSubmit={e=>{e.preventDefault();const quick=(e.nativeEvent as SubmitEvent).submitter?.id==='travel-quick';void run('상품과 사진 확인 중',async()=>{
            reset()
            const d:Draft=await post({action:'preview',url})
            if(!d.reviews?.eligible)throw Error(d.name+' · '+(d.reviews?.message||'후기를 확인할 수 없습니다.'))
            setDraft(d);setSelected(d.photos.map(p=>p.sha256))
            if(quick){
                setSeconds(30)
                if(!d.name.trim()||!d.description.trim()||!d.photos.length)throw Error('자동으로 확인하지 못한 상품 정보가 있습니다. 아래에서 보완해 주세요.')
                setBusy('사진 저장 및 여행쇼츠 제작 요청 중')
                await start(d)
            }
        })}}>
            <label htmlFor="travel-url" className="font-semibold">상품 상세 URL</label>
            <div className="text-sm leading-6 text-teal-200">
                <p>{travelReviewRule}</p>
                <p className="text-gray-300">{travelComplaintRule}</p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
                <input id="travel-url" required type="url" className={input+' min-w-0'} value={url} maxLength={2048} disabled={!!busy} placeholder="숙소 또는 투어 상세 페이지 주소를 붙여넣으세요" onChange={e=>{reset();setUrl(e.target.value)}}/>
                <button disabled={!!busy} className={button+' shrink-0'}>사진 선택 · 업로드 설정</button>
            </div>
            <p className="text-xs text-gray-400">단축 링크는 상세 페이지를 연 뒤 주소를 복사하세요. 날짜와 추적 매개변수는 제외됩니다.</p>
            <div className="rounded-xl bg-teal-300/5 p-4 text-sm leading-6">
                <strong className="text-teal-200">{quickSeconds}초 여행 브이로그 · 9:16 세로 MP4</strong>
                <p>이름을 숨긴 호기심 대본 → 원본 사진 기반 Flow 영상 {Math.ceil(quickSeconds/6)}컷 → 유니의 한국어 여성 내레이션 · 자막 · 배경음악</p>
                <p className="mt-2 text-xs text-gray-300">상품 사진 사용 권한이 있는 경우에만 시작하세요. Flow와 음성 생성 크레딧을 사용합니다. 자동 제작은 MP4만 저장하며 유튜브에 게시하지 않습니다.</p>
                <button type="submit" id="travel-quick" disabled={!!busy||!url.trim()} className={button+' mt-3 w-full'}>사진 사용 권한 확인 및 {quickSeconds}초 자동 제작</button>
            </div>
        </form>
        {draft&&<form onSubmit={e=>{e.preventDefault();void run('원본 저장 및 제작 요청 중',start)}}>
            <fieldset className={card} disabled={!!busy}>
                <div className="flex items-center gap-2 font-semibold text-teal-200"><MapPin size={18}/>{draft.platform} · {draft.kind}</div>
                <p className="text-sm text-teal-200">선정 기준 통과 · {draft.reviews.summary}</p>
                <label className="block text-sm">상품명<input required className={input+' mt-2'} maxLength={160} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
                <label className="block text-sm">소개할 내용<textarea required className={input+' mt-2'} rows={4} maxLength={4000} value={draft.description} placeholder="위치, 편의 시설, 여행 코스 등 확인된 내용을 입력하세요." onChange={e=>setDraft({...draft,description:e.target.value})}/></label>
                <div className="text-sm">원본 사진 선택 · {count}/8장</div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {draft.photos.map((p,i)=>{
                        const checked=selected.includes(p.sha256)
                        return <button key={p.sha256} type="button" aria-label={'원본 사진 '+(i+1)} aria-pressed={checked}
                            onClick={()=>setSelected(checked?selected.filter(s=>s!==p.sha256):[...selected,p.sha256])}
                            className={'relative overflow-hidden rounded-xl border-2 bg-black/20 '+(checked?'border-teal-300':'border-transparent opacity-50')}>
                            <img alt="" className="aspect-video w-full object-contain" src={p.thumb}/>
                            {checked&&<Check size={20} className="absolute right-1 top-1 rounded-full bg-teal-300 p-0.5 text-black"/>}
                        </button>
                    })}
                </div>
                <label className="block text-sm text-gray-300">내 사진 추가 · 각 4MB 이하, 짧은 변 256px 이상
                    <input className="mt-2 block w-full text-xs" type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={e=>setFiles(Array.from(e.target.files||[]))}/>
                </label>
                <div className={selection ? 'hidden' : 'flex flex-wrap items-center gap-2 text-sm'}>목표 길이
                    {[15,30,45].map(n=><button key={n} type="button" aria-pressed={seconds===n} className={'rounded-lg border px-4 py-2 '+(seconds===n?'border-teal-300 text-teal-200':'border-white/15')} onClick={()=>setSeconds(n)}>{n}초</button>)}
                </div>
                <p className="text-sm leading-6 text-gray-300">한국어 여행 소개 · 한국 시청자 · 현대 · 단편 1편 · 1080×1920<br/>원본 사진 기반 Flow 영상 {Math.ceil(seconds/6)}컷 · 유니 여성 음성 · 자막 · 오리지널 배경음악 (생성 크레딧 사용)<br/>대본과 내레이션, 자막, 커버를 만들고 MP4로 저장합니다. 가격과 예약 가능 여부는 안내하지 않습니다.</p>
                <div className="space-y-3 rounded-xl bg-black/20 p-4 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2"><span className="flex items-center gap-2"><Youtube className="text-red-400" size={20}/>유튜브</span><a className="text-teal-200 underline" href="/std?tab=settings&settings_tab=publishing" target="_blank" rel="noreferrer">채널 설정 ↗</a></div>
                    {channel?<label className="block"><input type="checkbox" checked={uploading} onChange={e=>setUpload(e.target.checked?channelKey:'')}/> 완성 후 {channel.name}에 업로드 · {label[channel.privacy]} · {channel.delay?channel.delay+'분 뒤':'즉시'}</label>:
                        <p className="text-gray-300">채널 설정에서 계정을 연결하고 채널 사용과 완성 후 자동 게시를 켠 뒤 아래 새로고침을 누르세요. 이 설정은 다른 자동 게시 대상 쇼츠에도 적용됩니다.</p>}
                    {upload&&!uploading&&<button className="text-amber-200" type="button" onClick={()=>setUpload('')}>설정이 변경되었습니다. 저장만 하려면 여기를 누르세요.</button>}
                </div>
                <label className="block text-sm"><input type="checkbox" required checked={rights} onChange={e=>setRights(e.target.checked)}/> 상품 정보와 원본 사진을 확인했고, 선택한 용도로 사용할 권한이 있습니다.</label>
                <button className={button+' w-full'} disabled={!rights||count<1||count>8||!!upload&&!uploading}>{uploading?'여행쇼츠 제작 및 유튜브 '+label[channel!.privacy]+' 업로드 시작':'여행쇼츠 제작 시작 · MP4만 저장'}</button>
            </fieldset>
        </form>}
        {(busy||notice)&&<p role="status" className="text-sm text-teal-200">{busy||notice}</p>}
        {error&&<p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
        <div className={card}>
            <div className="flex items-center justify-between"><h2 className="font-semibold">여행쇼츠 제작 내역</h2><button disabled={!!busy} className="flex items-center gap-2 text-sm" onClick={()=>void run('상태 확인 중',refresh)}><RefreshCw size={14}/>새로고침</button></div>
            {!items.length&&<p className="text-sm text-gray-400">아직 제작한 여행쇼츠가 없습니다.</p>}
            {items.map(r=><article key={r.id} className="space-y-2 border-t border-white/10 pt-4 text-sm">
                <h3 className="font-semibold">{r.title}</h3>
                <p className="text-gray-300">{r.platform} · {label[r.state]||r.state} {r.state==='running'&&label[r.stage]} · {r.detail}</p>
                {r.video_url&&<a className="inline-block text-teal-200 underline" href={r.video_url} target="_blank" rel="noreferrer">완성 MP4 열기</a>}
                {r.quality_notes?.length>0&&<details><summary>검수 메모</summary>{r.quality_notes.join(' · ')}</details>}
                {r.upload&&<p>유튜브 · {r.youtube?(SOCIAL_STATE_LABELS[r.youtube.state]||r.youtube.state)+' '+r.youtube.detail:r.changed?'채널 설정 변경 · 게시 설정 확인 필요':r.video_url?'업로드 접수 확인 중':r.state==='cancelled'?'취소됨':'제작 완료 후 업로드'}
                    {r.youtube?.link&&<a className="ml-2 text-teal-200 underline" target="_blank" rel="noreferrer" href={r.youtube.link}>유튜브에서 보기</a>}</p>}
                {['failed','waiting_input','queued','running'].includes(r.state)&&<div className="flex gap-4">
                    {(['failed','waiting_input'].includes(r.state)?['retry','cancel']:['cancel']).map(action=><button key={action} disabled={!!busy} className="underline" onClick={()=>void run('작업 갱신 중',async()=>{await post({action,id:r.id,expected_revision:r.revision});await refresh()})}>{action==='retry'?'이어서 제작':'제작 취소'}</button>)}
                </div>}
            </article>)}
        </div>
    </section>
}

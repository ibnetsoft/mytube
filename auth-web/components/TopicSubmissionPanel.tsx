'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import {startVisiblePolling,pollingSessionAllowed,denyPollingSession} from '@/lib/stdVisiblePolling'
import { topicUiText } from '@/lib/topicUiText'
import { defaultVideoCategories, workflow, type CategorySelection, type VideoCategory } from '@/lib/videoCategories'
import VideoCategoryInputs from './VideoCategoryInputs'
import VideoCatalog from './VideoCatalog'
import Image from 'next/image'
import Link from 'next/link'
import TopicYoutubeExplorer from './TopicYoutubeExplorer'
import ShoppingShortsPlanner from './ShoppingShortsPlanner'
import TravelLongformStudio from './TravelLongformStudio'
import TravelShortsStudio from './TravelShortsStudio'
import ShoppingShortsStudio from './ShoppingShortsStudio'
import ForeignShortsStudio from './ForeignShortsStudio'
import PoliticalShortsStudio from './PoliticalShortsStudio'
import ScreenReviewStudio from './ScreenReviewStudio'
import NewsLongformStudio from './NewsLongformStudio'
import { SHORTS_STRUCTURES } from '@/lib/stdShortsProduction'
import { SHORTS_RESOURCE_CATEGORIES, SHORTS_RESOURCE_SOURCE } from '@/lib/shortsResources'

const imageStyles = [
    { key: 'jidaigeki_cel', name: '일본 옛날이야기 · 시대극 애니메이션' },
    { key: 'jp_domestic_watercolor', name: '일본사건 · 현대 애니메이션' },
    { key: 'sumi_e_ukiyo_e', name: '다큐멘터리 · 수묵화/우키요에' },
    { key: 'realistic', name: '실사' },
    { key: 'cinematic', name: '시네마틱' },
    { key: 'anime', name: '애니메이션' },
    { key: 'ghibli', name: '지브리' },
    { key: 'webtoon', name: '웹툰' },
    { key: 'korean_webtoon', name: '한국 웹툰' },
    { key: 'wuxia_webtoon', name: '무협 웹툰' },
    { key: '3d', name: '3D' },
    { key: 'minimal', name: '미니멀' },
    { key: 'wimpy', name: '윔피' },
]

type Item = { id: string; title: string; status: string; review_note: string; created_at: string; job_status: string | null; ae_scene_delivery: 'gcs'; content_type?: 'shopping_shorts'; product_url?: string; job_stage?: string | null; job_error?: string | null }
const statuses: Record<string, string> = { pending: '승인 대기', approved: '승인됨', rejected: '반려', queued: '실행 대기', running: '대본 작성 중', failed: '작성 실패', interrupted: '작업 중단', awaiting_approval: '대본 검토 대기', approved_pending_repair: '대본 승인됨', completed: '대본 작업 완료' }
export default function TopicSubmissionPanel({ headers, locale = 'ko', tools = false, onWorkspace, onCatalog }: { onCatalog?:()=>void; onWorkspace?:()=>void; tools?:boolean; headers: Record<string, string>; locale?: string }) {
    const ui = (text: string) => topicUiText(locale, text)
    const [items, setItems] = useState<Item[]>([])
    const [categories, setCategories] = useState<{ id: number; name: string }[]>([])
    const [images, setImages] = useState<{ name: string; data: string }[]>([])
    const [nonverbal, setNonverbal] = useState(false)
    const [documentary, setDocumentary] = useState(false)
    const [videoMode, setVideoMode] = useState<'longform' | 'shorts' | 'travel_longform' | 'travel_shorts' | 'shopping_shorts' | 'foreign_shorts' | 'political_shorts' | 'news_longform'>('longform')
    const [showSettings,setShowSettings]=useState(tools)
    const [catalog, setCatalog] = useState(defaultVideoCategories)
    const [selectedCategory, setSelectedCategory] = useState<VideoCategory | null>(null)
    const [selection,setSelection] = useState<CategorySelection | undefined>()
    const [catalogError, setCatalogError] = useState('')
    const [catalogPending,setCatalogPending]=useState(true)
    const [catalogAttempt,setCatalogAttempt]=useState(0)
    const catalogHeaders = JSON.stringify(headers)
    useEffect(() => {
        const controller = new AbortController()
        async function loadCatalog() {
            const res = await fetch('/api/std/video-categories', { headers: JSON.parse(catalogHeaders), cache: 'no-store', signal: controller.signal })
            if (!res.ok) throw Error()
            const data = await res.json()
            if (controller.signal.aborted) return
            setCatalog(data.categories); setCatalogError('')
            const query=new URLSearchParams(window.location.search)
            const requested=query.get('video_mode') ?? (query.get('tab')==='travel_longform'?'travel_longform':query.get('tab')==='travel_shorts'?'travel_shorts':query.has('autopilot_job')?'shopping_shorts':'')
            if(requested==='travel_longform'){const c=data.categories.find((c:VideoCategory)=>workflow(c)==='travel_longform');if(c)chooseCategory(c);else{setVideoMode(requested);setShowSettings(true)}}
            else if(requested==='screen_review'||requested==='travel_shorts'||requested==='shopping_shorts'){
                const c=data.categories.find((c:VideoCategory)=>workflow(c)===(requested==='screen_review'?'review':requested==='travel_shorts'?'travel':'shopping'))
                if(c) chooseCategory(c)
            } else if(requested==='news_longform'||requested==='political_shorts'){setVideoMode(requested);setShowSettings(true)}
        }
        setCatalogPending(true)
        setCatalogError('')
        loadCatalog().catch(() => {
            if (!controller.signal.aborted) setCatalogError('추가 카테고리와 예약 상태를 확인하지 못했습니다. 기본 카테고리만 표시합니다.')
        }).finally(()=>{if(!controller.signal.aborted)setCatalogPending(false)})
        return () => controller.abort()
    }, [catalogHeaders,catalogAttempt])
    const webtoon = selectedCategory?.format === 'longform' && ['롱폼웹툰','무협 웹툰'].includes(selectedCategory.name)
    function chooseCategory(category: VideoCategory) {
        setSelection(category.form ? { name:category.name,format:category.format,revision:category.revision,style:category.form.styles[0],length:category.form.lengths[0],answers:category.form.fields.map(()=>'') } : undefined)
        setShowSettings(true); setError('');setNotice('');setSelectedCategory(category)
        setResourceId(''); setNonverbal(false); setDocumentary(false); setImages([])
        if (workflow(category)==='travel_longform'){setSelection(undefined);setVideoMode('travel_longform')}
        else if (workflow(category)==='travel') setVideoMode('travel_shorts')
        else if (workflow(category)==='shopping') setVideoMode('shopping_shorts')
        else if(workflow(category)==='news')setVideoMode('news_longform')
        else setVideoMode(category.format)
    }
    const shorts = !['longform','news_longform','travel_longform'].includes(videoMode)
    const shopping = videoMode === 'shopping_shorts'
    const foreign = videoMode === 'foreign_shorts'
    const political = videoMode === 'political_shorts'
    const news = videoMode === 'news_longform'
    const [resourceId, setResourceId] = useState('')
    const resource = videoMode === 'shorts' ? SHORTS_RESOURCE_CATEGORIES.find(item => item.id === resourceId) : undefined
    const [busy, setBusy] = useState(false)
    const [reading, setReading] = useState(false)
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [loading, setLoading] = useState(true)
    const submission = useRef({ key: '', body: '' })
    const inFlight = useRef(false)
    const topicForm = useRef<HTMLFormElement>(null)
    const headerKey=JSON.stringify(headers),currentHeaders=useRef(headerKey)
    currentHeaders.current=headerKey
    const load = useCallback(async (signal?:AbortSignal) => {
        try {
            const requestHeaders=JSON.parse(headerKey)
            const res = await fetch('/api/std/topic-submissions', { headers:requestHeaders,signal:signal||AbortSignal.timeout(20000),cache:'no-store' })
            if(res.status===401||res.status===403)throw denyPollingSession(requestHeaders)
            const data = await res.json()
            if (!res.ok) throw new Error(data.error)
            if(!signal?.aborted&&currentHeaders.current===headerKey){setItems(data.items);setCategories(data.categories||[]);setError('')}
            return(data.items||[]).some((item:Item)=>['queued','running','approved'].includes(item.job_status||item.status))?15000:60000
        } catch (e) {
            if(!signal?.aborted&&currentHeaders.current===headerKey)setError(e instanceof Error ? e.message : '목록 조회 실패')
            if(signal)throw e
            return 60000
        }
        finally { if(currentHeaders.current===headerKey)setLoading(false) }
    }, [headerKey])
    useEffect(() => {
        if(!pollingSessionAllowed(JSON.parse(headerKey)))return
        return startVisiblePolling(load,15000)
    }, [load,headerKey])
    const input = 'mt-2 w-full rounded-lg border border-white/15 bg-[#11141a] p-3 text-sm text-gray-100'
    async function selectImages(files: FileList | null) {
        if (!files) return
        setReading(true); setError('')
        try {
            if (files.length > 3) throw new Error('이미지는 최대 3장입니다.')
            const result = await Promise.all(Array.from(files).map(async file => {
                if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 512000) throw new Error('PNG/JPEG/WebP 이미지, 장당 500KB 이하로 선택하세요.')
                const data = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(file)
                })
                return { name: file.name.slice(0, 120), data }
            }))
            setImages(result)
        } catch (e) { setImages([]); setError(e instanceof Error ? e.message : '이미지 읽기 실패') }
        finally { setReading(false) }
    }
    if(!showSettings) return <VideoCatalog pending={catalogPending} retry={()=>setCatalogAttempt(v=>v+1)} items={catalogError?defaultVideoCategories:catalog} choose={chooseCategory} error={catalogError} notice={notice}/>
    const review = selectedCategory && workflow(selectedCategory)==='review'
    const japanese=selectedCategory?.name==='일본 중장년 반전극'
    return <section lang={locale} className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-8 select-text">
        <button type="button" className="text-sm text-teal-200" onClick={()=>{if(onCatalog)return onCatalog();setShowSettings(false);setSelectedCategory(null);setSelection(undefined)}}>← 카테고리 목록</button>
        <div><h1 className="text-2xl font-semibold">{selectedCategory?selectedCategory.name:videoMode==='travel_longform'?'여행롱폼':news?'뉴스 URL 롱폼':political?'정치 뉴스 쇼츠':foreign?'해외 영상 쇼츠 재편집':ui(shopping?'쇼핑 쇼츠':'토픽 등록')}</h1><p className="mt-2 text-gray-400">{videoMode==='travel_longform'?'숙소 주소 하나로 주변을 여행하고 하루를 마무리하는 브이로그를 만듭니다.':review?'작품 제목으로 한국어 리뷰 영상을 완성하거나 직접 편집하세요.':news?'뉴스 기사 URL로 가로형 롱폼 영상을 자동 제작합니다.':political?'공식 자료와 허용된 공공영상·자체 그래픽으로 정치 뉴스 쇼츠를 제작합니다.':foreign?'채널·영상 URL과 출력 언어를 선택해 원본 영상으로 쇼츠를 재편집합니다.':ui(shopping?'상품 URL과 제작 설정을 확인하고 시작하면 최종 MP4까지 자동 제작합니다.':'이야기와 참고 자료를 등록하세요. 검토·승인 후 대본 작성을 시작합니다.')}</p></div>
        {error && <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-red-300">{ui(error)}</p>}
        {notice && <p role="status" className="rounded-lg bg-emerald-500/10 p-3 text-emerald-300">{notice}</p>}
        {!selectedCategory && <>
        {onWorkspace&&<button type="button" onClick={onWorkspace} className="rounded-lg border border-white/20 px-4 py-2">전체 작업 공간 열기 →</button>}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-300/25 bg-amber-300/5 p-5">
            <div><h2 className="font-semibold">2D 밈 애니메이션</h2><p className="mt-1 text-sm text-gray-400">캐릭터 연기·표정·자막을 음악 박자에 맞춰 편집하고 영상 파일로 출력합니다.</p></div>
            <Link href="/std/meme-animation" target="_blank" rel="noopener noreferrer" className="rounded-lg bg-amber-300 px-4 py-2.5 text-sm font-bold text-slate-950">밈 애니메이션 만들기 ↗</Link>
        </div>
        <label className="block rounded-xl border border-white/10 bg-[#191e27] p-4">{ui('영상 모드·비율')}<select aria-label="토픽 영상 모드" value={videoMode} onChange={e=>{ setSelection(undefined); setSelectedCategory(null); setVideoMode(e.target.value as typeof videoMode) }} className={input}><option value="travel_longform">여행롱폼 · 16:9</option><option value="news_longform">뉴스 URL 롱폼 자동 제작 · 16:9</option><option value="longform">{ui('롱폼')} · 16:9</option><option value="shorts">{ui('쇼츠')} · 9:16</option><option value="shopping_shorts">{ui('쇼핑 쇼츠')} · 9:16</option><option value="travel_shorts">여행쇼츠 · 9:16</option><option value="foreign_shorts">해외 영상 쇼츠 재편집 · 한국어/일본어</option><option value="political_shorts">정치 뉴스 쇼츠 · 공공영상/자체 그래픽</option></select></label>
        </>}
        {selection && selectedCategory?.form && <VideoCategoryInputs category={selectedCategory} selection={selection} onChange={setSelection}/>}
        {videoMode==='travel_longform'?<TravelLongformStudio headers={headers}/>:review && selection ? <ScreenReviewStudio headers={headers} selection={selection}/>:videoMode==='travel_shorts'?<TravelShortsStudio selection={selection} headers={headers}/>:news?<NewsLongformStudio headers={headers} selection={selection}/>:political?<PoliticalShortsStudio headers={headers}/>:foreign?<ForeignShortsStudio headers={headers}/>:shopping?<ShoppingShortsStudio selection={selection} headers={headers} locale={locale}/>:<><TopicYoutubeExplorer locale={locale} headers={headers} disabled={busy} onSelect={video => {
            const form = topicForm.current
            const url = form?.elements.namedItem('youtube_url') as HTMLInputElement | null
            const title = form?.elements.namedItem('title') as HTMLInputElement | null
            if (url) url.value = video.url
            if (title && !title.value.trim()) title.value = video.title.slice(0, 200)
            setNotice(`${ui('참고 영상을 선택했습니다')}: ${video.title}`)
            url?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }} />
        <form key={selectedCategory ? selectedCategory.format + selectedCategory.name : videoMode} ref={topicForm} className="rounded-xl border border-white/10 bg-[#191e27] p-5 space-y-5" onSubmit={async event => {
            event.preventDefault(); if (inFlight.current || reading) return
            const form = event.currentTarget
            const data = Object.fromEntries(new FormData(form).entries()); delete data.images
            let shoppingAssets
            try { shoppingAssets=shopping&&data.shopping_asset_selection ? JSON.parse(String(data.shopping_asset_selection)) : undefined }
            catch { setError('쇼핑 모델·착장 템플릿 선택을 확인하세요.'); return }
            const body = JSON.stringify({ ...data, category_selection:selection, language: documentary && !resource ? 'ja' : data.language,
                production_mode: resource || documentary ? 'standard' : data.production_mode,
                ...(resource ? { image_style:resource.image_style, shorts_resource:{version:1,category_id:resource.id,source_sha256:resource.source_sha256} } : {}),
                ae_scene_delivery: 'gcs', input_language: locale, duration_minutes: Number(data.duration_minutes), character_images: images,
                ...(shorts ? { output_format: {version:1,mode:'shorts',aspect_ratio:'9:16'}, shorts_production: {version:1,target_seconds:Number(data.target_seconds),structure:shopping ? data.shopping_structure : data.shorts_structure} } : {}),
                ...(shopping ? { content_type: 'shopping_shorts', shopping_production:{version:1,format:data.shopping_format,visual_style:data.shopping_visual_style}, ...(shoppingAssets ? {shopping_asset_selection:shoppingAssets} : {}) } : {}) })
            if (submission.current.body !== body) submission.current = { key: crypto.randomUUID(), body }
            inFlight.current = true; setBusy(true); setError(''); setNotice('')
            try {
                const res = await fetch('/api/std/topic-submissions', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', 'Idempotency-Key': submission.current.key }, body })
                const result = await res.json(); if (!res.ok) throw new Error(result.error)
                form.reset(); setImages([]); setNonverbal(false); setDocumentary(false); setVideoMode('longform'); setSelection(undefined); setSelectedCategory(null); setResourceId(''); submission.current = { key: '', body: '' }
                setShowSettings(false);setNotice(ui('토픽을 등록했습니다. 승인 대기 중입니다.')); await load()
            } catch (e) { setError(e instanceof Error ? e.message : '등록 실패') }
            finally { inFlight.current = false; setBusy(false) }
        }}>
            <fieldset disabled={busy} className="space-y-5">
                {videoMode === 'shorts' && !selection && <div className="space-y-3 rounded-xl border border-cyan-400/25 bg-cyan-400/5 p-4">
                    <label className="block">쇼츠 생성 카테고리<select aria-label="쇼츠 생성 카테고리" value={resourceId} onChange={event=>{
                        const id=event.target.value;setResourceId(id);setNonverbal(false);setDocumentary(false)
                        const selected=SHORTS_RESOURCE_CATEGORIES.find(item=>item.id===id)
                        const form=topicForm.current
                        if(selected && form){
                            const structure=form.elements.namedItem('shorts_structure') as HTMLSelectElement | null
                            if(structure)structure.value=selected.structure
                            const mode=form.elements.namedItem('production_mode') as HTMLSelectElement | null
                            if(mode)mode.value='standard'
                        }
                    }} className={input}><option value="">기본 쇼츠 · 직접 설정</option>{SHORTS_RESOURCE_CATEGORIES.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
                    <p className="text-sm text-gray-300">{resource ? `${resource.label} · 세로 9:16 · 1080×1920. 선택한 제작 지침을 대본·이미지·연출 준비에 적용합니다.` : '설명형·화이트보드·3D·패럴랙스 등 12가지 리소스 카테고리를 선택하세요.'}</p>
                    <a href={SHORTS_RESOURCE_SOURCE} target="_blank" rel="noopener noreferrer" className="text-xs text-cyan-200 underline">원본 제작 리소스</a>
                </div>}
                {shopping && <ShoppingShortsPlanner headers={headers} locale={locale} busy={busy}/>}
                {shorts && <div className="grid gap-4 rounded-lg border border-cyan-500/30 p-4 sm:grid-cols-2">
                    <label hidden={!!selection}>{ui('목표 길이 (초)')}<input aria-label="쇼츠 목표 길이" name="target_seconds" type="number" min={10} max={180} step={1} defaultValue={60} required className={input}/></label>
                    {!shopping && <label>{ui('대본 구성')}<select name="shorts_structure" className={input}>{Object.entries(SHORTS_STRUCTURES).map(([key,label])=><option key={key} value={key}>{ui(label)}</option>)}</select></label>}
                    <p className="text-xs text-gray-400 sm:col-span-2">{ui('도입 훅 → 핵심 전개 → 결말로 구성합니다. 목표 길이는 기획값이며 실제 음성 길이는 녹음 후 확인합니다.')}</p>
                </div>}
                <p className="text-sm text-gray-400">{ui('입력 내용은 태국어·베트남어로 작성할 수 있습니다. 최종 대본은 선택한 대본 언어로 각색합니다.')}</p>
                <label className="block">{ui('토픽 제목 *')}<input name="title" required maxLength={200} className={input} placeholder={ui('이야기의 제목')} /></label>
                <label className="block">{ui('유튜브 URL')}<input name="youtube_url" type="url" maxLength={2048} className={input} placeholder="https://www.youtube.com/watch?v=..." /></label>
                <label className="block">{ui(documentary ? '다룰 인물·시기·핵심 질문 *' : '스토리 개략적인 내용 *')}<textarea name="story" maxLength={2500} rows={5} className={input} placeholder={ui(documentary ? '다룰 인물, 시대와 지역, 확인하고 싶은 역사적 선택과 그 결과를 적어주세요.' : '주요 사건, 갈등, 반전과 원하는 결말을 적어주세요.')} /></label>
                <div className="grid gap-4 sm:grid-cols-2">
                    <label>{ui('캐릭터 설명')}<textarea name="character_notes" maxLength={1500} rows={4} className={input} placeholder={ui('이름, 성격, 관계, 말투와 이미지별 캐릭터 이름')} /></label>
                    <label>{ui('캐릭터 이미지')}<input name="images" type="file" multiple accept="image/png,image/jpeg,image/webp" className={input} disabled={reading} onChange={e => void selectImages(e.target.files)} /><span className="block mt-2 text-gray-400">{ui('최대 3장 · 장당 500KB · PNG/JPEG/WebP')}</span></label>
                </div>
                {images.length > 0 && <div className="flex gap-3 flex-wrap">{images.map((image, i) => <figure key={i}><img src={image.data} alt={image.name} className="h-28 w-28 rounded-lg object-contain bg-black/20" /><figcaption className="max-w-28 truncate mt-1">{image.name}</figcaption></figure>)}</div>}
                <div className="grid gap-4 sm:grid-cols-3">
                    {selection?<input type="hidden" name="category" value={selection.name}/>:shopping?<input type="hidden" name="category" value="쇼핑 쇼츠"/>:<label>{ui('카테고리 *')}<select name="category" required defaultValue={selectedCategory?.name || ''} className={input} onChange={event=>{
                        if (['웹툰','무협 웹툰'].includes(event.target.value) && !nonverbal && topicForm.current) {
                            setDocumentary(false)
                            const radio = topicForm.current.querySelector<HTMLInputElement>(`input[name="image_style"][value="${event.target.value==='웹툰'?'webtoon':'wuxia_webtoon'}"]`)
                            if (radio) radio.checked = true
                            return
                        }
                        if(event.target.value!=='일본사건' || nonverbal || !topicForm.current)return
                        setDocumentary(false)
                        const form=topicForm.current
                        const set=(name:string,value:string)=>{const el=form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;if(el)el.value=value}
                        set('language','ja');set('setting_country',ui('일본'));set('production_mode','standard');set('era_region',ui('현대 일본 · 도쿄 근교 주거지역'))
                        const radio=form.querySelector<HTMLInputElement>('input[value="jp_domestic_watercolor"]');if(radio)radio.checked=true
                    }}><option value="" disabled>{categories.length ? ui('카테고리를 선택하세요') : ui('카테고리 불러오는 중…')}</option>{selectedCategory && !categories.some(c => c.name === selectedCategory.name) && <option value={selectedCategory.name}>{selectedCategory.name}</option>}{categories.map(category => <option key={category.id} value={category.name}>{ui(category.name)}</option>)}</select></label>}
                    {!shorts && !selection && <label>{ui('분량 (분)')}<input name="duration_minutes" type="number" required readOnly={documentary} min={1} max={nonverbal ? 10 : 60} defaultValue={15} className={input} /></label>}
                    <label>{ui(nonverbal ? '기획 설명 언어' : '대본 언어')}<select name="language" defaultValue={japanese?'ja':'ko'} disabled={documentary} className={input} onChange={event => {
                        if (event.currentTarget.value !== 'ja') return
                        const form = event.currentTarget.form
                        const country = form?.elements.namedItem('setting_country') as HTMLInputElement | null
                        const era = form?.elements.namedItem('era_region') as HTMLInputElement | null
                        if (country?.value === ui('한국')) country.value = ui('일본')
                        if (era?.value === ui('현대 지방 소도시')) era.value = ui('시대 미상 · 자막·원전 근거 우선')
                    }}><option value="ko">{ui('한국어')}</option><option value="en">{ui('영어')}</option><option value="ja">{ui('일본어')}</option><option value="es">{ui('스페인어')}</option></select></label>
                    <label>{ui('배경 국가 *')}<input name="setting_country" readOnly={documentary} required defaultValue={ui(japanese?'일본':'한국')} maxLength={80} className={input} /></label>
                    <label>{ui('시대·지역 *')}<input name="era_region" required defaultValue={selectedCategory?.name==='한국사 실화 다큐'?'':ui(japanese?'현대 일본':'현대 지방 소도시')} maxLength={120} className={input} /></label>
                    <label>{ui('제작 모드')}<select name="production_mode" defaultValue={webtoon ? 'moving_comic' : 'standard'} disabled={documentary || !!resource} className={input} onChange={event => {
                        const enabled = event.target.value === 'nonverbal_preschool'; setNonverbal(enabled)
                        if (enabled) setDocumentary(false)
                        if (enabled && topicForm.current) {
                            const form=topicForm.current
                            const duration=form.elements.namedItem('duration_minutes') as HTMLInputElement
                            if (duration && Number(duration.value)>10) duration.value='3'
                            const anime=form.querySelector<HTMLInputElement>('input[name="image_style"][value="anime"]')
                            if(anime)anime.checked=true
                        }
                    }}><option value="standard">{ui('기존 영상')}</option><option value="moving_comic">{ui('무빙툰')}</option><option value="nonverbal_preschool">{ui('논버벌 유아 애니메이션')}</option></select></label>
                </div>
                {nonverbal && <p role="status" className="rounded-lg bg-cyan-500/10 p-3 text-cyan-200">{ui('대사·나레이션 없이 행동 이야기, 이미지·부품 프롬프트와 시간별 관절 연출을 만듭니다. 권장 3분, 최대 10분입니다.')}</p>}
                {resource ? <input type="hidden" name="image_style" value={resource.image_style}/> : <fieldset hidden={!!selection} disabled={!!selection}>
                    <legend className="font-semibold">{ui('이미지 스타일 *')}</legend>
                    <p className="mt-1 text-sm text-gray-400">{ui('원하는 분위기의 썸네일을 선택하세요.')}</p>
                    <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-10">
                        {imageStyles.map(style => <label key={style.key} className="relative cursor-pointer">
                            <input type="radio" name="image_style" value={style.key} defaultChecked={style.key === (webtoon ? 'wuxia_webtoon' : 'realistic')} disabled={nonverbal && ['jp_domestic_watercolor','sumi_e_ukiyo_e','jidaigeki_cel','realistic','cinematic','3d'].includes(style.key)} required onChange={() => {
                                setDocumentary(style.key === 'sumi_e_ukiyo_e')
                                if (!['jp_domestic_watercolor', 'sumi_e_ukiyo_e', 'jidaigeki_cel'].includes(style.key)) return
                                const form = topicForm.current
                                if (!form) return
                                const set = (name: string, value: string) => { const el = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null; if (el) el.value = value }
                                set('language', 'ja'); set('setting_country', ui('일본')); set('production_mode', 'standard')
                                if (style.key === 'jp_domestic_watercolor') {
                                     set('era_region',ui('현대 일본 · 도쿄 근교 주거지역'))
                                    const category=categories.find(c=>c.name==='일본사건'); if(category)set('category',category.name)
                                } else if (style.key === 'sumi_e_ukiyo_e') {
                                    set('duration_minutes', '30'); set('era_region', ui('주제 인물의 실제 생존 시대·지역'))
                                } else {
                                    set('era_region', ui('시대 미상 · 자막·원전 근거 우선'))
                                    const japaneseCategory = categories.find(category => category.name === '日本昔話')
                                    if (japaneseCategory) set('category', japaneseCategory.name)
                                }
                            }} aria-label={ui(style.name)} className="peer sr-only" />
                            <span className="block overflow-hidden rounded-xl border-2 border-white/10 bg-[#11141a] transition peer-checked:border-indigo-400 peer-checked:bg-indigo-500/15 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-indigo-300 peer-disabled:opacity-50 hover:border-white/40">
                                <span className="relative block aspect-[4/3]">
                                    <Image src={`/img/styles/style_${style.key}.png`} alt={`${ui(style.name)} ${ui('스타일 예시')}`} fill sizes="(max-width: 639px) 22vw, (max-width: 1023px) 15vw, 90px" className={style.key === 'jp_domestic_watercolor' ? 'object-cover object-[center_30%]' : 'object-cover'} />
                                </span>
                                <span className="block px-1 py-1.5 text-center text-xs font-medium">{ui(style.name)}</span>
                            </span>
                            <span aria-hidden="true" className="absolute right-1 top-1 hidden rounded-full bg-indigo-500 px-1.5 py-0.5 text-xs font-semibold text-white peer-checked:block">✓</span>
                        </label>)}
                    </div>
                </fieldset>}
                {documentary && <div className="space-y-3 rounded-lg border border-indigo-400/30 bg-indigo-500/10 p-4">
                    <p role="status">{ui('일본어 30분 역사 다큐멘터리입니다. 공공기관·원사료·학술 자료를 조사하고 최종 대본을 출처와 대조합니다. 사료가 부족하면 보완이 필요합니다.')}</p>
                    <p className="text-sm text-gray-300">{ui('수묵화·우키요에 재현화로 제작합니다. 확인된 사실과 이설·해석을 구분하고, 근거 없는 대사·사적 장면은 만들지 않습니다.')}</p>
                    <label className="block">{ui('사료·참고 출처 (선택)')}<textarea name="historical_source_notes" maxLength={12000} rows={5} className={input} placeholder={ui('박물관·문서관·학술 자료 URL, 자료명, 원문 발췌와 확인할 쟁점을 적어주세요. 입력하지 않으면 워커가 자료를 조사합니다.')} /></label>
                </div>}
                <label className="block">{ui('필수·금지 사항')}<textarea name="requirements" maxLength={1000} rows={3} className={input} placeholder={ui('꼭 넣을 장면, 타깃 시청자, 원하는 분위기, 피할 표현')} /></label>
                {!shopping && <details><summary className="cursor-pointer text-gray-300">{ui('참고 자막·영상 요약 직접 입력 (선택)')}</summary><textarea name="transcript" maxLength={40000} rows={6} className={input} placeholder={ui('유튜브 자막을 가져오지 못하는 경우 사용할 자료를 입력하세요.')} /><p className="mt-2 text-gray-400">{ui('URL을 입력하면 승인 후 자막을 수집합니다. 직접 입력한 자료가 있으면 이를 우선 사용합니다.')}</p></details>}
                <button disabled={busy || reading} className="rounded-lg bg-indigo-500 px-5 py-3 font-semibold text-white disabled:opacity-40">{busy ? ui('등록 중…') : reading ? ui('이미지 읽는 중…') : ui('토픽 등록 · 승인 요청')}</button>
            </fieldset>
        </form></>}
        <div className="rounded-xl border border-white/10 p-5"><div className="flex justify-between items-center"><h2 className="text-lg font-semibold">{ui('내 등록 토픽')}</h2><button type="button" onClick={() => void load()} className="text-indigo-300">{ui('새로고침')}</button></div>
            {!items.length && <p className="py-6 text-gray-400">{loading ? ui('불러오는 중…') : ui('등록한 토픽이 없습니다.')}</p>}
            {items.map(item => <article key={item.id} className="border-t border-white/10 py-4 mt-3"><div className="flex justify-between gap-3"><strong>{item.title}</strong><span className="text-indigo-300">{ui(statuses[item.job_status || item.status] || item.status)}</span></div><p className="mt-1 text-gray-500">{new Date(item.created_at).toLocaleString(locale)} · {ui('AE 씬 전달 방식')}: {ui('GCS 업로드')}</p>{item.content_type === 'shopping_shorts' && <><p className="mt-2 break-all text-xs text-cyan-200">{ui('쇼핑 쇼츠')} · {item.product_url}</p>{item.job_stage && <p className="mt-1 text-xs text-gray-400">{item.job_stage}</p>}{item.job_error && ['failed','interrupted'].includes(item.job_status || '') && <p className="mt-2 whitespace-pre-wrap text-sm text-red-300">{item.job_error}</p>}</>}{item.review_note && <p className="mt-2 whitespace-pre-wrap">{ui('검토 의견')}: {item.review_note}</p>}</article>)}
        </div>
    </section>
}

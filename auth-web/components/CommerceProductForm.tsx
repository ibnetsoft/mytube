'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import Link from 'next/link'
import {domesticDetailHtml} from '@/lib/domesticMarketCatalog'
import {emptyCommerceDraft,commerceDraftProduct,commerceProductDraft,commercePhotoHeaders,sourcePhotoForVariant,type CommerceProductDraft} from '@/lib/commerceProductForm'
import {defaultAssetSelection,inferApparelKind,inferApparelGender} from '@/lib/shoppingAssetLibrary'
import {SHOPPING_LOOKS} from '@/lib/stdShoppingSettings'
import ShoppingAssetLibrary from './ShoppingAssetLibrary'

export default function CommerceProductForm({connectionId,headers,editProductId,onChanged}:{connectionId:string;headers:Record<string,string>;editProductId?:string;onChanged:()=>void}){
    const[draft,setDraft]=useState<CommerceProductDraft>(emptyCommerceDraft),[saved,setSaved]=useState<{id:string;revision:number;body:string}|null>(null)
    const[variant,setVariant]=useState('option-1'),[photoUrl,setPhotoUrl]=useState(''),[assets,setAssets]=useState(defaultAssetSelection)
    const[audience,setAudience]=useState(''),[points,setPoints]=useState(''),[seconds,setSeconds]=useState(30),[look,setLook]=useState('clean_studio'),[imageCount,setImageCount]=useState(5)
    const[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[preview,setPreview]=useState<any>(null),[run,setRun]=useState<any>(null)
    const[sourceUrl,setSourceUrl]=useState(''),[sourceResult,setSourceResult]=useState<any>(null)
    const capture=useRef({url:'',at:0})
    const inFlight=useRef(false),startRequest=useRef({id:'',hash:''}),alive=useRef(true)
    useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
    const api=useCallback(async(path:string,body?:any)=>{
        const r=await fetch('/api/commerce/v1/'+path,{method:body?'POST':'GET',headers:{...headers,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});const data=await r.json();if(!r.ok)throw Error(data.error||'상품 요청을 확인하세요.');return data
    },[headers])
    useEffect(()=>{if(!editProductId)return;let active=true;setBusy(true);setError('')
        void api('products/'+editProductId).then(p=>{if(active){const d=commerceProductDraft(p.product);setDraft(d);setVariant(d.variants[0].id);setSaved({id:p.id,revision:p.revision,body:JSON.stringify(p.product)});setPreview(null);setRun(null)}}).catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setBusy(false)})
        return()=>{active=false}
    },[editProductId,api])
    const[sourceStrategy,setSourceStrategy]=useState<'product_originals'|'ai_tryon'>('product_originals')
    const options={audience,selling_points:points,format:'auto',visual_style:'auto',look,length_mode:'fixed',target_seconds:seconds,image_count:imageCount,source_strategy:sourceStrategy,assets,paid_voice_review:false,music:'none'}
    const [suggestion,suggest]=useState<{headline:string;intro:string;key:string}|null>(null)
    const copyKey=JSON.stringify([draft.external_id,draft.name,draft.specifications])
    async function propose(){
        await perform(async()=>{
            const r=await fetch('/api/commerce/copy',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({connection_id:connectionId,title:draft.name,facts:draft.specifications})})
            const data=await r.json()
            if(!r.ok)throw Error(data.error||'문구 생성 실패')
            if(alive.current)suggest({...data,key:copyKey})
        })
    }
    const theme=draft.retained_facts?.find(f=>f.field==='source_detail_theme')?.value||'classic'
    let detail=''
    try{detail=domesticDetailHtml(commerceDraftProduct(draft))}catch{ /* incomplete form */ }
    const domeCost=draft.retained_facts?.find(f=>f.field==='source_dome_costs')?.value
    const draftKey=JSON.stringify({draft,variant,options})
    const validPreview=preview?.draftKey===draftKey?preview:null
    const inference={name:draft.name,evidence:[{field:'category',value:draft.category},{field:'description',value:draft.description}]}
    const refreshRun=useCallback(async(id:string)=>{const r=await api('video-requests/'+id);if(alive.current)setRun(r);return r},[api])
    useEffect(()=>{if(!run?.id||['completed','cancelled'].includes(run.state))return;const timer=setInterval(()=>{void refreshRun(run.id).catch(e=>setError(e.message))},10000);return()=>clearInterval(timer)},[run?.id,run?.state,refreshRun])
    function change<K extends keyof CommerceProductDraft>(key:K,value:CommerceProductDraft[K]){setDraft(old=>({...old,[key]:value}));setError('');setNotice('')}
    async function saveProduct(){
        const product=commerceDraftProduct(draft),body=JSON.stringify(product)
        if(saved?.body===body)return saved
        const result=await api('products',{connection_id:connectionId,product,expected_revision:saved?.revision||0})
        const next={id:result.id,revision:result.revision,body};if(alive.current){setSaved(next);onChanged()}return next
    }
    async function perform(work:()=>Promise<void>){if(inFlight.current)return;inFlight.current=true;setBusy(true);setError('');setNotice('');try{await work()}catch(e){if(alive.current)setError(e instanceof Error?e.message:'상품 요청을 확인하세요.')}finally{inFlight.current=false;if(alive.current)setBusy(false)}}
    async function importSource(){await perform(async()=>{
        const url=sourceUrl.trim()
        if(/^https:\/\/(?:www\.|m\.)?amazon\.co\.jp\//i.test(url)&&/[?&](?:node|rh|bbn)=/.test(url)&&!url.includes('/dp/'))throw Error('일본 아마존 카테고리는 일괄 등록 위의 ‘일본 아마존 카테고리 수집’에서 입력하세요.')
        if(capture.current.url!==url||Date.now()-capture.current.at>8*60000)capture.current={url,at:Date.now()}
        const deadline=Date.now()+150000
        while(alive.current){
            const r=await fetch('/api/commerce/import-url',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({connection_id:connectionId,url,capture_at:capture.current.at})}),data=await r.json();if(!r.ok)throw Error(data.error||'상품 URL을 확인하세요.')
            if(data.pending){setNotice('상품 원본 자료를 수집하고 있습니다. 옵션·사진 확인 후 자동으로 표시합니다.');if(Date.now()>deadline){setNotice('자료 수집 요청을 유지했습니다. 같은 URL로 다시 조회하면 결과를 이어서 표시합니다.');return}await new Promise(resolve=>setTimeout(resolve,4000));continue}
            if(!alive.current)return
            const p=data.existing?.product||data.product,d=commerceProductDraft(p);setDraft(d);setVariant(d.variants[0].id);setPreview(null);setRun(null);setSourceResult(data)
            setSaved(data.existing?{id:data.existing.id,revision:data.existing.revision,body:JSON.stringify(p)}:null)
            setNotice(data.existing?'이미 등록된 같은 상품을 불러왔습니다. 기존 판매 재고·가격·사진을 보존했습니다. 새 수집 결과는 아래에서 확인하세요.':'원본 옵션·가격·재고·사진을 불러왔습니다. 상품만 저장하면 판매글 설정으로 이어갈 수 있습니다. 영상 제작과 마켓 등록은 시작하지 않았습니다.');return
        }
    })}
    async function addPhoto(file?:File){await perform(async()=>{
        let request:RequestInit
        if(file){const form=new FormData();form.set('connection_id',connectionId);form.set('file',file);request={method:'POST',headers:commercePhotoHeaders(headers),body:form}}
        else request={method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({connection_id:connectionId,url:photoUrl.trim()})}
        const r=await fetch('/api/commerce/source-photo',request),photo=await r.json();if(!r.ok)throw Error(photo.error||'사진을 확인하지 못했습니다.')
        if(!alive.current)return
        setDraft(old=>{const existing=old.assets.find(a=>a.sha256===photo.sha256);return{...old,assets:existing?old.assets.map(a=>a.id===existing.id?{...a,variant_ids:[...new Set([...a.variant_ids,variant])]}:a):[...old.assets,sourcePhotoForVariant(photo,variant)]}});setPhotoUrl('');setNotice('원본 사진을 확인했습니다. 사진에 해당하는 옵션을 선택하세요.')
    })}
    async function inspect(){await perform(async()=>{
        const product=await saveProduct();if(!alive.current)return
        const result=await api('products/'+product.id+'/video-plan',{variant_id:variant,settings:options})
        if(alive.current){setPreview({...result,draftKey});setNotice('상품과 최종 제작 설정을 확인하고 제작 시작을 눌러주세요.')}
    })}
    async function start(){if(!validPreview)return;await perform(async()=>{
        if(startRequest.current.hash!==validPreview.settings_hash)startRequest.current={id:crypto.randomUUID(),hash:validPreview.settings_hash}
        const result=await api('video-requests',{id:startRequest.current.id,product_id:validPreview.product_id,expected_revision:validPreview.product_revision,variant_id:variant,settings:options,expected_settings_hash:validPreview.settings_hash,confirmed:true})
        if(alive.current){setRun(result);setNotice('상품 홍보영상 제작을 접수했습니다. 페이지를 닫아도 제작은 이어집니다.');onChanged()}
    })}
    async function control(action:'cancel'|'retry'){await perform(async()=>{const result=await api('video-requests/'+run.id,{action,expected_revision:run.revision,expected_run_revision:run.run_revision});if(alive.current){setRun(result);onChanged()}})}
    const input='mt-1 w-full min-w-0 rounded-lg border border-white/10 bg-[#141820] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-400'
    const label='block min-w-0 text-sm text-gray-300'
    const state:Record<string,string>={queued:'제작 대기',running:'제작 중',failed:'현재 단계 확인 필요',waiting_input:'설정 확인 필요',completed:'최종 MP4 완료',cancelled:'취소됨',cancelling:'취소 확인 중'}
    return <section aria-label="상품 등록 및 쇼핑쇼츠 제작" className="mt-5 min-w-0 space-y-5 rounded-xl border border-white/10 p-4 sm:p-5">
        <div><h4 className="font-semibold">{editProductId?'상품 수정·영상 제작':'상품 등록·영상 제작'}</h4><p className="mt-1 text-xs leading-5 text-gray-400">상품과 원본 사진을 저장하고, 제작 설정을 확인한 뒤 홍보영상 제작을 시작합니다.</p></div>
        <section aria-label="상품 URL에서 옵션 재고 사진 가져오기" className="space-y-3 rounded-lg border border-emerald-400/20 p-4"><label className={label}>원본 상품 URL<input aria-label="옵션·재고 수집 상품 URL" type="url" maxLength={2048} disabled={busy} value={sourceUrl} onChange={e=>setSourceUrl(e.target.value)} className={input} placeholder="https://쇼핑몰/상품상세"/></label><button type="button" disabled={busy||!sourceUrl.trim()} onClick={()=>void importSource()} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm disabled:opacity-40">URL로 옵션·재고·사진 불러오기</button><a href="/std?tab=settings&amp;settings_tab=suppliers" className="block text-xs text-emerald-300 underline">AliExpress 공식 API 연결 설정</a><p className="text-xs leading-5 text-gray-400">실제 SKU 조합만 가져옵니다. 미공개 수량은 비워 두며, 원본 재고와 국내 판매 할당 재고를 구분합니다. 원본 옵션명이 3개를 넘으면 네이버 등록 전 구성을 나눠야 합니다.</p>
            {sourceResult&&<div aria-label="상품 URL 수집 결과" className="space-y-1 text-xs leading-6"><p>{sourceResult.product.name} · 수집 옵션 {sourceResult.source_receipt.variant_catalog?.variant_count??sourceResult.product.variants.length}개 · 원본 사진 {sourceResult.product.assets.length}장</p><p>수집 시각 {new Date(sourceResult.source_receipt.fetched_at).toLocaleString()} · 이 시점의 원본 정보입니다.</p>{sourceResult.issues?.map((s:string)=><p key={s} className="text-amber-200">{s}</p>)}{sourceResult.existing&&<p>기존 상품 v{sourceResult.existing.revision} 사용 · 새 수집 자료로 기존 재고·판매가를 자동 교체하지 않습니다.</p>}<div className="grid grid-cols-3 gap-2 sm:grid-cols-6">{sourceResult.product.assets.map((a:any)=><img key={a.id} src={a.url} alt="URL에서 확인한 상품 원본 사진" loading="lazy" referrerPolicy="no-referrer" className="h-28 w-full rounded bg-white/5 object-contain"/>)}</div></div>}
        </section>
        <form onSubmit={e=>{e.preventDefault();void inspect()}} className="space-y-5">
            <fieldset disabled={busy} className="min-w-0 space-y-4">
                <div className="grid min-w-0 gap-3 sm:grid-cols-2"><label className={label}>상품 관리번호<input aria-label="상품 관리번호" required maxLength={160} value={draft.external_id} readOnly={!!saved} onChange={e=>change('external_id',e.target.value)} className={input}/></label><label className={label}>상품명<input aria-label="등록 상품명" required maxLength={300} value={draft.name} onChange={e=>change('name',e.target.value)} className={input}/></label><label className={label}>브랜드<input aria-label="등록 브랜드" maxLength={160} value={draft.brand} onChange={e=>change('brand',e.target.value)} className={input}/></label><label className={label}>상품 분류<input aria-label="등록 상품 분류" maxLength={200} placeholder="예: 의류 상의, 전자기기" value={draft.category} onChange={e=>change('category',e.target.value)} className={input}/></label></div>
                <details className="text-sm"><summary className="cursor-pointer">AI 상세 문구 제안</summary><p className="my-2 text-xs text-gray-400">상품명과 확인된 규격·특징만 설정한 AI 서비스에 보냅니다. 제안 적용 시 제목과 소개를 교체합니다.</p>
                    <button className="rounded-lg bg-teal-800 px-3 py-2" type="button" disabled={!draft.name.trim()||!draft.specifications.trim()} onClick={()=>void propose()}>문구 생성</button>
                    {suggestion?.key===copyKey&&<div className="mt-2"><strong>{suggestion.headline}</strong><p>{suggestion.intro}</p><button type="button" className="underline" onClick={()=>{setDraft(old=>({...old,name:suggestion.headline,description:suggestion.intro}));suggest(null)}}>검토한 문구 적용</button></div>}
                </details>
                {domeCost&&<p className="text-sm text-teal-200">도매매 옵션 순서별 공급가(원) {domeCost} · 판매가는 마진을 반영해 별도로 입력하세요. {draft.retained_facts?.find(f=>f.field==='source_dome_hold')?.value}</p>}
                <label className={label}>상세페이지 디자인<select className={input} value={theme} onChange={e=>change('retained_facts',[...(draft.retained_facts||[]).filter(f=>f.field!=='source_detail_theme'),{id:'source_detail_theme',field:'source_detail_theme',value:e.target.value,source:'seller_confirmed'}])}><option value="classic">기본</option><option value="forest">포레스트 · 그린</option><option value="warm">내추럴 · 베이지</option></select></label>
                {detail&&<details><summary className="cursor-pointer text-sm">등록용 상세페이지 미리보기 · HTML 저장</summary><iframe title="상세페이지 미리보기" sandbox="" referrerPolicy="no-referrer" className="mt-3 h-96 w-full max-w-md rounded-lg bg-white" srcDoc={'<meta name="referrer" content="no-referrer">'+detail}/><a className="block text-sm text-sky-300 underline" download="product.html" href={'data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">'+detail)}>현재 초안 HTML 저장</a><p className="text-xs">원본 사진 링크는 만료될 수 있습니다. 등록 시에는 기존 마켓 이미지 업로드 절차가 적용됩니다.</p></details>}
                <label className={label}>상품 상세 설명<textarea aria-label="등록 상품 설명" required maxLength={12000} rows={4} value={draft.description} onChange={e=>change('description',e.target.value)} className={input}/></label>
                <label className={label}>상품 정보 출처 URL <span className="text-xs text-gray-500">선택</span><input aria-label="상품 정보 출처 URL" type="url" maxLength={2048} value={draft.reference_url} onChange={e=>change('reference_url',e.target.value)} className={input}/></label>
                <label className={label}>확인된 규격·특징 <span className="text-xs text-gray-500">한 줄에 하나씩</span><textarea aria-label="확인된 상품 규격" rows={3} maxLength={12000} value={draft.specifications} onChange={e=>change('specifications',e.target.value)} className={input}/></label>
                <fieldset className="min-w-0 space-y-3"><legend className="mb-2 text-sm font-semibold">옵션·SKU</legend>
                    {draft.variants.some(v=>v.source_inventory)&&<details className="rounded border border-white/10 p-3"><summary className="cursor-pointer text-xs">원본 옵션별 재고·수집 시각 확인</summary><div className="mt-2 overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr><th>원본 옵션</th><th>판매처 공개 재고</th><th>상태</th><th>수집 시각</th></tr></thead><tbody>{draft.variants.filter(v=>v.source_inventory).map(v=><tr key={v.id}><td className="py-2">{v.sku} · {[v.color,v.size,...(v.other_options||[]).map(o=>o.name+': '+o.value)].filter(Boolean).join(' / ')}</td><td>{v.source_inventory!.stock??'수량 미공개'}</td><td>{{in_stock:'판매 가능',out_of_stock:'품절',unknown:'확인 필요'}[v.source_inventory!.availability]}</td><td>{new Date(v.source_inventory!.captured_at).toLocaleString()}</td></tr>)}</tbody></table></div></details>}
                    {draft.variants.some(v=>v.other_options?.length)&&<p className="text-xs text-gray-400">색상·사이즈 외의 원본 옵션도 보존합니다: {[...new Set(draft.variants.flatMap(v=>(v.other_options||[]).map(o=>o.name)))].join(' · ')}</p>}
                    {draft.variants.map((v,i)=><div key={v.id} className="min-w-0 rounded-lg bg-white/5 p-3"><div className="grid min-w-0 gap-3 sm:grid-cols-3">{(['sku','color','size','price','currency','stock'] as const).map((key,j)=><label key={key} className={label}>{['SKU','색상','사이즈','판매가','통화','재고'][j]}<input aria-label={`${['SKU','색상','사이즈','판매가','통화','재고'][j]} ${i+1}`} required={key==='sku'} inputMode={key==='price'?'decimal':key==='stock'?'numeric':'text'} maxLength={key==='sku'?120:160} value={v[key]} onChange={e=>change('variants',draft.variants.map(x=>x.id===v.id?{...x,[key]:e.target.value}:x))} className={input}/></label>)}</div>{draft.variants.length>1&&<button type="button" onClick={()=>{change('variants',draft.variants.filter(x=>x.id!==v.id));change('assets',draft.assets.map(a=>({...a,variant_ids:a.variant_ids.filter(id=>id!==v.id)})).filter(a=>a.variant_ids.length));if(variant===v.id)setVariant(draft.variants.find(x=>x.id!==v.id)!.id)}} className="mt-3 text-xs text-gray-400">이 옵션 삭제</button>}</div>)}
                    <button type="button" disabled={draft.variants.length>=100} onClick={()=>change('variants',[...draft.variants,{id:crypto.randomUUID(),sku:'',color:'',size:'',price:'',currency:'KRW',stock:''}])} className="text-sm text-violet-200">+ 옵션 추가</button>
                </fieldset>
                <label className={label}>영상으로 소개할 옵션<select aria-label="영상 제작 옵션" value={variant} onChange={e=>setVariant(e.target.value)} className={input}>{draft.variants.map((v,i)=><option key={v.id} value={v.id}>{v.sku||`옵션 ${i+1}`} · {v.color||'색상 미입력'} · {v.size||'사이즈 미입력'}</option>)}</select></label>
                <fieldset className="min-w-0 space-y-3"><legend className="mb-2 text-sm font-semibold">원본 상품 사진</legend><p className="text-xs leading-5 text-gray-500">사진마다 실제 색상·옵션을 연결하세요. 선택 옵션은 최대 8장, JPG·PNG·WebP 한 장당 4MB, 짧은 변 256px 이상으로 등록합니다.</p>
                    <label className={label}>사진 파일 올리기<input aria-label="원본 상품 사진 파일" type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{const file=e.target.files?.[0];if(file)void addPhoto(file);e.target.value=''}} className={input}/></label>
                    <div className="flex min-w-0 flex-wrap items-end gap-2"><label className={'flex-1 '+label}>공개 사진 URL<input aria-label="원본 상품 사진 URL" type="url" value={photoUrl} onChange={e=>setPhotoUrl(e.target.value)} className={input}/></label><button type="button" disabled={!photoUrl.trim()} onClick={()=>void addPhoto()} className="rounded-lg bg-white/10 px-4 py-2.5 text-sm">사진 확인·추가</button></div>
                    <div className="grid min-w-0 gap-3 sm:grid-cols-2">{draft.assets.map(a=><article key={a.id} className="min-w-0 rounded-lg border border-white/10 p-3"><img src={a.url} alt="등록한 원본 상품 사진" referrerPolicy="no-referrer" className="mx-auto h-44 w-full rounded bg-white/5 object-contain"/><label className={'mt-2 '+label}>사진 구도<select aria-label={`사진 구도 ${a.id}`} value={a.role} onChange={e=>change('assets',draft.assets.map(x=>x.id===a.id?{...x,role:e.target.value}:x))} className={input}><option value="front">정면·전체</option><option value="detail">디테일</option><option value="back">후면</option><option value="usage">사용 장면</option></select></label><fieldset className="mt-3 flex flex-wrap gap-3">{draft.variants.map((v,i)=><label key={v.id} className="flex min-w-0 items-center gap-2 break-all text-xs text-gray-400"><input type="checkbox" checked={a.variant_ids.includes(v.id)} onChange={e=>change('assets',draft.assets.map(x=>x.id===a.id?{...x,variant_ids:e.target.checked?[...x.variant_ids,v.id]:x.variant_ids.filter(id=>id!==v.id)}:x))}/>{v.sku||`옵션 ${i+1}`}</label>)}</fieldset><button type="button" onClick={()=>change('assets',draft.assets.filter(x=>x.id!==a.id))} className="mt-3 text-xs text-gray-400">사진 제외</button></article>)}</div>
                </fieldset>
                <details className="rounded-lg border border-white/10 p-3"><summary className="cursor-pointer text-sm">홍보영상 설정</summary><div className="mt-4 space-y-4"><label className={label}>타깃 시청자<input aria-label="등록 상품 타깃" value={audience} maxLength={300} onChange={e=>setAudience(e.target.value)} className={input}/></label><label className={label}>핵심 판매 포인트<textarea aria-label="등록 상품 판매 포인트" value={points} maxLength={2000} onChange={e=>setPoints(e.target.value)} className={input}/></label><div className="grid gap-3 sm:grid-cols-2"><label className={label}>목표 길이<input aria-label="등록 상품 영상 길이" type="number" min={10} max={180} value={seconds} onChange={e=>setSeconds(Number(e.target.value))} className={input}/></label><label className={label}>영상 스타일<select aria-label="등록 상품 영상 스타일" value={look} onChange={e=>setLook(e.target.value)} className={input}>{Object.entries(SHOPPING_LOOKS).map(([key,v])=><option key={key} value={key}>{v.label}</option>)}</select></label></div><label className={label}>이미지 컷 수<select aria-label="등록 상품 이미지 수" value={imageCount} onChange={e=>setImageCount(Number(e.target.value))} className={input}>{[4,5,6].map(n=><option key={n} value={n}>{n}컷 · 영상 구성 자동</option>)}</select></label><label className={label}>상품 표현 방식<select aria-label="등록 상품 표현 방식" value={sourceStrategy} onChange={e=>setSourceStrategy(e.target.value as typeof sourceStrategy)} className={input}><option value="product_originals">원본 영상 우선 · 없으면 상품 사진으로 제작</option><option value="ai_tryon">AI 모델 착장 활용</option></select></label>{sourceStrategy==='ai_tryon'&&<ShoppingAssetLibrary locale="ko" disabled={busy} inferredKind={inferApparelKind(inference)} inferredGender={inferApparelGender(inference)} seed={`${connectionId}:${saved?.id||draft.external_id}:${variant}`} onSelectionChange={setAssets}/>}</div></details>
                <div className="flex flex-wrap gap-3"><button type="button" onClick={()=>void perform(async()=>{await saveProduct();setNotice('상품을 저장했습니다. 제작 설정 확인 후 영상 제작을 시작할 수 있습니다.')})} className="rounded-lg border border-white/15 px-4 py-3 text-sm">상품만 저장</button><button type="submit" className="rounded-lg bg-violet-600 px-4 py-3 text-sm font-semibold">제작 설정 확인</button>{saved&&<span className="self-center text-xs text-gray-500">저장된 상품 v{saved.revision}</span>}</div>
            </fieldset>
        </form>
        {validPreview&&<section aria-label="등록 상품 최종 제작 설정" className="rounded-xl border border-violet-400/30 bg-violet-500/5 p-4 text-sm leading-7 text-gray-300"><h5 className="font-semibold text-violet-100">이 상품으로 홍보영상을 제작합니다</h5><p>{validPreview.summary.product_name} · {validPreview.summary.sku}</p><p>선택 옵션 원본 사진 {validPreview.summary.source_photos.length}장 · 상품 v{validPreview.product_revision}</p><p>{validPreview.summary.duration}초 목표 · {validPreview.summary.format} · {validPreview.summary.style}</p><p>이미지 {validPreview.summary.image_count}컷 · {validPreview.summary.source_strategy} · 생성 영상 {validPreview.summary.video_scene_count??'자동 구성'}</p><p>{validPreview.summary.language} · {validPreview.summary.country} · {validPreview.summary.era} · {validPreview.summary.aspect}</p><p>{validPreview.summary.structure} · 실제 발화 약 0.17초 간격</p><p>{validPreview.summary.camera} · {validPreview.summary.layers}</p>{validPreview.summary.model&&<p>모델 {validPreview.summary.model} · {validPreview.summary.template} · {validPreview.summary.background}</p>}<p>{validPreview.summary.sound}</p><p>{validPreview.summary.publication}</p><button type="button" disabled={busy} onClick={()=>void start()} className="mt-4 w-full rounded-xl bg-violet-600 px-4 py-3 font-semibold disabled:opacity-50">{busy?'요청 처리 중…':'상품 등록 및 홍보영상 제작 시작'}</button></section>}
        {busy&&<p role="status" className="text-sm text-violet-200">상품 자료·요청을 처리하고 있습니다.</p>}{error&&<p role="alert" className="break-words text-sm text-red-300">{error}</p>}{notice&&<p role="status" className="text-sm text-emerald-200">{notice}</p>}
        {run&&<section aria-label="등록 상품 제작 상태" className="space-y-3 rounded-xl bg-white/5 p-4"><strong className="text-sm">{state[run.state]||run.state}</strong><p className="text-xs text-gray-400">{run.detail}</p>{run.result&&<><video controls preload="metadata" aria-label="등록 상품 최종 MP4" src={run.result.owner_video_url} className="mx-auto max-h-[520px] w-full max-w-[292px] rounded-lg bg-black"/><a href={run.result.owner_video_url} download className="inline-block text-sm text-violet-200">최종 MP4 다운로드</a>{run.result.owner_cover_url&&<><img src={run.result.owner_cover_url} alt="등록 상품 세로 커버" className="mx-auto max-h-80 w-auto rounded-lg"/><a href={run.result.owner_cover_url} download className="block text-sm text-violet-200">세로 커버 다운로드</a></>}</>}{run.project_id&&<Link href={`/std?tab=render&projectId=${run.project_id}`} className="inline-block text-sm text-violet-200">프로젝트·결과 열기</Link>}<div className="flex gap-4 text-xs">{['failed','waiting_input'].includes(run.state)&&<button type="button" disabled={busy} onClick={()=>void control('retry')}>저장된 단계부터 재시도</button>}{!['completed','cancelled'].includes(run.state)&&<button type="button" disabled={busy} onClick={()=>void control('cancel')}>이 제작 취소</button>}</div></section>}
    </section>
}

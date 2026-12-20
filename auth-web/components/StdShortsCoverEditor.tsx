'use client'
import { useEffect, useRef, useState } from 'react'
import StdThumbnailPreview from './StdThumbnailPreview'
import { renderThumbnailFile, type ThumbnailLayer, type CoverFrame } from '@/lib/stdThumbnailRender'
import { outputFormatForProject } from '@/lib/stdOutputFormat'
import { imagePromptForOutput } from '@/lib/stdShortsProduction'
import { shoppingCompositionForProject } from '@/lib/shoppingShorts'

export default function StdShortsCoverEditor({project,scenes,headers,onSaved}:{project:any;scenes:any[];headers:Record<string,string>;onSaved:(value:any)=>void}) {
    const saved=project.project_payload?.shorts_cover_design
    const plan=project.project_payload?.structure?.shopping_video_plan
    const headlineY=plan?.contract==='shopping_shorts_plan/v1'&&plan.category?.id==='fashion'?82:20
    const [base,setBase]=useState<string|null>(saved?.revision||null)
    const [background,setBackground]=useState(saved?.background_url||scenes.find(s=>s.image_url)?.image_url||'')
    const [layers,setLayers]=useState<ThumbnailLayer[]>(saved?.text_layers||[{id:'headline',text:project.project_payload?.thumbnail_hook_texts?.[0]||project.title||'',fontSize:32,fontFamily:'GmarketSansBold',color:'#ffffff',strokeColor:'#000000',strokeWidth:3,x:50,y:headlineY}])
    const [frame,setFrame]=useState<CoverFrame>({fit:saved?.fit||'cover',focus_x:saved?.focus_x??.5,focus_y:saved?.focus_y??.5})
    const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('')
    const objectUrl=useRef(''),alive=useRef(true)
    useEffect(()=>{alive.current=true;return()=>{alive.current=false;if(objectUrl.current)URL.revokeObjectURL(objectUrl.current)}},[])
    const locked=Boolean(project.submitted_at)||['approved','canceled','review_requested'].includes(project.status)
    const authFor=(url:string)=>typeof window!=='undefined'&&new URL(url,window.location.href).origin===window.location.origin?headers:undefined
    const upload=async(file:File)=>{
        const base=`/api/std/projects/${project.id}/assets`,body={asset_type:'original',mime_type:file.type,file_name:file.name,file_size:file.size}
        const started=await fetch(base+'/init',{method:'POST',headers,body:JSON.stringify(body)}),init=await started.json();if(!started.ok)throw Error(init.error)
        const put=await fetch(init.storage_upload_url,{method:'PUT',headers:{'Content-Type':file.type},body:file});if(!put.ok)throw Error('커버 파일 업로드 실패')
        const completed=await fetch(base+'/complete',{method:'POST',headers,body:JSON.stringify({...body,storage_bucket:init.storage_bucket,storage_path:init.storage_path,storage_public_url:init.storage_public_url})}),data=await completed.json();if(!completed.ok)throw Error(data.error)
        return data.asset
    }
    const first=layers[0]
    const sourcePrompt=project.project_payload?.thumbnail_image_prompt||project.progress_payload?.thumbnail_image_prompt||''
    const coverPrompt=sourcePrompt?imagePromptForOutput(sourcePrompt,project)+(shoppingCompositionForProject(project)?'\nCover background: the actual product as the focal subject, source-supported detail, clear mobile hierarchy and space for a short editable headline. No invented result, no baked text.':'\nCover background: one focal face/action, clear mobile hierarchy and space for a short editable headline. No baked text.') : ''
    const change=(value:Partial<ThumbnailLayer>)=>setLayers(old=>[{...old[0],...value},...old.slice(1)])
    return <section data-testid="std-portrait-cover-editor" className="std-portrait-cover-editor space-y-4 rounded-xl border border-cyan-500/30 bg-[#191e27] p-3 text-gray-100 sm:p-5">
        <div><h1 className="text-xl font-bold">{outputFormatForProject(project).mode === 'shorts' ? '쇼츠 세로 커버' : '세로형 썸네일'} · 1080×1920</h1><p className="mt-1 text-xs text-gray-400">가로 썸네일과 별도 저장합니다. 커버 배경·문구·구도를 편집하고 최종 PNG를 확인하세요.</p></div>
        <div className="std-portrait-cover-layout grid min-w-0 gap-5"><fieldset disabled={locked||busy} className="std-portrait-cover-controls min-w-0 space-y-4 rounded-xl border border-white/10 bg-slate-950/30 p-3 sm:p-4"><h2 className="text-sm font-bold">배경·문구 편집</h2>{locked&&<p className="text-xs text-amber-200">제출된 프로젝트는 다시 연 뒤 편집할 수 있습니다.</p>}
            {coverPrompt&&<details><summary className="cursor-pointer">세로 커버 배경 프롬프트</summary><textarea aria-label="세로 커버 배경 프롬프트" readOnly value={coverPrompt} rows={5} className="mt-2 w-full rounded bg-slate-900 p-2 text-xs"/><button type="button" className="mt-1 underline" onClick={async()=>{try{await navigator.clipboard.writeText(coverPrompt);setMessage('세로 커버 배경 프롬프트를 복사했습니다.')}catch{setError('프롬프트를 선택해 직접 복사해 주세요.')}}}>커버 프롬프트 복사</button></details>}
            <label className="block">배경 씬<select aria-label="커버 배경 씬" value={scenes.some(s=>s.image_url===background)?background:''} onChange={e=>{if(e.target.value)setBackground(e.target.value)}} className="mt-1 w-full rounded bg-slate-900 p-2"><option value="">저장된 배경 / 업로드</option>{scenes.filter(s=>s.image_url).map(s=><option key={s.scene_number} value={s.image_url}>씬 {s.scene_number} · {s.scene_title}</option>)}</select></label>
            <label className="block">배경 이미지 업로드<input aria-label="커버 배경 업로드" className="mt-2 block w-full min-w-0 text-xs" type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const file=e.target.files?.[0];if(!file)return;if(file.size>10_000_000){setError('10MB 이하 이미지를 선택하세요.');return}if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);objectUrl.current=URL.createObjectURL(file);setBackground(objectUrl.current)}}/></label>
            <label className="block">커버 문구<textarea aria-label="커버 문구" maxLength={120} value={first?.text||''} onChange={e=>change({text:e.target.value})} className="mt-1 w-full rounded bg-slate-900 p-2"/></label>
            <p className="text-xs text-gray-400">긴 문구는 화면 안에 맞춰 줄바꿈·축소합니다. 핵심 한 줄을 권장합니다.</p>
            <label className="grid gap-2">글자 크기<input aria-label="커버 글자 크기" className="w-full accent-cyan-400" type="range" min={12} max={60} value={first?.fontSize||32} onChange={e=>change({fontSize:Number(e.target.value)})}/></label>
            <label className="grid gap-2">문구 높이<input aria-label="커버 문구 높이" className="w-full accent-cyan-400" type="range" min={5} max={90} value={first?.y??20} onChange={e=>change({y:Number(e.target.value)})}/></label>
            <label className="block">화면 맞춤<select aria-label="커버 화면 맞춤" value={frame.fit} onChange={e=>setFrame({...frame,fit:e.target.value as CoverFrame['fit']})} className="ml-2 rounded bg-slate-900 p-2"><option value="cover">화면 채우기</option><option value="contain">원본 전체 보존</option></select></label>
            {(['focus_x','focus_y'] as const).map((field,i)=><label className="grid gap-2" key={field}>{i===0?'가로 초점':'세로 초점'}<input aria-label={i===0?'커버 가로 초점':'커버 세로 초점'} className="w-full accent-cyan-400" type="range" min={0} max={1} step={.01} value={frame[field]} onChange={e=>setFrame({...frame,[field]:Number(e.target.value)})}/></label>)}
            <button type="button" disabled={!background||busy||locked} className="rounded bg-cyan-700 px-4 py-2 disabled:opacity-40" onClick={async()=>{
                setBusy(true);setError('');setMessage('커버 합성·저장 중…')
                try{
                    const final=await renderThumbnailFile(background,layers,authFor(background),'9:16',frame)
                    const read=await fetch(background,{headers:authFor(background)});if(!read.ok)throw Error('커버 배경 읽기 실패');const blob=await read.blob()
                    const extension=blob.type==='image/jpeg'?'jpg':blob.type==='image/webp'?'webp':'png'
                    const bg=await upload(new File([blob],`shorts_cover_background_${Date.now()}.${extension}`,{type:blob.type||'image/png'}))
                    const rendered=await upload(new File([final],`shorts_cover_final_${Date.now()}.png`,{type:'image/png'}))
                    const response=await fetch(`/api/std/projects/${project.id}/shorts-production`,{method:'PUT',headers,body:JSON.stringify({kind:'cover',base,design:{background_asset_id:bg.id,final_asset_id:rendered.id,text_layers:layers,...frame}})}),data=await response.json();if(!response.ok)throw Error(data.error)
                    if(alive.current){setBase(data.shorts_cover_design.revision);onSaved(data);setBackground(data.shorts_cover_design.background_url);setMessage('세로 커버 PNG를 저장했습니다.')}
                }catch(e:any){if(alive.current){setError(e.message);setMessage('')}}finally{if(alive.current)setBusy(false)}
            }}>{busy?'저장 중…':'세로 커버 저장'}</button>

        </fieldset><div className="std-portrait-cover-preview min-w-0 rounded-xl border border-white/10 bg-black/25 p-3"><div className="mb-3 flex items-center justify-between text-xs text-gray-400"><h2 className="font-bold text-gray-100">세로 미리보기</h2><span>9:16 · 1080×1920</span></div><StdThumbnailPreview background={background} layers={layers} headers={authFor(background)} aspect="9:16" frame={frame}/><div className="mt-3 text-center">{saved?.url&&<button type="button" className="ml-3 underline" onClick={async()=>{const r=await fetch(saved.url,{headers});if(!r.ok){setError('커버 다운로드 실패');return}const url=URL.createObjectURL(await r.blob()),a=document.createElement('a');a.href=url;a.download='shorts-cover-1080x1920.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}}>저장된 커버 다운로드</button>}</div></div></div>
        {message&&<p role="status">{message}</p>}{error&&<p role="alert" className="text-red-300">{error}</p>}
    </section>
}

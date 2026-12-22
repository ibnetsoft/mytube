'use client'
import { useEffect, useRef, useState } from 'react'
import { SHOPPING_CATALOG, type ShoppingPlan } from '@/lib/shoppingShorts'
import { topicUiText } from '@/lib/topicUiText'
import ShoppingAssetLibrary from './ShoppingAssetLibrary'

const missingLabels: Record<string,string> = { product_page:'판매페이지 확인',description:'상품 상세 설명',specifications:'구체적인 사양',images:'상품 이미지',product_details:'상품별 상세 정보',reviewed_usage_material:'검수한 실제 사용 자료',same_condition_before_after_evidence:'동일 조건의 실제 전후 비교 자료' }
export default function ShoppingShortsPlanner({headers,locale,busy}:{headers:Record<string,string>;locale:string;busy:boolean}) {
    const ui=(text:string)=>topicUiText(locale,text)
    const [url,setUrl]=useState(''),[details,setDetails]=useState('')
    const [format,setFormat]=useState('auto'),[visual,setVisual]=useState('auto')
    const [result,setResult]=useState<{source:{final_url:string|null;fetched_at:string|null;requested_url?:string;provided_at?:string;acquisition?:string};plan:ShoppingPlan}|null>(null)
    const [error,setError]=useState(''),[analyzing,setAnalyzing]=useState(false)
    const revision=useRef(0),controller=useRef<AbortController|null>(null)
    useEffect(()=>()=>controller.current?.abort(),[])
    function invalidate(){revision.current++;controller.current?.abort();setResult(null);setError('');setAnalyzing(false)}
    async function analyze(){
        let valid=false;try {const value=new URL(url.trim());valid=['http:','https:'].includes(value.protocol)}catch{/* show inline validation */}
        if(!valid){setError('올바른 쇼핑몰 상품 페이지 URL을 입력하세요.');return}
        controller.current?.abort();const current=++revision.current;const abort=new AbortController();controller.current=abort
        setAnalyzing(true);setError('');setResult(null)
        try{
            const response=await fetch('/api/std/shopping-product-plan',{method:'POST',headers:{...headers,'Content-Type':'application/json'},signal:abort.signal,body:JSON.stringify({product_url:url.trim(),details})})
            const value=await response.json();if(!response.ok)throw new Error(value.error || '상품 분석 실패')
            if(current===revision.current)setResult(value)
        }catch(e){if(current===revision.current && !abort.signal.aborted)setError(e instanceof Error?e.message:'상품 분석 실패')}
        finally{if(current===revision.current)setAnalyzing(false)}
    }
    const formats:Record<string,{label:string;structure:string;beats:string[]}>=SHOPPING_CATALOG.formats
    const visuals:Record<string,{label:string;direction:string}>=SHOPPING_CATALOG.visual_styles
    const selectedFormat=format==='auto' ? result?.plan.recommended.format || 'purchase_check' : format
    const selectedVisual=visual==='auto' ? result?.plan.recommended.visual_style || 'detail_graphic' : visual
    const needsUsage=['demonstration','before_after'].includes(selectedFormat)||['hands_demo','lifestyle'].includes(selectedVisual)
    const missing=[...new Set([...(result?.plan.missing_material.filter(m=>!['reviewed_usage_material','same_condition_before_after_evidence'].includes(m))||[]),...(needsUsage?['reviewed_usage_material']:[]),...(selectedFormat==='before_after'?['same_condition_before_after_evidence']:[])])]
    const input='mt-2 w-full rounded-lg border border-white/15 bg-[#11141a] p-3 text-sm text-gray-100'
    return <section aria-label={ui('쇼핑 상품 분석·영상 구성')} className="space-y-4 rounded-lg border border-cyan-500/30 p-4">
        <label className="block">{ui('쇼핑몰 상품 페이지 URL *')}<input aria-label={ui('쇼핑몰 상품 페이지 URL')} name="product_url" type="url" required maxLength={2048} value={url} onChange={e=>{invalidate();setUrl(e.target.value)}} className={input} placeholder="https://shop.example.com/products/..." /></label>
        <details><summary className="cursor-pointer text-gray-300">{ui('상품 상세 설명·참고 자료 직접 입력 (선택)')}</summary><textarea name="product_details" aria-label={ui('추가 상품 설명')} value={details} onChange={e=>{invalidate();setDetails(e.target.value)}} maxLength={12000} rows={4} className={input} placeholder={ui('페이지에서 확인한 설명과 사양을 입력하세요. 직접 입력한 자료는 판매페이지에서 추출한 정보와 구분합니다.')} /><p className="mt-2 text-xs text-gray-400">{ui('이 칸은 상품 자료 전용입니다. YouTube 참고 영상 자막은 별도로 수집합니다.')}</p></details>
        <button type="button" disabled={busy||analyzing||!url.trim()} onClick={()=>void analyze()} className="rounded-lg bg-cyan-700 px-4 py-2 text-white disabled:opacity-40">{ui(analyzing?'상품 분석 중…':'상품 분석·구성 추천')}</button>
        <p className="text-xs text-gray-400">{ui('상품을 분석해 유형에 맞는 영상 구성과 화면 스타일을 추천합니다. 등록 후 승인 단계에서도 상품 근거를 다시 확인합니다.')}</p>
        {error&&<p role="alert" className="text-sm text-red-300">{ui(error)}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
            <label>{ui('쇼핑 영상 구성')}<select aria-label={ui('쇼핑 영상 구성')} name="shopping_format" value={format} onChange={e=>setFormat(e.target.value)} className={input}><option value="auto">{ui('상품에 맞춰 자동 추천')}</option>{Object.entries(formats).map(([key,value])=><option key={key} value={key}>{ui(value.label)}</option>)}</select></label>
            <label>{ui('상품 화면 스타일')}<select aria-label={ui('상품 화면 스타일')} name="shopping_visual_style" value={visual} onChange={e=>setVisual(e.target.value)} className={input}><option value="auto">{ui('상품에 맞춰 자동 추천')}</option>{Object.entries(visuals).map(([key,value])=><option key={key} value={key}>{ui(value.label)}</option>)}</select></label>
        </div>
        <ShoppingAssetLibrary locale={locale} disabled={busy||analyzing} inferredKind={result?.plan.apparel_kind||null} inferredGender={result?.plan.apparel_model_gender||null} seed={url.trim()}/>
        <input type="hidden" name="shopping_structure" value={formats[selectedFormat].structure}/>
        {result&&<div role="status" className="space-y-3 rounded-lg bg-cyan-950/30 p-4 text-sm">
            {result.source.acquisition==='user_submission_only'&&<p className="text-amber-200">{ui('판매페이지를 읽지 못해 직접 입력한 상품 설명으로 추천했습니다. 페이지 검증 결과가 아닙니다.')}</p>}
            <p className="font-semibold break-words">{result.plan.product_name}</p>
            {result.plan.selected_options&&<p>{ui('선택 옵션')}: {result.plan.selected_options.color_code} {result.plan.selected_options.color_name} · {result.plan.selected_options.size_name}</p>}
            <p>{ui('상품 분류')}: {ui(result.plan.category.label)} · {ui(result.plan.category.confidence==='supported'?'상품 정보에 근거':result.plan.category.confidence==='tentative'?'잠정 분류':'분류 확인 필요')}</p>
            <p>{ui('적용할 구성')}: {ui(formats[selectedFormat].label)} · {ui(visuals[selectedVisual].label)}</p>
            {result.plan.hook&&<div className="space-y-1 text-cyan-100">
                <p>{ui('자동 훅 후보')}: {result.plan.hook.candidates.map(h=>ui(h.label)).join(' · ')}</p>
                <p className="text-xs text-gray-300">{ui(result.plan.hook.reason)}</p>
            </div>}
            <ol className="list-decimal space-y-1 pl-5">{formats[selectedFormat].beats.map(beat=><li key={beat}>{ui(beat)}</li>)}</ol>
            {result.plan.reasons.map(reason=><p key={reason} className="text-gray-300">{ui(reason)}</p>)}
            <p className="text-gray-300">{ui('상품 이미지 후보')}: {result.plan.available_material.image_candidates} · {ui('이미지 내용·실제 사용 영상은 별도 확인이 필요합니다.')}</p>
            {missing.length>0&&<p className="text-amber-200">{ui('보완할 자료')}: {missing.map(m=>ui(missingLabels[m]||m)).join(', ')}</p>}
            <details><summary className="cursor-pointer">{ui('분석 출처·주의사항')}</summary><p className="mt-2 break-all">{result.source.final_url||result.source.requested_url}</p><p>{new Date(result.source.fetched_at||result.source.provided_at||'').toLocaleString(locale)}</p>{result.plan.guardrails.map(rule=><p key={rule} className="mt-2 text-gray-400">{ui(rule)}</p>)}</details>
        </div>}
        {!result&&<p className="text-xs text-gray-400">{ui('분석 전에는 상품 분류를 확정하지 않습니다. 자동 추천을 유지하면 승인 후 분석 결과로 구성이 정해집니다.')}</p>}
    </section>
}

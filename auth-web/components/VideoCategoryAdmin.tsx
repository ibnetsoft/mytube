'use client'
import {useEffect,useState} from 'react'
import {categoryArt,starterForm,styleLabels,workflow,type VideoCategory,type CategoryField} from '@/lib/videoCategories'

const empty:VideoCategory={name:'',format:'longform'}
const input='block w-full mt-1 rounded border border-white/20 bg-slate-800 px-3 py-2'
async function thumbnail(file:File) {
    if(!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size>12*1024*1024) throw Error('12MB 이하의 JPG, PNG, WebP 이미지를 선택하세요.')
    const bitmap=await createImageBitmap(file)
    try {
        const scale=Math.min(1,720/Math.max(bitmap.width,bitmap.height))
        const canvas=document.createElement('canvas')
        canvas.width=Math.max(1,Math.round(bitmap.width*scale)); canvas.height=Math.max(1,Math.round(bitmap.height*scale))
        const ctx=canvas.getContext('2d')
        if(!ctx) throw Error('이미지를 읽을 수 없습니다.')
        ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
        const url=canvas.toDataURL('image/webp',.76)
        if(url.length>240000) throw Error('더 작은 이미지를 선택하세요.')
        return url
    } finally {bitmap.close()}
}
export default function VideoCategoryAdmin({request,editable}:{request:typeof fetch;editable:boolean}) {
    const [items,setItems]=useState<VideoCategory[]>([]),[draft,setDraft]=useState<VideoCategory>(empty)
    const [editing,setEditing]=useState(false),[styles,setStyles]=useState<string[]>(['realistic'])
    const [lengths,setLengths]=useState('10, 15, 20'),[fields,setFields]=useState<CategoryField[]>([])
    const [upload,setUpload]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false)
    const [imageKey,setImageKey]=useState(0)
    useEffect(()=>{
        const ctl=new AbortController()
        request('/api/admin/video-categories',{signal:ctl.signal,cache:'no-store'}).then(async r=>{
            if(!r.ok) throw Error(); const d=await r.json(); if(!ctl.signal.aborted)setItems(d.categories)
        }).catch(()=>{if(!ctl.signal.aborted)setNotice('목록 조회 실패')})
        return ()=>ctl.abort()
    },[request])
    function open(c:VideoCategory,edit:boolean) {
        const f=c.form||starterForm(c)
        setEditing(edit);setDraft(c);setStyles(f.styles);setLengths(f.lengths.join(', '));setFields(f.fields)
        setUpload('');setImageKey(k=>k+1);setNotice('')
    }
    function patchField(i:number,p:Partial<CategoryField>) {setFields(prev=>prev.map((f,j)=>i===j?{...f,...p}:f))}
    const image=upload || categoryArt(draft)
    return <section className="space-y-5 rounded-2xl border border-white/15 bg-slate-900 p-6">
        <h2 className="text-xl font-bold">영상 제작 카테고리</h2>
        {(['longform','shorts'] as const).map(format=><div key={format}><strong>{format==='longform'?'롱폼':'쇼츠'}</strong><div className="mt-2 flex flex-wrap gap-2">{items.filter(c=>c.format===format).map(c=><button type="button" key={c.name} disabled={!editable||busy} onClick={()=>open(c,true)} className="rounded border border-white/20 px-3 py-1">{c.name}</button>)}</div></div>)}
        {editable && <form onSubmit={async e=>{
            e.preventDefault()
            if(busy)return
            setBusy(true);setNotice('')
            try {
                const form={styles,lengths:lengths.split(',').map(v=>Number(v.trim())),fields}
                const r=await request('/api/admin/video-categories',{method:editing?'PUT':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...draft,form,upload})})
                const data=await r.json(); if(!r.ok)throw Error(data.error)
                const c=data.category as VideoCategory
                setItems(old=>old.some(v=>v.name===c.name&&v.format===c.format)?old.map(v=>v.name===c.name&&v.format===c.format?c:v):[...old,c])
                open(c,true);setNotice('제작 화면에 적용했습니다.')
            }catch(e){setNotice(e instanceof Error?e.message:'저장 실패')}finally{setBusy(false)}
        }}><fieldset disabled={busy} className="space-y-4 border-t border-white/15 pt-4">
            <div className="flex items-center justify-between"><b>{editing?draft.name+' 설정':'새 카테고리'}</b>{editing&&<button type="button" onClick={()=>open(empty,false)}>+ 새 카테고리</button>}</div>
            <div className="grid gap-3 sm:grid-cols-2"><label>형식<select disabled={editing} className={input} value={draft.format} onChange={e=>open({...draft,format:e.target.value as VideoCategory['format']},false)}><option value="longform">롱폼</option><option value="shorts">쇼츠</option></select></label>
            <label>이름<input required disabled={editing} maxLength={60} className={input} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label></div>
            <label className="block">카드 이미지<input key={imageKey} className={input} type="file" accept="image/jpeg,image/webp,image/png" onChange={async e=>{
                const file=e.target.files?.[0];if(!file)return
                setBusy(true);try{setUpload(await thumbnail(file));setNotice('')}catch(e){setNotice(e instanceof Error?e.message:'이미지 읽기 실패')}finally{setBusy(false)}
            }}/></label>
            {image&&<div><img src={image} alt="카드 미리보기" className="mb-2 h-28 w-64 rounded object-cover"/>{(upload||draft.image)&&<button type="button" onClick={()=>{setUpload('');setDraft({...draft,image:undefined});setImageKey(k=>k+1)}}>기본 이미지로 되돌리기</button>}</div>}
            <fieldset><legend>이미지 스타일 · 첫 번째 선택이 기본값</legend><div className="mt-2 flex flex-wrap gap-3">{Object.entries(styleLabels(draft)).map(([key,label])=><label key={key}><input type="checkbox" checked={styles.includes(key)} onChange={e=>setStyles(e.target.checked?[...styles,key]:styles.filter(s=>s!==key))}/> {label}{key===styles[0]?' (기본)':''}</label>)}</div></fieldset>
            <label className="block">영상 길이 ({draft.format==='longform'?(workflow(draft)==='news'?'2~60분':'1~60분'):workflow(draft)==='travel'?'15·30·45초':'10~180초'}) · 쉼표로 구분, 첫 값이 기본값<input className={input} required value={lengths} onChange={e=>setLengths(e.target.value)}/></label>
            <fieldset className="space-y-3"><legend>제작 시 추가로 받을 항목</legend>{fields.map((f,i)=><div key={i} className="grid gap-2 rounded bg-white/5 p-3 sm:grid-cols-2">
                <label>질문<input required className={input} maxLength={50} value={f.label} onChange={e=>patchField(i,{label:e.target.value})}/></label>
                <label>입력 방식<select className={input} value={f.options.length?'select':'text'} onChange={e=>patchField(i,{options:e.target.value==='select'?['']:[]})}><option value="text">직접 입력</option><option value="select">선택 목록</option></select></label>
                {!!f.options.length&&<label>선택지 (한 줄에 하나)<textarea required className={input} value={f.options.join('\n')} onChange={e=>patchField(i,{options:e.target.value.split('\n')})}/></label>}
                <label><input type="checkbox" checked={f.required} onChange={e=>patchField(i,{required:e.target.checked})}/> 필수 입력</label>
                <button type="button" onClick={()=>setFields(v=>v.filter((_,j)=>i!==j))}>항목 삭제</button>
            </div>)}<button type="button" disabled={fields.length>=10} onClick={()=>setFields([...fields,{label:'',options:[],required:false}])}>+ 입력 항목 추가</button></fieldset>
            <button disabled={!styles.length||!draft.name.trim()} className="rounded bg-indigo-600 px-4 py-2 disabled:opacity-50">{editing?'설정 저장':'카테고리 추가'}</button>
        </fieldset></form>}<p role="status">{notice}</p>
    </section>
}

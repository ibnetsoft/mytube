'use client'
import {useEffect,useId,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {Clapperboard,Loader2,RefreshCw,X} from 'lucide-react'
import type {SupportedLocale} from '@/lib/i18n'
import {videoBatchUi} from '@/lib/stdSceneVideoBatchCopy'
import type {VideoBatch,VideoBatchInput} from '@/lib/stdSceneVideoBatchState'

type Target={scene_number:number;scene_seconds?:number;instructions?:string;retry_of?:string|null}
type Props={projectId:string;selected:Target[];headers:Record<string,string>;locale:SupportedLocale;disabled?:boolean;aspect?:'16:9'|'9:16'|'1:1'}
type Source={scene_number:number;title:string;image_url:string;error:string}
function Artwork({url,headers,label,onError,aspect}:{url:string;headers:Record<string,string>;label:string;onError:()=>void;aspect:string}){
    const [src,setSrc]=useState(''),headerKey=JSON.stringify(headers),error=useRef(onError);error.current=onError
    useEffect(()=>{
        const controller=new AbortController();let blob=''
        setSrc('')
        let source:URL
        try{source=new URL(url,window.location.href)}catch{error.current();return}
        if(source.origin!==window.location.origin||!source.pathname.startsWith('/api/')){
            if(source.protocol==='https:')setSrc(source.href);else error.current()
            return
        }
        void fetch(source.href,{headers:JSON.parse(headerKey),signal:controller.signal,redirect:'error'}).then(async r=>{
            if(!r.ok)throw Error('source');const file=await r.blob();if(controller.signal.aborted)return
            blob=URL.createObjectURL(file);setSrc(blob)
        }).catch(()=>{if(!controller.signal.aborted)error.current()})
        return()=>{controller.abort();if(blob)URL.revokeObjectURL(blob)}
    },[url,headerKey])
    const style={aspectRatio:aspect.replace(':',' / ')}
    return src?<img style={style} className="w-28 rounded-lg bg-black object-contain sm:w-40" src={src} alt={label} onError={()=>error.current()}/>:<div style={style} className="w-28 rounded-lg bg-black/40 sm:w-40"/>
}
export function StdSceneVideoBatchDialog({targets,initial,onClose,...props}:Omit<Props,'selected'|'disabled'>&{targets:Target[];initial?:Partial<VideoBatchInput>;onClose:()=>void}){
    const t=videoBatchUi(props.locale),id=useId(),dialog=useRef<HTMLDialogElement>(null),busy=useRef(false)
    const [sources,setSources]=useState<Source[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[revision,setRevision]=useState(0)
    const [common,setCommon]=useState(initial?.common_instructions||''),[notes,setNotes]=useState<Record<number,string>>(()=>Object.fromEntries(targets.map(s=>[s.scene_number,s.instructions||''])))
    const [duration,setDuration]=useState(initial?.duration||5),[aspect,setAspect]=useState(initial?.aspect||props.aspect||'16:9'),[camera,setCamera]=useState(initial?.camera||'fixed'),[submitting,setSubmitting]=useState(false)
    const [previewErrors,setPreviewErrors]=useState<number[]>([])
    const batchId=useRef(crypto.randomUUID()),headerKey=JSON.stringify(props.headers),numberKey=targets.map(s=>s.scene_number).join(',')
    useEffect(()=>{dialog.current?.showModal();return()=>dialog.current?.close()},[])
    useEffect(()=>{
        if(targets.length>50){setError(t('limit'));setLoading(false);return}
        const controller=new AbortController();setLoading(true);setError('');setSources([]);setPreviewErrors([])
        void fetch(`/api/std/projects/${encodeURIComponent(props.projectId)}/scene-video-batch?scenes=${numberKey}`,{headers:JSON.parse(headerKey),cache:'no-store',signal:controller.signal})
            .then(async r=>{const data=await r.json();if(!r.ok)throw Error(data.error||t('loadingError'));if(!controller.signal.aborted)setSources(data.scenes)})
            .catch(e=>{if(!controller.signal.aborted)setError(e.message||t('loadingError'))}).finally(()=>{if(!controller.signal.aborted)setLoading(false)})
        return()=>controller.abort()
    // The mounted dialog freezes the selected scenes and request settings.
    },[props.projectId,numberKey,headerKey,revision])
    const eligible=sources.filter(s=>!s.error&&!previewErrors.includes(s.scene_number)&&s.image_url)
    const requested=eligible.filter(s=>common.trim()||notes[s.scene_number]?.trim())
    async function submit(){
        if(busy.current||!requested.length)return
        busy.current=true;setSubmitting(true);setError('')
        try{
            const scenes=requested.map(s=>({scene_number:s.scene_number,image_url:s.image_url,instructions:notes[s.scene_number]||'',scene_seconds:targets.find(x=>x.scene_number===s.scene_number)?.scene_seconds,retry_of:targets.find(x=>x.scene_number===s.scene_number)?.retry_of||null}))
            const response=await fetch(`/api/std/projects/${encodeURIComponent(props.projectId)}/scene-video-batch`,{method:'POST',headers:{...props.headers,'Content-Type':'application/json'},
                body:JSON.stringify({batch_id:batchId.current,common_instructions:common,scenes,duration,aspect,camera})})
            const data=await response.json();if(!response.ok)throw Error(data.error||t('uncertain'))
            window.dispatchEvent(new CustomEvent('air:scene-video-batch-requested',{detail:{projectId:props.projectId,batch:data.batch as VideoBatch}}))
            onClose()
        }catch(e){setError(e instanceof Error?e.message:t('uncertain'))}
        finally{busy.current=false;setSubmitting(false)}
    }
    const field='w-full rounded-lg border border-white/15 bg-[#10151e] p-3 text-sm text-slate-100 outline-none focus:border-violet-400'
    return <dialog ref={dialog} aria-labelledby={`${id}-title`} onClick={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();if(!submitting)onClose()}} className="m-auto max-h-[92dvh] w-[min(96vw,60rem)] overflow-y-auto whitespace-normal rounded-2xl border border-white/15 bg-[#121822] p-0 text-slate-100 backdrop:bg-black/75">
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-white/10 bg-[#121822] p-5"><h2 id={`${id}-title`} className="flex items-center gap-2 text-lg font-semibold"><Clapperboard size={20}/>{t('title')}</h2><button disabled={submitting} onClick={onClose} aria-label={t('close')} className="rounded-lg p-2 disabled:opacity-40"><X size={20}/></button></header>
        <div className="space-y-5 p-5"><p className="text-sm leading-6 text-slate-400">{t('hint')}</p>
            <label className="block space-y-2 text-sm">{t('common')}<textarea aria-label={t('common')} maxLength={600} rows={3} className={field} value={common} onChange={e=>setCommon(e.target.value)} disabled={submitting} placeholder={t('placeholder')}/></label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">{[{key:'duration',value:duration,set:(v:string)=>setDuration(Number(v)),options:[5,8].map(n=>[String(n),t('seconds',{count:n})])},{key:'aspect',value:aspect,set:setAspect,options:['16:9','9:16','1:1'].map(s=>[s,s])},{key:'camera',value:camera,set:setCamera,options:[['fixed',t('fixed')],['follow',t('follow')]]}].map(setting=><label key={setting.key} className="space-y-2 text-sm">{t(setting.key as 'duration')}<select disabled={submitting} aria-label={t(setting.key as 'duration')} className={field} value={setting.value} onChange={e=>setting.set(e.target.value)}>{setting.options.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>)}</div>
            <p className="text-xs text-slate-400">{t('all')}</p>
            {loading&&<p role="status" className="flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin"/>{t('checking')}</p>}
            <div className="space-y-3">{sources.map(source=>{
                const failure=source.error||(previewErrors.includes(source.scene_number)?t('sourceError'):'')
                return <section key={source.scene_number} aria-label={t('scene',{scene:source.scene_number})} className="flex flex-col gap-3 rounded-xl border border-white/10 p-3 sm:flex-row">
                    {source.image_url&&!failure&&<Artwork aspect={aspect} url={source.image_url} headers={props.headers} label={t('scene',{scene:source.scene_number})} onError={()=>setPreviewErrors(prev=>prev.includes(source.scene_number)?prev:[...prev,source.scene_number])}/>}
                    <div className="min-w-0 flex-1"><div className="mb-2 flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold">{t('scene',{scene:source.scene_number})} · {source.title}</h3><span className={`text-xs ${failure?'text-amber-300':'text-emerald-300'}`}>{t(failure?'excluded':'eligible')}</span></div>
                        {failure?<p className="text-sm text-amber-200">{failure}</p>:<textarea aria-label={t('individual',{scene:source.scene_number})} maxLength={500} rows={2} value={notes[source.scene_number]||''} disabled={submitting} onChange={e=>setNotes(prev=>({...prev,[source.scene_number]:e.target.value}))} className={field} placeholder={t('optional')}/>}
                    </div></section>
            })}</div>
            {error&&<p role="alert" className="text-sm text-amber-300">{error}</p>}
            {!loading&&(!sources.length||previewErrors.length>0)&&<button disabled={submitting} className="flex items-center gap-2 text-sm text-violet-200" onClick={()=>setRevision(v=>v+1)}><RefreshCw size={14}/>{t('retryCheck')}</button>}
        </div><footer className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-[#121822] p-5"><span className="text-xs text-slate-400">{t('saved')}</span><button disabled={loading||submitting||!requested.length} onClick={()=>void submit()} className="flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40">{submitting&&<Loader2 size={16} className="animate-spin"/>}{t(submitting?'submitting':'submit',{count:requested.length})}</button></footer>
    </dialog>
}
export default function StdSceneVideoBatchControl(props:Props){
    const [dialog,setDialog]=useState<{targets:Target[];initial?:Partial<VideoBatchInput>}|null>(null),t=videoBatchUi(props.locale)
    useEffect(()=>{
        const retry=(event:Event)=>{const d=(event as CustomEvent).detail;if(d?.projectId===props.projectId)setDialog({targets:d.targets,initial:d.initial})}
        window.addEventListener('air:scene-video-retry',retry);return()=>window.removeEventListener('air:scene-video-retry',retry)
    },[props.projectId])
    return <><button type="button" aria-haspopup="dialog" disabled={props.disabled||!props.selected.length} onClick={()=>setDialog({targets:props.selected.map(s=>({...s})).sort((a,b)=>a.scene_number-b.scene_number)})} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-violet-400/30 bg-violet-500/15 px-3 text-xs font-semibold text-violet-200 hover:bg-violet-500/25 disabled:opacity-35"><Clapperboard size={14}/>{t('open',{count:props.selected.length})}</button>
        {dialog&&createPortal(<StdSceneVideoBatchDialog key={props.projectId+':'+dialog.targets.map(t=>t.scene_number).join(',')} {...props} targets={dialog.targets} initial={dialog.initial} onClose={()=>setDialog(null)}/>,document.body)}</>
}

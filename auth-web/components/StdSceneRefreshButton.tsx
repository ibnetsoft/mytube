'use client'
import {RefreshCw} from 'lucide-react'
import {createSceneEffectUi} from '@/lib/stdSceneEffectUi'
import type {SupportedLocale} from '@/lib/i18n'
export default function StdSceneRefreshButton({scene,busy,onRefresh,locale}:{scene:number;busy:boolean;onRefresh:()=>void;locale?:SupportedLocale}){
    const ui=createSceneEffectUi(locale)
    return <button type="button" aria-label={ui('씬 {scene} 새로고침',{scene})} title={ui('이 씬만 새로고침')} disabled={busy}
        onClick={event=>{event.stopPropagation();onRefresh()}} className="mt-1 inline-flex items-center gap-1 rounded border border-slate-500/40 px-2 py-1 text-[10px] font-bold text-slate-300 hover:bg-white/5 disabled:opacity-40">
        <RefreshCw size={11} aria-hidden="true" className={busy?'animate-spin':''}/>{ui(busy?'불러오는 중…':'새로고침')}
    </button>
}

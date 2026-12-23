'use client'
import {selectedShoppingEditorial,isCaptionOnlyShoppingEditorial,editorialTimeRange} from '@/lib/stdShoppingEditorial'

export default function ShoppingEditorialSummary({project}:{project:any}) {
    const edit=selectedShoppingEditorial(project)
    if(!edit)return null
    return <section className="mb-4 rounded-xl border border-teal-400/25 bg-teal-400/5 p-4 text-sm">
        <h3 className="font-bold text-teal-200">새 편집본 v{edit.render_version} · {edit.duration_seconds.toFixed(2)}초</h3>
        <p className="mt-1 text-xs text-slate-300">상품 중심으로 압축한 별도 완성본입니다. 원본 제작 자료와 확정 음성은 보존했습니다.</p>
        <details className="mt-3 text-xs text-slate-300"><summary className="cursor-pointer">이 편집본의 장면·자막 보기</summary>
            <ol className="mt-2 space-y-1">{edit.shots.map((shot:any,i:number)=><li key={i}>{editorialTimeRange({...shot,end:Math.min(shot.end,edit.duration_seconds)})} · {(Array.isArray(shot.headline)?shot.headline.join(' / '):String(shot.headline||'')).replaceAll('\n',' / ')}</li>)}</ol>
            <p className="mt-3 font-semibold">{isCaptionOnlyShoppingEditorial(project)?'화면 자막':'원본 음성에서 발췌한 자막'}</p>
            <ol className="mt-1 space-y-1">{edit.subtitles.map((row:any,i:number)=><li key={i}>{editorialTimeRange(row)} · {row.text}</li>)}</ol>
        </details>
        <p className="mt-3 text-xs text-slate-400">기존 연출·음성·자막 편집 화면은 원본 자료를 유지합니다. 원본 자료로 재렌더링하면 새 버전이 추가됩니다.</p>
    </section>
}

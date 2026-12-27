import {workflow,styleLabels,type VideoCategory,type CategorySelection} from '@/lib/videoCategories'

export default function VideoCategoryInputs({category,selection,onChange,labels}:{labels?:Record<string,string>;category:VideoCategory;selection:CategorySelection;onChange:(s:CategorySelection)=>void}) {
    const review=workflow(category)==='review'
    const form=category.form!
    const input='mt-1 block w-full rounded border border-white/15 bg-slate-900 p-2'
    return <fieldset className="grid gap-4 rounded-xl border border-teal-300/40 p-4 sm:grid-cols-2"><legend>{category.name} 제작 설정</legend>
        <label>{review?'화면 구성':'이미지 스타일'}<select aria-label={review?'화면 구성':'이미지 스타일'} className={input} value={selection.style} onChange={e=>onChange({...selection,style:e.target.value})}>{form.styles.map(s=><option key={s} value={s}>{labels?.[s]??styleLabels(category)[s]}</option>)}</select></label>
        <label>{review?'목표 길이':'영상 길이'}<select aria-label="영상 길이" className={input} value={selection.length} onChange={e=>onChange({...selection,length:Number(e.target.value)})}>{form.lengths.map(n=><option key={n} value={n}>{n}{category.format==='shorts'?'초':'분'}</option>)}</select></label>
        {form.fields.map((f,i)=>{
            const change=(value:string)=>onChange({...selection,answers:selection.answers.map((old,j)=>i===j?value:old)})
            return <label key={f.label}>{f.label}{f.required?' *':''}{f.options.length ?
                <select className={input} required={f.required} value={selection.answers[i]} onChange={e=>change(e.target.value)}><option value="">선택하세요</option>{f.options.map(v=><option key={v}>{v}</option>)}</select> :
                <input className={input} required={f.required} maxLength={300} value={selection.answers[i]} onChange={e=>change(e.target.value)}/>}</label>
        })}
    </fieldset>
}

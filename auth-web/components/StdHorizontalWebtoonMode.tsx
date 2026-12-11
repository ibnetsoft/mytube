'use client'
import StdHorizontalWebtoon from './StdHorizontalWebtoon'
import StdWebtoonReview from './StdWebtoonReview'
import StdVideoToonStudio from './StdVideoToonStudio'

export default function StdHorizontalWebtoonMode({project,headers,onSaved}:{project:any;headers:Record<string,string>;onSaved?:()=>Promise<unknown>}) {
 const saved=project.project_payload?.render_settings?.motion
 const disabled=Boolean(project.submitted_at)||['approved','canceled'].includes(project.status)
 return <div className="space-y-3"><StdVideoToonStudio key={'toon-'+project.id} project={project} headers={headers} onSaved={onSaved}/><StdWebtoonReview key={project.id} projectId={project.id} headers={headers} disabled={disabled} onSaved={onSaved}/>{saved?.edit_mode==='horizontal_webtoon'&&<StdHorizontalWebtoon projectId={project.id} headers={headers} disabled={disabled}/>}</div>
}

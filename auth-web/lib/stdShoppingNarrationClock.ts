import type {StoryClock} from './stdStoryNarrationClock'
import {productVisualPlan} from './shoppingProductVisuals'

/** New opt-in original-video productions only; existing recordings are untouched. */
export function shoppingNarrationClock(project:any):StoryClock|undefined {
    const p=project.project_payload||{},settings=p.shopping_automation?.settings||{}
    if(settings.source_strategy!=='product_originals'||settings.source_video_policy!=='auto')return
    const plan=productVisualPlan(project)
    if(plan?.strategy!=='original_video_first')return
    const rows=p.subtitles||[],scenes=p.structure?.scenes||[]
    const order=scenes.map((s:any)=>Number(s.scene_number)),numbers=rows.map((s:any)=>Number(s.scene_number))
    if(!numbers.length||order.some((n:number,i:number)=>n!==i+1)||numbers.some((n:number,i:number)=>!order.includes(n)||i>0&&n<numbers[i-1]))throw Error('상품 영상의 씬·발화 순서를 확인하세요.')
    const silent:Record<number,number>={}
    for(const scene of scenes)if(!numbers.includes(Number(scene.scene_number))){
        const shot=plan.shots.find((s:any)=>s.scene_number===Number(scene.scene_number)),video=shot?.source_video
        const authored=Number(scene.target_duration_seconds??scene.duration_seconds)
        // Two frame margin covers the renderer's guard and sample/frame rounding.
        const available=video?.reviewed===true?(Math.floor((video.end_seconds-video.start_seconds)*24)-2)/24:Infinity
        const seconds=Math.min(Number.isFinite(authored)&&authored>0?authored:available,available)
        if(!Number.isFinite(seconds)||seconds<.25||seconds>180)throw Error('상품 무음 컷의 실제 원본 재생 시간을 확인하세요.')
        silent[Number(scene.scene_number)]=seconds
    }
    if(!Object.keys(silent).length)return
    const sum=(left:number,right:number)=>order.filter((n:number)=>n>left&&n<right).reduce((v:number,n:number)=>v+(silent[n]||0),0)
    return {order,numbers,silent,leading:sum(0,numbers[0]),trailing:sum(numbers.at(-1)!,order.length+1),before:numbers.map((n:number,i:number)=>i?sum(numbers[i-1],n):0)}
}

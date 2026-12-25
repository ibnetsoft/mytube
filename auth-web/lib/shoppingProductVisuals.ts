import {outputFormatForProject} from './stdOutputFormat'

export const PRODUCT_VISUAL_CONTRACT='shopping_product_visual_plan/v1'
const moves=['push_in','pull_out','pan_left','pan_right','pan_up','pan_down']
/** New source-first campaigns opt in; saved apparel and all longform plans retain their path. */
export function productVisualPlan(project:any):any|null {
    if(outputFormatForProject(project).mode!=='shorts')return null
    const plan=(project.project_payload?.structure||project.pregenerated_structure||project.structure||{}).shopping_product_visual_plan
    if(plan?.contract!==PRODUCT_VISUAL_CONTRACT)return null
    if(plan.concise_edit!==undefined){
        const p=plan.concise_edit
        if(plan.editorial_profile!=='concise_source/v1'||p?.contract!=='shopping_concise_edit/v1'||p.hook_seconds!==2
            ||p.max_hook_spoken_units!==10||p.product_first!==true||p.repeat_to_fill!==false
            ||!Number.isInteger(p.target_seconds)||p.target_seconds<10||p.target_seconds>180
            ||p.max_spoken_units!==Math.max(30,Math.round(p.target_seconds*5)))throw Error('짧은 상품 편집의 훅·분량·원본 보존 설정을 확인하세요.')
    }
    if(!Array.isArray(plan.shots)||!plan.shots.length||plan.shots.length>24)throw Error('상품 원본 영상 계획을 확인하세요.')
    const numbers=plan.shots.map((s:any)=>s.scene_number)
    if(new Set(numbers).size!==numbers.length||plan.shots.some((s:any)=>!Number.isSafeInteger(s.scene_number)||s.scene_number<1
        ||!/^[a-f0-9]{64}$/.test(s.source_sha256||'')||!moves.includes(s.camera?.kind)
        ||typeof s.ai_video!=='boolean'||typeof s.source_evidence!=='string'||!s.source_evidence.trim()))throw Error('상품 원본·구도·움직임의 연결을 확인하세요.')
    return plan
}
export function productVideoForScene(project:any,number:number) {
    const plan=productVisualPlan(project),shot=plan?.shots.find((s:any)=>s.scene_number===number)
    if(shot?.source_video){const v=shot.source_video;if(v.reviewed!==true||!/^[a-f0-9]{64}$/.test(v.sha256||'')||typeof v.url!=='string'||!v.source_evidence||!Number.isFinite(v.start_seconds)||!Number.isFinite(v.end_seconds)||v.start_seconds<0||v.end_seconds<=v.start_seconds||v.end_seconds>v.duration_seconds||shot.ai_video!==false)throw Error('원본 상품 영상의 검토·구간·해시 확인이 필요합니다.')}
    if(!shot)return null
    const engine=shot.source_video?'source_product_video':shot.ai_video?'flow':'source_photo_motion'
    if(engine==='source_photo_motion'&&plan.concise_edit?.contract==='shopping_concise_edit/v1')return{...shot,engine,
        video_prompt:sourcePhotoExecutionPrompt(shot),camera_execution:{contract:'shopping_source_camera/v1',kind:shot.camera.kind,maximum_zoom:1.06,full_source_plane_from_first_frame:true,authored_prompt_preserved_in_original_plan:true}}
    return{...shot,engine}
}
export function sourcePhotoExecutionPrompt(shot:any){return `Use ONLY the reviewed seller photograph. Execute the encoded ${shot.camera.kind} camera accent with the full framed source plane visible from the first frame, a maximum 1.06 zoom and a short reading hold. Every source edge and the complete sales product remain visible. This renderer cannot hide a device initially then reveal it, synthesize motion, or invent a new view. Different details or contexts are introduced by cuts to the other reviewed source shots. Source-visible purpose: ${shot.label||'product detail'}. Evidence: ${shot.source_evidence}. No generated geometry, physical demonstration, audio or baked captions.`}
/** Editor-owned labels stay separate from the immutable source/AI clip. */
export function productScreenLabels(project:any,scenes:any[],starts:number[],end:number) {
    const plan=productVisualPlan(project)
    if(!plan||plan.editorial_profile==='travel_vlog/v1')return []
    const authored=project.project_payload?.structure?.scenes||[]
    return scenes.flatMap((s:any,i:number)=>{
        const lines=authored.find((v:any)=>v.scene_number===s.scene_number||s.scene_id&&v.scene_id===s.scene_id)?.screen_text??authored[i]?.screen_text
        const text=(Array.isArray(lines)?lines:[lines]).filter((v:any)=>typeof v==='string'&&v.trim()).slice(0,3).map((v:string)=>v.trim().slice(0,120)).join('\n')
        return text&&Number.isFinite(starts[i])&&(starts[i+1]??end)>starts[i]?[{start:starts[i],end:starts[i+1]??end,text,...(plan.editorial_profile==='concise_source/v1'?{editorial_profile:'concise_source/v1'}:{})}]:[]
    })
}

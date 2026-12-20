import {outputFormatForProject} from './stdOutputFormat'

export const PRODUCT_VISUAL_CONTRACT='shopping_product_visual_plan/v1'
const moves=['push_in','pull_out','pan_left','pan_right','pan_up','pan_down']
/** New source-first campaigns opt in; saved apparel and all longform plans retain their path. */
export function productVisualPlan(project:any):any|null {
    if(outputFormatForProject(project).mode!=='shorts')return null
    const plan=(project.project_payload?.structure||project.pregenerated_structure||project.structure||{}).shopping_product_visual_plan
    if(plan?.contract!==PRODUCT_VISUAL_CONTRACT)return null
    if(!Array.isArray(plan.shots)||!plan.shots.length||plan.shots.length>24)throw Error('상품 원본 영상 계획을 확인하세요.')
    const numbers=plan.shots.map((s:any)=>s.scene_number)
    if(new Set(numbers).size!==numbers.length||plan.shots.some((s:any)=>!Number.isSafeInteger(s.scene_number)||s.scene_number<1
        ||!/^[a-f0-9]{64}$/.test(s.source_sha256||'')||!moves.includes(s.camera?.kind)
        ||typeof s.ai_video!=='boolean'||typeof s.source_evidence!=='string'||!s.source_evidence.trim()))throw Error('상품 원본·구도·움직임의 연결을 확인하세요.')
    return plan
}
export function productVideoForScene(project:any,number:number) {
    const shot=productVisualPlan(project)?.shots.find((s:any)=>s.scene_number===number)
    return shot?{...shot,engine:shot.ai_video?'flow':'source_photo_motion'}:null
}

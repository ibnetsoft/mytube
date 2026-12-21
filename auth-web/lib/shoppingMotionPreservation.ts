import { shoppingAssetsForProject } from './shoppingAssetLibrary'
import { createHash } from 'crypto'
import { outputFormatForProject } from './stdOutputFormat'
import {productVisualPlan} from './shoppingProductVisuals'

export function shoppingMotionPolicy(project:any) {
    if(productVisualPlan(project))return null
    if (!shoppingAssetsForProject(project) || outputFormatForProject(project).mode!=='shorts') return null
    const ugc=project.project_payload?.structure?.shopping_video_plan?.format==='ugc_review'
        &&project.project_payload.structure.shopping_video_plan.ugc?.contract==='shopping_ugc_direction/v1'
    return { contract:'shopping_motion_policy/v1', preferred_motion:ugc?'stationary_presenter_gesture':'reviewed_eye_apertures_only',
        protect:['face_geometry','garment_color','neckline','shoulder_seams','sleeve_hems',...(!ugc?['fabric_folds']:[]),'hands','background'],
        ...(ugc?{review_profile:'ugc_design_identity/v1',allow_motion_caused_folds:true}:{}),
        require_product_review:true, motion_texture:'approved_source', preparation_contract:'shopping_motion_preparation/v1',
        prepare_from_current_source:true }
}

/** The source image's reviewed mask is frozen with that exact image, never a later pose. */
export function shoppingMotionManifest(project:any, image:any, instructions:string, prompt:string) {
    if (!shoppingMotionPolicy(project)) return null
    const value=image?.metadata?.shopping_motion_preservation
    if (!value) return null
    const actionHash=createHash('sha256').update(JSON.stringify([instructions,prompt])).digest('hex')
    if (value.instruction_sha256!==actionHash) return null // A different action needs its own reviewed parts.
    if (value.contract!=='shopping_protected_eyes/v1'||value.source_sha256!==image.metadata?.sha256
        ||value.pixel_reviewed!==true||value.moving_part!=='eye_apertures'
        ||JSON.stringify(value.canvas)!=='[720,1280]'||!Array.isArray(value.polygons)||value.polygons.length!==2
        ||!Array.isArray(value.tracking_rois)||value.tracking_rois.length!==2) throw Error('착장 원본과 눈 동작 검수 자료가 일치하지 않습니다.')
    return value
}

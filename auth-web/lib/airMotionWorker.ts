import { canonical, validateMotionPlan, type MotionPlan } from './airMotionPlan'
import { compileFrozenMotionPlan } from './airMotionFrozenAdapter'
import type { PreparedAnimation } from './airMotionPreparedAdapter'
import {regionPackageFromReviewed} from './airMotionPreparedAdapter'
import {assertMotionStagingEnvironment} from './airMotionStaging'
import {MOTION_STORAGE_BUCKETS,motionStorageBucket,PRIVATE_MOTION_TRANSPORT} from './airMotionStorage'

export const AIR_MOTION_JOB='render_air_motion'
export const AIR_MOTION_RENDERER='air_worker_canvas_ffmpeg'
export const AIR_MOTION_COMPILERS=['air-motion-core/0.1.0','air-motion-core/0.2.0','air-motion-core/0.3.0']
export const AIR_MOTION_FEATURES=['still-camera','psd-raster-mask-camera-depth','source-state-schedule','prepared-ambient-png','prepared-mouth','prepared-blink','prepared-expression','psd-source-bound-layers','prepared-region-mesh','technical-fixture-only']
export const airMotionCapability=()=>({contract:'air_motion_plan:v1',renderer:AIR_MOTION_RENDERER,compilers:[...AIR_MOTION_COMPILERS],features:[...AIR_MOTION_FEATURES]})
export function supportsAirMotion(value:any){const c=value?.air_motion;return c?.contract==='air_motion_plan:v1'&&c.renderer===AIR_MOTION_RENDERER&&Array.isArray(c.compilers)&&Array.isArray(c.features)&&AIR_MOTION_COMPILERS.every(v=>c.compilers.includes(v))&&AIR_MOTION_FEATURES.every(v=>c.features.includes(v))}
/** Hard-off in production, regardless of the alternative engine policy. */
export function isolatedAirMotion(url?:string){if(process.env.NODE_ENV==='production'||process.env.AIR_MOTION_ISOLATED_TEST!=='1')return false;try{return !url||['127.0.0.1','localhost','[::1]'].includes(new URL(url).hostname)}catch{return false}}
/** Deployment opt-in only. No public flag and no change to the AE default. */
export function centralAirMotion(){if(process.env.AIR_MOTION_CENTRAL_ENABLED!=='1')return false;assertMotionStagingEnvironment();return true}
export function supportsCentralMotion(value:any){return supportsAirMotion(value)&&Array.isArray(value.air_motion.transports)&&value.air_motion.transports.includes('supabase-scoped/v1')&&(motionStorageBucket()==='content-assets'||value.air_motion.transports.includes(PRIVATE_MOTION_TRANSPORT))}
export function narrowMotionJobTypes(types:string[],authorized:any,reported:any,url?:string){return types.filter(t=>t!==AIR_MOTION_JOB||((isolatedAirMotion(url)&&supportsAirMotion(authorized)&&supportsAirMotion(reported))||(centralAirMotion()&&supportsCentralMotion(authorized)&&supportsCentralMotion(reported))))}
export async function assertWorkerMotionPlan(plan:MotionPlan,projectId:string){await validateMotionPlan(plan);if(plan.projectId!==projectId||!AIR_MOTION_COMPILERS.includes(plan.compiler)||plan.requiredFeatures.some(f=>!AIR_MOTION_FEATURES.includes(f)))throw Error('Native project/compiler/features mismatch');const receiptIdentity=JSON.stringify({source_assets:plan.assets.map(a=>({id:a.id,sha256:a.sha256})),cuts:plan.cuts.map(c=>({scene_id:c.sceneId,cut_id:c.cutId,start:c.start,end:c.end}))}).replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));if(receiptIdentity.length>160*1024||plan.audio.pcm.sampleCount*4>128*1024*1024)throw Error('Native job receipt/PCM profile resource limit exceeded')}

export type MotionJobInput={contract:'air_motion_job/v1';renderer:typeof AIR_MOTION_RENDERER;project_id:string;plan_sha256:string;bundle_sha256:string;bundle:{drive_file_id?:string;local_path?:string;storage_bucket?:string;storage_path?:string};qualification:'technical_fixture'|'reviewed_sources'}
export function assertMotionJobInput(v:any){
    if(v?.contract!=='air_motion_job/v1'||v.renderer!==AIR_MOTION_RENDERER||typeof v.project_id!=='string'||!v.project_id||!['technical_fixture','reviewed_sources'].includes(v.qualification)||!['plan_sha256','bundle_sha256'].every(k=>/^[a-f0-9]{64}$/.test(v[k]))||!v.bundle||Object.keys(v.bundle).some(k=>!['drive_file_id','local_path','storage_bucket','storage_path'].includes(k))||Number(!!v.bundle.local_path)+Number(!!v.bundle.drive_file_id)+Number(!!v.bundle.storage_path)!==1)throw Error('Invalid native motion job contract')
    if(v.bundle.storage_path){if(v.qualification!=='reviewed_sources'||!MOTION_STORAGE_BUCKETS.includes(v.bundle.storage_bucket)||!/^[a-zA-Z0-9_-]+$/.test(v.project_id)||v.bundle.storage_path!==`std-projects/${v.project_id}/air-motion/inputs/${v.plan_sha256}/${v.bundle_sha256}.zip`)throw Error('Invalid scoped native package')}
    else if(v.bundle.storage_bucket)throw Error('Unexpected native storage bucket')
    return v as MotionJobInput
}

/** Read existing preparation records, never generate assets or invent approval.
 * The handoff stores the existing PreparedAnimation shape in metadata.result;
 * unexported AE-local files remain preparation_required, not an implicit success.
 */
export async function connectPreparedMotion(input:Omit<Parameters<typeof compileFrozenMotionPlan>[0],'prepared'>,records:any[]){
    const prepared:Record<string,PreparedAnimation>={},missing:{scene:number;cut:string;asset:string;reason:string;prepare:string}[]=[]
    const ordered=input.frozen.ordered||input.frozen.scenes||[]
    for(const [i,scene]of ordered.entries()){
        const cut=scene.cut_id||`${scene.number}:${i}`,needed=!!(scene.editor_effect_directions?.length||scene.ambient_loops?.length||scene.wuxia_timeline||scene.preparation)
        const candidates=records.filter(r=>r.project_id===input.projectId&&String(r.scene_number)===String(scene.number)&&r.metadata?.enabled!==false&&r.metadata?.cut_id===cut)
        const ready=candidates.filter(r=>['prepared','approved'].includes(r.metadata.state)&&r.metadata.result?.air_motion_prepared?.assets)
        if(ready.length>1)throw Error('Ambiguous prepared assets; select one source-bound handoff')
        if(ready.length){const r=ready[0],p=r.metadata.result.air_motion_prepared
            if(r.metadata.source_sha256!==scene.source.metadata.sha256)throw Error('Prepared source SHA changed')
            for(const region of p.regions||[]){
                const source=region.sourceId===scene.source.id?{id:scene.source.id,sha256:scene.source.metadata.sha256}:p.assets.find((v:any)=>v.id===region.sourceId)
                const selected=records.filter(a=>a.project_id===input.projectId&&a.scene_number===scene.number&&a.metadata?.kind==='region_motion_plan'&&a.metadata.enabled===true&&a.metadata.input?.imageSha256===source?.sha256)
                if(selected.length!==1||canonical(selected[0].metadata.input.regions)!==canonical(region.regions.map((v:any)=>v.motion)))throw Error('Region motion was not explicitly selected in the existing editor')
                const current=selected[0].metadata.input,layer=records.find(a=>a.project_id===input.projectId&&a.id===current.layerPackage?.id&&a.metadata?.kind==='region_layer_package'),roleAssets:any={background:p.assets.find((a:any)=>a.id===region.plateId)}
                for(const v of region.regions)roleAssets['region:'+v.motion.id]=p.assets.find((a:any)=>a.id===v.assetId)
                const proof=await regionPackageFromReviewed({source,imageId:current.image.id,package:layer,motions:region.regions,roleAssets,protectedBoxes:region.protectedBoxes,backgroundAssetId:current.backgroundAssetId,layerId:region.layerId})
                if(proof.evidenceSha256!==region.evidenceSha256||region.qualification!=='reviewed_package')throw Error('Region approval receipt changed')
            }
            // Neither token/URL/paths nor AE output approval are carried into Plan.
            prepared[cut]=structuredClone(p)
        }else if(needed)missing.push({scene:scene.number,cut,asset:scene.source.id,reason:'선택한 효과의 source-bound PNG/receipt handoff가 없습니다.',prepare:'씬 편집의 입·눈·표정 준비 결과/기존 GIF 분해 PNG와 검수된 region_layer_package·PSD layer reference를 같은 원화 SHA로 저장하고 준비 handoff를 내보내세요. 원화나 음성을 새로 생성하지 않습니다.'})
    }
    if(missing.length)return {state:'preparation_required' as const,missing}
    try{return {state:'prepared' as const,plan:await compileFrozenMotionPlan({...input,prepared})}}
    catch(e){throw Error('Native preparation validation failed: '+String(e))}
}

/** Admission is separate from queue writes; callers must already hold ownership.
 * Stable identity is reused as the existing remote_render_queue primary key.
 */
export async function admitMotionJob(input:MotionJobInput,plan:MotionPlan,ownerProjectId:string){
    assertMotionJobInput(input);await assertWorkerMotionPlan(plan,ownerProjectId)
    if(input.project_id!==ownerProjectId||input.plan_sha256!==plan.planHash)throw Error('Admission project/Plan SHA mismatch')
    if(plan.requiredFeatures.includes('technical-fixture-only')&&input.qualification!=='technical_fixture')throw Error('Technical fixture cannot become reviewed artwork')
    return {job_type:AIR_MOTION_JOB,worker_group:'air-worker',metadata:{air_motion:input},identity:canonical([ownerProjectId,plan.planHash,input.bundle_sha256])}
}

export function assertMotionOutput(receipt:any,input:MotionJobInput){
    if(receipt?.contract!=='air_motion_output/v1'||receipt.project_id!==input.project_id||receipt.plan_sha256!==input.plan_sha256||receipt.renderer!==AIR_MOTION_RENDERER||receipt.decode?.passed!==true||receipt.fps!=='24/1'||!Number.isSafeInteger(receipt.frame_count)||receipt.frame_count<1||!['h264_nvenc','libx264'].includes(receipt.encoder)||!/^[a-f0-9]{64}$/.test(receipt.mp4_sha256)||!/^[a-f0-9]{64}$/.test(receipt.pcm_sha256)||!Array.isArray(receipt.cuts)||!Array.isArray(receipt.source_assets)||!AIR_MOTION_COMPILERS.includes(receipt.compiler)||receipt.quality_review?.state!=='pending_actual_review'||!['pending_actual_review','technical_fixture_verified'].includes(receipt.effects?.state))throw Error('Invalid native output receipt; AE approval cannot approve this output')
    if(receipt.renderer_version!=='air-motion-worker/0.1.0'||receipt.decode.full_video_decode!==true||receipt.decode.sync_offset_samples!==0||!Number.isFinite(receipt.video_duration)||Math.abs(receipt.video_duration-receipt.frame_count/24)>1e-6||!Number.isFinite(receipt.audio_presentation_duration)||Math.abs(receipt.audio_presentation_duration-receipt.video_duration)>1/24||!receipt.cuts.length||!receipt.source_assets.length||receipt.source_assets.some((a:any)=>!a.id||!/^[a-f0-9]{64}$/.test(a.sha256)))throw Error('Native output timing/version/source proof is incomplete')
}

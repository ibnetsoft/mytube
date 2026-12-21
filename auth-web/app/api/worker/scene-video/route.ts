import {createHash,timingSafeEqual} from 'node:crypto'
import {NextResponse} from 'next/server'
import {supabaseAdmin as db} from '@/lib/supabaseAdmin'
import {scenePanelSource} from '@/lib/stdScenePanelSource'
import {storageSourceForAsset} from '@/lib/stdSceneMedia'
import {downloadGcsObjectViaSignedUrl,getGcsObjectMetadata} from '@/lib/gcsStorage'
import {validWuxiaClip,WUXIA_CLIP,canEditWuxiaClip} from '@/lib/stdWuxiaClips'
import {generationMimes} from '@/lib/stdSceneVideoRequests'
import {sceneVideoSourceProject} from '@/lib/stdSceneVideoSource'
import {ugcQualityNotesDelivery,ugcReviewInput} from '@/lib/shoppingUgc'
export const dynamic='force-dynamic'
export const maxDuration=60
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status})
export async function POST(req:Request){
    const expected=process.env.SUPABASE_SERVICE_ROLE_KEY||'',token=(req.headers.get('authorization')||'').replace(/^Bearer /,'')
    if(!expected||Buffer.byteLength(token)!==Buffer.byteLength(expected)||!timingSafeEqual(Buffer.from(token),Buffer.from(expected)))return reply({error:'Unauthorized'},401)
    try{
        const body=await req.json()
        if(!/^[a-f0-9-]{36}$/i.test(body.job_id||''))return reply({error:'Invalid job'},400)
        const job=await db.from('std_project_assets').select('id,project_id,scene_number,created_at,metadata').eq('id',body.job_id).in('mime_type',generationMimes).maybeSingle()
        const m=job.data?.metadata
        if(job.error||!job.data||!m||m.state!=='processing'||m.worker_token!==body.worker_token)return reply({error:'영상 작업 임대를 확인하세요.'},409)
        const input=m.input,number=job.data.scene_number,projectId=job.data.project_id,leasedJobId=job.data.id
        const project=await db.rpc('std_scene_ae_project',{p_project_id:projectId,p_owner:m.owner_email,p_numbers:[number]})
        const [scene,images]=await Promise.all([
            db.from('std_project_scenes').select('id,scene_number,updated_at,metadata').eq('project_id',projectId).eq('scene_number',number).maybeSingle(),
            db.from('std_project_assets').select('id,project_id,scene_number,asset_type,status,created_at,metadata').eq('project_id',projectId).eq('scene_number',number).or('asset_type.eq.image,mime_type.eq.application/vnd.air.scene-video-source-review+json').in('status',['uploaded','assigned']).order('created_at',{ascending:false}).limit(100),
        ])
        if(project.error||scene.error||images.error)throw Error('현재 원화를 읽지 못했습니다.')
        const frozenScene=scene.data
        if(!frozenScene)return reply({error:'현재 씬을 찾을 수 없습니다.'},409)
        if(!project.data||!canEditWuxiaClip(project.data.status,false)||scene.data?.updated_at!==input.scene_revision)return reply({error:'작업 중 씬 또는 프로젝트가 변경되었습니다.'},409)
        const source=scenePanelSource(sceneVideoSourceProject(project.data,scene.data),scene.data,images.data||[]),ref=source&&storageSourceForAsset(source.image)
        if(!source||!ref||ref.gcsBucket!==input.source.bucket||ref.gcsPath!==input.source.path)return reply({error:'작업 중 원화가 변경되었습니다.'},409)
        const original=await downloadGcsObjectViaSignedUrl({bucket:ref.gcsBucket,objectPath:ref.gcsPath})
        if(createHash('sha256').update(original.buffer).digest('hex')!==input.source.sha256)return reply({error:'원화 파일이 변경되었습니다.'},409)
        const replacements=await db.from('std_project_assets').select('id,metadata').eq('project_id',projectId).eq('scene_number',number)
            .in('status',['uploaded','assigned']).gt('created_at',job.data.created_at)
            .or('asset_type.eq.video,metadata->>kind.eq.wuxia_state_clip').limit(20)
        if(replacements.error)throw Error('현재 씬 영상 버전을 확인하지 못했습니다.')
        if((replacements.data||[]).some((asset:any)=>asset.metadata?.generation_job_id!==leasedJobId))return reply({error:'생성 중 사용자가 씬 영상을 교체했습니다. 새 결과는 기존 요청에 보존하며 현재 영상을 덮어쓰지 않습니다.'},409)
        const video=body.video,review=body.review
        let productionRun:any=null
        if(m.production_run_id){
            const run=await db.from('std_ai_chat_production_runs').select(input.execution_scope==='shopping_apparel/v1'||input.shopping_motion_policy?.review_profile==='ugc_design_identity/v1'?'id,plan:std_ai_chat_production_plans!inner(settings)':'id').eq('id',m.production_run_id).eq('owner_email',m.owner_email).eq('project_id',projectId).eq('state','running').eq('stage','postproduction').eq('cancel_requested',false).maybeSingle()
            if(run.error||!run.data)return reply({error:'전체 제작이 취소되었거나 실행 상태가 변경되었습니다.'},409)
            productionRun=run.data
        }
        const productionPlan=Array.isArray(productionRun?.plan)?productionRun.plan[0]:productionRun?.plan
        const reviewInput=ugcReviewInput(input,productionPlan?.settings)
        let visualPolicy:any=null
        if(productionRun&&productionPlan?.settings?.script?.shopping?.format==='ugc_review'&&review?.delivery_policy?.contract==='ugc_quality_notes_delivery/v1'){
            const saved=await db.from('std_projects').select('policy:project_payload->ugc_quality_notes_delivery').eq('id',projectId).eq('employee_email',m.owner_email).maybeSingle()
            if(saved.error)throw Error('품질 메모 출력 정책을 읽지 못했습니다.')
            visualPolicy=saved.data?.policy
        }
        const scopedQualityDelivery=Boolean(productionRun&&productionPlan?.settings?.script?.shopping?.format==='ugc_review'
            &&ugcQualityNotesDelivery(visualPolicy,reviewInput,review,productionRun.id,projectId,number))
        if(!scopedQualityDelivery&&(input.shopping_motion_policy||input.shopping_product_motion) && (review?.face_geometry_passed!==true||review?.product_details_passed!==true))
            return reply({error:'의류 영상의 얼굴과 상품 디테일 검토를 확인하세요.'},422)
        if(input.provider==='source_photo_motion'&&(input.execution_scope!=='shopping_product/v1'
            ||review?.source_photo_motion?.contract!=='shopping_source_photo_motion/v1'
            ||review.source_photo_motion.source_sha256!==input.source.sha256
            ||review.source_photo_motion.original_product_sha256!==input.shopping_product_motion?.source_sha256
            ||review.source_photo_motion.ai_video_generated!==false))return reply({error:'상품 원본 사진 영상의 실제 제작 근거를 확인하세요.'},422)
        if(input.provider==='source_product_video'){
            const r=review?.source_video_edit,v=input.shopping_product_motion?.source_video
            if(!video||input.execution_scope!=='shopping_product/v1'||r?.contract!=='shopping_source_video_edit/v1'||!['original_video','image_fallback'].includes(r.mode)||r.source_video_sha256!==v?.sha256||r.source_image_sha256!==input.source.sha256||r.output_sha256!==video.sha256||r.ai_video_generated!==false||r.source_audio_included!==false||(r.mode==='original_video'&&(r.native_speed!==true||r.full_frame_retained!==true||r.start_seconds!==v.start_seconds||r.end_seconds>v.end_seconds+.001))||(r.mode==='image_fallback'&&(!r.reason||r.photo_motion?.source_sha256!==input.source.sha256||r.photo_motion?.original_product_sha256!==input.shopping_product_motion?.source_sha256)))return reply({error:'원본 상품 영상의 실제 편집·대체 근거를 확인하세요.'},422)
        }
        const ordinaryQualityNotes=input.provider==='flow'&&input.quality_policy==='anatomy_identity_required_quality_notes_allowed/v1'
            &&review?.disposition==='usable_with_quality_notes'&&review.anatomy_passed===true&&review.identity_passed===true
            &&Array.isArray(review.notes)&&review.notes.length>0&&review.notes.length<=30&&review.notes.every((n:unknown)=>typeof n==='string'&&n.trim().length>0&&n.length<=3000)
        if(!video||video.path!==`std-scene-video/${job.data.id}/clip.mp4`||!Number.isInteger(video.size)||video.size<=0||video.size>250*1024*1024
            ||!Number.isInteger(video.width)||!Number.isInteger(video.height)||video.width<360||video.height<360||video.width*video.height>16e6
            ||Math.abs(video.width/video.height-Number(input.aspect.split(':')[0])/Number(input.aspect.split(':')[1]))>.01
            ||typeof video.duration!=='number'||video.duration<=0||video.duration>(['source_photo_motion','source_product_video'].includes(input.provider)?180+2/24:30)||!Number.isFinite(video.duration)
            ||!/^[a-f0-9]{64}$/.test(video.sha256||'')||(!ordinaryQualityNotes&&!scopedQualityDelivery&&['passed','anatomy_passed','action_passed','identity_passed'].some(key=>review?.[key]!==true))||review.source_sha256!==input.source.sha256||review.output_sha256!==video.sha256)
            return reply({error:'영상 파일과 실제 출력 검토를 확인하세요.'},422)
        const stored=await getGcsObjectMetadata({bucket:video.bucket,objectPath:video.path})
        if(stored.size!==video.size||stored.contentType!=='video/mp4')return reply({error:'영상 업로드를 확인하세요.'},422)
        const uploaded=await downloadGcsObjectViaSignedUrl({bucket:video.bucket,objectPath:video.path})
        if(uploaded.buffer.length!==video.size||createHash('sha256').update(uploaded.buffer).digest('hex')!==video.sha256)return reply({error:'업로드된 영상의 파일 해시가 다릅니다.'},422)
        const id=createHash('sha256').update(job.data.id+':clip').digest('hex')
        const assetId=`${id.slice(0,8)}-${id.slice(8,12)}-5${id.slice(13,16)}-a${id.slice(17,20)}-${id.slice(20,32)}`
        const clip={contract:WUXIA_CLIP,asset_id:assetId,state_asset_id:input.state_asset_id,source_state_sha256:input.source.sha256,sha256:video.sha256,
            gcs_bucket:video.bucket,gcs_path:video.path,width:video.width,height:video.height,duration_seconds:video.duration,
            source_in_seconds:0,start_offset_seconds:0,play_seconds:Math.min(video.duration,input.scene_duration||video.duration)}
        if(input.state_asset_id&&!validWuxiaClip(clip))return reply({error:'씬 상태 영상의 규격과 사용 길이를 확인하세요.'},422)
        const asset={id:assetId,project_id:projectId,scene_number:number,asset_type:input.state_asset_id?'other':'video',status:'assigned',
            mime_type:'video/mp4',file_name:`scene-${number}-generated.mp4`,file_size:video.size,
            metadata:{kind:input.state_asset_id?'wuxia_state_clip':'scene_generated_video',ready:true,enabled:true,
                ...(input.state_asset_id?{clip}:{}),storage_provider:'gcs',gcs_bucket:video.bucket,gcs_path:video.path,sha256:video.sha256,
                source_sha256:input.source.sha256,duration_seconds:video.duration,production_run_id:m.production_run_id||null,generation_job_id:job.data.id,provider:input.provider||'gemini',output_review:review,quality_notes:review.notes||[],reference_inputs:input.references||[],content_identity:input.content_identity,
                ...(input.shopping_product_motion?{shopping_product_motion:input.shopping_product_motion}:{})}}
        const inserted=await db.from('std_project_assets').upsert(asset,{onConflict:'id',ignoreDuplicates:true})
        if(inserted.error)throw Error('씬 영상 연결 저장 실패')
        if(input.shopping_product_motion){
            // Media adoption keeps the frozen source/direction revision. Source edits
            // still fail the existing CAS; this job's own selection is not a stale edit.
            const pointer=await db.from('std_project_scenes').update({metadata:{...frozenScene.metadata,
                video_asset_id:assetId,video_url:`/api/std/projects/${projectId}/assets/file?assetId=${assetId}`,
                director_visual_preview:{asset_id:assetId,sha256:video.sha256,source_asset_id:source.image.id,
                    generation_job_id:job.data.id,duration_seconds:video.duration,fps:24,status:'ready'}},updated_at:frozenScene.updated_at})
                .eq('id',frozenScene.id).eq('project_id',projectId).eq('updated_at',input.scene_revision).select('id').single()
            if(pointer.error)throw Error('상품 원본 영상의 씬 선택이 변경되었습니다. 생성 결과는 보존했습니다.')
        }
        const touch=await db.from('std_projects').update({updated_at:new Date().toISOString()}).eq('id',projectId).eq('employee_email',m.owner_email)
        if(touch.error)throw Error('프로젝트 갱신 실패')
        return reply({clip_id:assetId})
    }catch(error){return reply({error:error instanceof Error?error.message:'씬 영상 등록 실패'},503)}
}

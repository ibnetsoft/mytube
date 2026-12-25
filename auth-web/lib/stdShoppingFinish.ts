import {join} from 'path'
import {existsSync,readFileSync} from 'fs'
import sharp, {type Metadata} from 'sharp'
import {supabaseAdmin as db} from './supabaseAdmin'
import {ProductionPlanError} from './stdAiChatProductionPlans'
import {isShoppingAutomation} from './stdShoppingSettings'
import {loadStdProjectAssets} from './stdProjectAssets'
import {selectNarrationAsset,assetMatchesContentRevision,projectContentIdentity} from './stdContentIdentity'
import {voiceSpeechHash} from './stdAiChatVoicePlan'
import {ttsJobFingerprint,ttsSourceHash} from './stdTtsJobs'
import {downloadGcsObject,uploadGcsBuffer,gcsBucketName} from './gcsStorage'
import {outputSubtitleDefaults} from './stdOutputFormat'
import {advanceFlowClips} from './stdFlowProduction'
import {scenePanelSource} from './stdScenePanelSource'
import {storageSourceForAsset} from './stdSceneMedia'
import {enqueueStdProjectRender} from './stdRenderQueue'
import {shoppingHash,shoppingId,shoppingMp4Info,shoppingSource} from './stdShoppingMedia'
import {cancelledShoppingRenderCanResume} from './stdShoppingRenderRecovery'
import {productVisualPlan} from './shoppingProductVisuals'
import {ugcRenderDisclosure} from './shoppingUgc'

async function read(q:any){const r=await q;if(r.error)throw new Error('쇼핑쇼츠 제작 기록을 저장하지 못했습니다.');return r.data}
const call=(name:string,args:any)=>read(db.rpc(name,args))
export async function shoppingBoundary(run:any,project:any,patch:any={},progress:any={},runPatch:any={},assets:any[]=[]) {
    const ok=await call('std_shopping_production_boundary',{p_run:run.id,p_lease:run.lease_token,p_project:project.id,p_project_revision:project.updated_at,
        p_payload:patch,p_progress:progress,p_run_patch:runPatch,p_assets:assets})
    if(!ok)throw new ProductionPlanError('쇼핑쇼츠 또는 웹 프로젝트가 변경되었습니다. 현재 상태를 확인하세요.',409)
}
// The original instrumental created for the approved Jeju edit. Keep the exact cue with the run.
async function travelMusicAsset(run:any,project:any){
    const bytes=readFileSync(join(process.cwd(),'lib','travel-original.mp3'))
    const sha=shoppingHash(bytes),path=`std-projects/${project.id}/shopping/${run.id}/travel-${sha}.mp3`
    await uploadGcsBuffer({objectPath:path,buffer:bytes,contentType:'audio/mpeg'})
    if(shoppingHash(await downloadGcsObject({bucket:gcsBucketName(),objectPath:path}))!==sha)throw Error('여행 배경음악 저장 검증에 실패했습니다.')
    return {id:shoppingId(run.id,'travel-bgm'),asset_type:'original',file_name:'travel-original.mp3',mime_type:'audio/mpeg',file_size:bytes.length,
        metadata:{kind:'travel_vlog_bgm',audio_role:'bgm',production_run_id:run.id,sha256:sha,gcs_bucket:gcsBucketName(),gcs_path:path,storage_provider:'gcs'}}
}
export async function prepareShoppingProject(run:any,projectId:string){
    if(!isShoppingAutomation(run.plan.settings))return
    const p=await read(db.from('std_projects').select('*').eq('id',projectId).eq('employee_email',run.owner_email).single())
    if(p.project_payload?.shopping_automation?.run_id===run.id)return
    const settings=run.plan.settings.script.shopping,rows=p.project_payload?.subtitles||[]
    const travel=settings.travel?.profile==='travel_vlog/v1'
    const voice=travel?'n2fbxG88jqAoaVPUy3IG':'TX3LPaxmHKxFdv7VOQHJ'
    const music=travel?await travelMusicAsset(run,p):null
    const subtitles=rows.map((r:any,i:number)=>{
        const text=String(r.text||'').trim().replace(/[ \t]+/g,' ')
        if(!travel||!text)return {...r,voice_id:voice}
        // Keep the writer's scene-specific delivery when it fits conversational travel narration.
        const planned=r.voice_performance?.text===text?r.voice_performance.cues?.[0]?.tag:null
        const tag=i===0||i===rows.length-1?'curious':['happy','excited','curious','soft voice','calm voice'].includes(planned)?planned:
            /[?？]$/.test(text)?'curious':/[!！]$/.test(text)?'excited':'happy'
        return {...r,voice_id:voice,voice_performance:{version:1,text,cues:[{offset:0,tag}]}}
    })
    await shoppingBoundary({...run,project_id:projectId},p,{shopping_automation:{contract:settings.contract,run_id:run.id,settings},
        voice_id:voice,tts_provider:'elevenlabs',tts_model_id:travel?'eleven_v3':'eleven_multilingual_v2',tts_speed:1,
        subtitles,render_settings:{...p.project_payload?.render_settings,...p.project_payload?.structure?.render_settings,
            ...outputSubtitleDefaults('9:16'),subtitle_font_family:'Noto Sans KR',subtitle_font_size:'8',
            ...(music?{bgm_asset_id:music.id,bgm_volume:.18,bgm_loop:true,bgm_fade_in:.25,bgm_fade_out:.65,
                subtitles_enabled:true,subtitle_text_color:'#ffffff',subtitle_stroke_color:'#111111',subtitle_stroke_width:5,
                subtitle_max_chars:'16',subtitle_bg_enabled:false}:{}),
            output_format:{version:1,mode:'shorts',aspect_ratio:'9:16'},shorts_production:{version:1,target_seconds:settings.target_seconds,structure:p.project_payload?.structure?.shorts_production?.structure||'explain'}}},
        {},{},music?[music]:[])
}
async function assetsFor(id:string){const r=await loadStdProjectAssets(db,id,'*');if(r.error)throw r.error;return r.data||[]}
function recording(project:any,assets:any[]){
    const a=selectNarrationAsset(project,assets)
    if(!a||!assetMatchesContentRevision(project,a)||!a.metadata?.subtitle_timeline?.length||!/^[a-f0-9]{64}$/.test(a.metadata?.sha256||''))throw Error('현재 대본의 실제 녹음·시간축을 확인하세요.')
    return a
}
async function storedBytes(asset:any){const s=storageSourceForAsset(asset);if(!s)throw Error('저장된 미디어 경로가 없습니다.');return downloadGcsObject({bucket:s.gcsBucket||s.bucket,objectPath:s.gcsPath||s.path})}
async function imageAsset(run:any,project:any,kind:string,bytes:Buffer,extra:any={}){
    const id=shoppingId(run.id,kind),sha=shoppingHash(bytes),path=`std-projects/${project.id}/shopping/${run.id}/${kind}-${sha}.png`
    await uploadGcsBuffer({objectPath:path,buffer:bytes,contentType:'image/png'})
    if(shoppingHash(await downloadGcsObject({bucket:gcsBucketName(),objectPath:path}))!==sha)throw Error('커버 저장소 재조회가 다릅니다.')
    return {id,asset_type:'original',file_name:kind+'.png',mime_type:'image/png',file_size:bytes.length,metadata:{kind,production_run_id:run.id,sha256:sha,gcs_bucket:gcsBucketName(),gcs_path:path,storage_provider:'gcs',...extra}}
}
export function shoppingCoverTitle(raw:string){
    if(raw.includes('\n')||Array.from(raw).length<14)return raw
    const words=raw.split(/\s+/);if(words.length<2)return raw
    const choices=words.slice(1).map((_,i)=>{const left=words.slice(0,i+1).join(' '),right=words.slice(i+1).join(' ');return {left,right,score:Math.abs(Array.from(left).length-Array.from(right).length)-(/[,，:：]$/.test(left)?4:0)}})
    const best=choices.sort((a,b)=>a.score-b.score)[0];return best.left+'\n'+best.right
}
export async function shoppingCoverFrames(project:any,original:Buffer){
    const rawBackground=await sharp(original,{limitInputPixels:30_000_000}).resize(1080,1920,{fit:'contain',background:'#111827'}).png().toBuffer()
    const screenText=(project.project_payload?.structure?.scenes||[])[0]?.screen_text
    const ugc=ugcRenderDisclosure(project,1).shopping_ugc_disclosure
    const fallback=project.project_payload?.shopping_automation?.settings?.travel?.profile==='travel_vlog/v1'?'여기, 어디일까요?':project.title
    const rawTitle=String(ugc?project.title:(Array.isArray(screenText)?screenText[0]:screenText)||fallback).trim()
    const title=shoppingCoverTitle(Array.from(rawTitle).length>120?Array.from(rawTitle).slice(0,119).join('')+'…':rawTitle)
    const escaped=title.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!))
    const fontfile=[join(process.cwd(),'public/fonts/NotoSansKR-Bold.ttf'),join(process.cwd(),'auth-web/public/fonts/NotoSansKR-Bold.ttf')].find(existsSync)
    if(!fontfile)throw Error('쇼핑 커버의 한국어 글꼴을 확인하세요.')
    let fontSize=76,text:Buffer,tm:Metadata
    while(true){
        text=await sharp({text:{text:`<span foreground="white">${escaped}</span>`,font:`Noto Sans KR Bold ${fontSize}`,fontfile,width:918,align:'centre',rgba:true}}).png().toBuffer()
        tm=await sharp(text).metadata()
        if(tm.height!<=360||fontSize<=32)break
        fontSize-=4
    }
    const shadeHeight=tm.height!+80
    const apparel=project.project_payload?.structure?.shopping_asset_plan?.garment_kind
    // New apparel covers keep the model's face, neckline and shoulders clear.
    // Saved covers return above and retain their original editable placement.
    const shadeTop=productVisualPlan(project)||['tops','outerwear'].includes(apparel)?1920-64-shadeHeight:80,textTop=shadeTop+40
    const background=await sharp(rawBackground).composite([{input:Buffer.from(`<svg width="1080" height="${shadeHeight}"><rect width="1080" height="${shadeHeight}" fill="#111827" fill-opacity=".87"/></svg>`),left:0,top:shadeTop}]).png().toBuffer()
    const badges=ugc?[{input:await sharp({text:{text:`<span foreground="white" background="#111827">${ugc.text}</span>`,font:'Noto Sans KR Bold 30',fontfile,rgba:true}}).png().toBuffer(),left:40,top:40}]:[]
    const final=await sharp(background).composite([{input:text,left:Math.round((1080-tm.width!)/2),top:textTop},...badges]).png().toBuffer()
    return {background,final,title,fontSize,textTop,textHeight:tm.height!}
}
export async function makeShoppingCover(run:any,project:any,scenes:any[],assets:any[]){
    if(project.project_payload?.shorts_cover_design?.production_run_id===run.id)return false
    if(project.project_payload?.shorts_cover_design)throw new ProductionPlanError('사용자가 저장한 커버를 보존했습니다. 자동 제작의 커버 설정을 확인하세요.',409)
    const source=scenePanelSource(project,scenes[0],assets);if(!source)throw Error('커버에 사용할 실제 씬 이미지가 없습니다.')
    const {background,final,title,fontSize,textTop,textHeight}=await shoppingCoverFrames(project,await storedBytes(source.image))
    const bg=await imageAsset(run,project,'shopping_cover_background',background,{source_asset_id:source.image.id}),fg=await imageAsset(run,project,'shopping_cover_final',final,{source_asset_id:bg.id})
    const url=(id:string)=>`/api/std/projects/${project.id}/assets/file?assetId=${id}`
    const design={contract:'shorts-cover/v1',production_run_id:run.id,revision:shoppingId(run.id,'cover-revision'),width:1080,height:1920,background_asset_id:bg.id,final_asset_id:fg.id,background_url:url(bg.id),url:url(fg.id),fit:'contain',focus_x:.5,focus_y:.5,
        text_layers:[{id:'hook',text:title,fontSize:fontSize/2.25,fontFamily:'Noto Sans KR',color:'#ffffff',strokeColor:'#111827',strokeWidth:0,x:50,y:(textTop+textHeight/2)/1920*100},...(ugcRenderDisclosure(project,1).shopping_ugc_disclosure?[{id:'ugc-disclosure',text:ugcRenderDisclosure(project,1).shopping_ugc_disclosure!.text,fontSize:30/2.25,fontFamily:'Noto Sans KR',color:'#ffffff',strokeColor:'#111827',strokeWidth:1,x:20,y:3}]:[])],saved_at:new Date().toISOString()}
    await shoppingBoundary(run,project,{shorts_cover_design:design},{shorts_cover_completed:true},{},[bg,fg])
    return true
}
export async function advanceShoppingFinish(run:any,checkpoint:(p:any)=>Promise<any>){
    if(!isShoppingAutomation(run.plan.settings))throw Error('쇼핑쇼츠 자동 제작 범위가 아닙니다.')
    const project=await read(db.from('std_projects').select('*').eq('id',run.project_id).eq('employee_email',run.owner_email).single())
    const submitted=run.stage==='render'&&project.submitted_at&&project.progress_payload?.shopping_submission_run_id===run.id&&project.status==='review_requested'
    if(!submitted&&(project.submitted_at||!['claimed','in_progress'].includes(project.status)))throw new ProductionPlanError('웹 프로젝트의 현재 제작 상태를 확인하세요.',409)
    const assets=await assetsFor(project.id)
    if(run.stage==='voice'){
        if(!run.voice_job_id&&!project.progress_payload?.subtitle_tts_completed){
            const rows=project.project_payload?.subtitles||[],segments=rows.filter((r:any)=>String(r.text||'').trim()).map((r:any)=>({text:r.text,voice_id:r.voice_id,direction:r.voice_direction||'',...(r.voice_performance?{performance:r.voice_performance}:{})}))
            if(!segments.length||segments.some((s:any)=>!s.voice_id))throw Error('내레이션 발화·목소리를 확인하세요.')
            const travel=run.plan.settings.script.shopping.travel?.profile==='travel_vlog/v1'
            const body={provider:'elevenlabs',model_id:travel?'eleven_v3':'eleven_multilingual_v2',...(travel?{stability:.5,similarity_boost:.8}:{}),voice_id:project.project_payload.voice_id,multi_voice:false,voice_segments:segments,speed:1,preserve_existing_audio:true,spoken_gap_seconds:.17}
            await call('std_ai_chat_enqueue_voice',{p_run:run.id,p_lease:run.lease_token,p_project_revision:project.updated_at,p_user:String(project.user_id),p_fingerprint:ttsJobFingerprint(body),p_source_hash:ttsSourceHash(project),p_body:body})
            return checkpoint({voice_phase:'synthesize',detail:'한국어 내레이션·실제 발화 시간축 생성 중'})
        }
        if(run.voice_job_id){const job=await read(db.from('std_tts_jobs').select('status,error,result').eq('id',run.voice_job_id).eq('production_run_id',run.id).single());if(['failed','cancelled'].includes(job.status))throw Error(job.error||'음성 생성이 중단되었습니다.');if(job.status!=='completed')return checkpoint({detail:'한국어 내레이션·자막 시간축 생성 중'});if(project.progress_payload?.tts_asset_id!==job.result?.asset_id)throw Error('완료 녹음과 선택 녹음이 다릅니다.')}
        const audio=recording(project,assets),bytes=await storedBytes(audio)
        if(shoppingHash(bytes)!==audio.metadata.sha256||bytes.length<256)throw Error('실제 녹음 파일 재조회 검증에 실패했습니다.')
        await shoppingBoundary(run,project,{}, {},{speech_hash:voiceSpeechHash(project),voice_asset_id:audio.id,voice_sha256:audio.metadata.sha256,voice_phase:'confirmed',voice_review:{method:'recording_file_and_clock_checks',perceptual_review:'not_performed',paid_voice_review:false,asset_id:audio.id,sha256:audio.metadata.sha256,quality_notes:['유료 음성 검수 제외. 발음·억양의 청취 합격을 판정하지 않았습니다.']}})
        return checkpoint({stage:'postproduction',detail:'음성 파일·시간축 확인 완료 · 선택 영상과 커버 준비'})
    }
    const audio=recording(project,assets)
    if(audio.id!==run.voice_asset_id||audio.metadata.sha256!==run.voice_sha256||voiceSpeechHash(project)!==run.speech_hash||run.voice_review?.paid_voice_review!==false)throw new ProductionPlanError('확정 음성 또는 대본이 변경되었습니다.',409)
    const scenes=await read(db.from('std_project_scenes').select('*').eq('project_id',project.id).order('scene_number').limit(1000))
    if(run.stage==='postproduction'){
        const detail=await advanceFlowClips(run,project,audio);if(detail)return checkpoint({detail})
        if(await makeShoppingCover(run,project,scenes,assets))return checkpoint({detail:'세로 커버 저장 완료 · 최종 출력 준비'})
        const jobId=shoppingId(run.id,'render-job'),taskId=shoppingId(run.id,'render-task')
        const metadata={kind:'shopping_render',state:'queued',production_run_id:run.id,remote_task_id:taskId,source_hash:shoppingSource(project,scenes),voice_sha256:run.voice_sha256}
        const ok=await call('std_shopping_submit_render',{p_run:run.id,p_lease:run.lease_token,p_project_revision:project.updated_at,
            p_job:{id:jobId,asset_type:'original',file_name:'shopping-render.json',mime_type:'application/vnd.air.shopping-render+json',file_size:0,metadata}})
        if(!ok)throw new ProductionPlanError('최종 출력 제출 전에 프로젝트가 변경되었습니다.',409)
        return checkpoint({stage:'render',detail:'원본·음성·커버 확정 및 자동 제출 완료 · 최종 MP4 준비'})
    }
    const job=assets.find((a:any)=>a.id===run.render_job_id)
    if(!job||job.metadata?.source_hash!==shoppingSource(project,scenes))throw new ProductionPlanError('출력 원본이 변경되었습니다. 기존 결과를 보존했습니다.',409)
    const queue=await read(db.from('remote_render_queue').select('id,status,error_message,metadata,updated_at').eq('id',job.metadata.remote_task_id).eq('email',run.owner_email).maybeSingle())
    if(!queue){
        await enqueueStdProjectRender(project.id,{jobId:job.id,taskId:job.metadata.remote_task_id,shoppingRunId:run.id})
        return checkpoint({detail:'세로형 최종 MP4 렌더 접수 완료'})
    }
    if(queue.metadata?.std_web_project_id!==project.id||queue.metadata?.ae_mouth_job_id!==job.id)throw Error('출력 작업의 원본 연결이 다릅니다.')
    if(cancelledShoppingRenderCanResume(run,queue)){
        const active=await read(db.from('std_ai_chat_production_runs').select('id').eq('id',run.id).eq('lease_token',run.lease_token).eq('cancel_requested',false).eq('state','running').maybeSingle())
        if(!active)throw new ProductionPlanError('출력 복구 전에 제작 상태가 변경되었습니다.',409)
        await read(db.from('remote_render_queue').update({status:'pending',error_message:null,message:'저장된 원본으로 출력 복구',progress:0,metadata:{...queue.metadata,shopping_auto_retries:0},updated_at:new Date().toISOString()})
            .eq('id',queue.id).eq('status','cancelled').eq('updated_at',queue.updated_at))
        return checkpoint({detail:'저장된 원본·음성·커버로 최종 출력 복구'})
    }
    if(queue.status==='failed'&&Number(queue.metadata?.shopping_auto_retries||0)<2){
        const active=await read(db.from('std_ai_chat_production_runs').select('id').eq('id',run.id).eq('lease_token',run.lease_token).eq('cancel_requested',false).maybeSingle())
        if(!active)throw new ProductionPlanError('출력 재시도 전에 제작 상태가 변경되었습니다.',409)
        await read(db.from('remote_render_queue').update({status:'pending',error_message:null,progress:0,metadata:{...queue.metadata,shopping_auto_retries:Number(queue.metadata.shopping_auto_retries||0)+1},updated_at:new Date().toISOString()}).eq('id',queue.id).eq('status','failed').eq('updated_at',queue.updated_at))
        return checkpoint({detail:'저장된 원본을 재사용해 최종 렌더 자동 복구 중'})
    }
    if(['failed','cancelled'].includes(queue.status))throw Error(queue.error_message||'최종 렌더가 중단되었습니다.')
    if(queue.status!=='completed')return checkpoint({detail:'세로형 최종 MP4 렌더 중'})
    const m=queue.metadata,path=m.gcs_path||m.storage_path,bucket=m.gcs_bucket||m.storage_bucket
    if(!path?.startsWith(`std-renders/${queue.id}/`))throw Error('완료 MP4 저장 경로를 확인하세요.')
    const bytes=await downloadGcsObject({bucket,objectPath:path}),info=shoppingMp4Info(bytes),sha=shoppingHash(bytes)
    const expected=Math.max(...audio.metadata.subtitle_timeline.map((r:any)=>Number(r.end??r.end_num)||0))
    if(Math.abs(info.duration_seconds-expected)>1)throw Error('완료 영상과 실제 자막·음성 길이가 다릅니다.')
    const sourceNotes=assets.flatMap((a:any)=>{const notes=a.metadata?.quality_notes||a.metadata?.output_review?.notes;return (Array.isArray(notes)?notes:[]).filter((n:any)=>typeof n==='string').map((detail:string)=>`${a.metadata?.output_review?.disposition==='rejected'?'제외 후보(최종 미사용) · ':''}${a.scene_number||'자료'}: ${detail}`)}).slice(0,30)
    const visualPlan=productVisualPlan(project),aiCuts=visualPlan?.shots.filter((s:any)=>s.ai_video).length||0
    const visualNote=visualPlan?.editorial_profile==='travel_vlog/v1'?`상품 사진을 바탕으로 만든 Flow 영상 ${aiCuts}컷 · AI 내레이션 · 오리지널 배경음악`:visualPlan?`판매페이지 원본 사진 연출 ${visualPlan.shots.length-aiCuts}컷 · AI 생성 영상 ${aiCuts}컷. 원본 사진 연출은 상품의 실제 동작·착용 시험을 뜻하지 않습니다.`:'상품 착장·연출은 AI 시각화이며 실제 착용·성능 보증이 아닙니다.'
    const finalId=shoppingId(run.id,'final-mp4'),review={method:'stored_mp4_container_and_source_identity_checks',final_voice_sha256:run.voice_sha256,perceptual_voice_review:'not_performed',paid_voice_review:false,quality_notes:[...sourceNotes,visualNote,'유료 음성 검수 제외. 발음·억양은 청취 승인하지 않았습니다.']}
    const accepted=await call('std_shopping_adopt_final',{p_run:run.id,p_lease:run.lease_token,p_project_revision:project.updated_at,p_final:{id:finalId,asset_type:'video',file_name:'shopping-shorts.mp4',mime_type:'video/mp4',file_size:bytes.length,
        metadata:{kind:'motion_final',job_id:job.id,production_run_id:run.id,remote_render_queue_id:queue.id,sha256:sha,gcs_bucket:bucket,gcs_path:path,storage_provider:'gcs',content_identity:projectContentIdentity(project),...info,review}}})
    if(!accepted)throw new ProductionPlanError('최종 영상 채택 전에 제작 상태가 변경되었습니다.',409)
    return checkpoint({stage:'done',state:'completed',final_asset_id:finalId,final_sha256:sha,detail:'최종 MP4 저장·세로 규격·음성 연결 확인 완료'})
}

export async function cancelShoppingRender(run:any){
    if(!run.render_job_id)return false
    const job=await read(db.from('std_project_assets').select('metadata').eq('id',run.render_job_id).eq('project_id',run.project_id).single())
    const task=job.metadata?.remote_task_id;if(!task)return false
    const row=await read(db.from('remote_render_queue').select('id,status').eq('id',task).eq('email',run.owner_email).maybeSingle())
    if(row?.status==='pending')await read(db.from('remote_render_queue').update({status:'cancelled',message:'쇼핑쇼츠 제작 취소'}).eq('id',row.id).eq('status','pending'))
    // Running render may finish its file, but cancellation prevents adoption/delivery.
    return false
}

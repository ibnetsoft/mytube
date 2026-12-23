import { randomUUID } from 'node:crypto'
import { bindLines,validateCast,performanceMode,captureVerified,type Actor } from './stdBlenderCast'
import { blenderSpeechIdentity } from './stdBlenderSpeech'
import { supabaseAdmin as db } from './supabaseAdmin'
import { selectNarrationAsset, assertAssetScope, assetContentIdentity } from './stdContentIdentity'
import { lipSyncPlan, lipSyncSceneStarts } from './stdLipSync'
import { sceneVideoGeneration } from './stdVideoGeneration'
import { storageSourceForAsset } from './stdSceneMedia'
import { downloadGcsObject, getGcsObjectMetadata } from './gcsStorage'
import { BLENDER_CONTRACT, blenderHash, blenderSettings, blenderEditable, blenderClock, storySource } from './stdBlenderScenePolicy'

export const BLENDER_COLUMNS='id,project_id,scene_id,scene_number,owner_email,fingerprint,status,input,result,error,lease_token,lease_until,created_at,updated_at'
export async function savedCast(id:string,owner:string):Promise<Actor[]>{
    const known=new Map<string,Actor>()
    // First assignment wins even if two tabs submit different casts at once.
    for(let start=0;;start+=500){
        const result=await db.from('std_blender_scene_jobs').select('actors:input->settings->cast')
            .eq('project_id',id).eq('owner_email',owner).not('input->settings->cast','is',null)
            .neq('status','cancelled').order('created_at').order('id').range(start,start+499)
        if(result.error)throw result.error
        const rows=result.data||[]
        for(const row of rows)for(const a of (Array.isArray(row.actors)?validateCast(row.actors,[]):[])){
            if(!known.has(a.role))known.set(a.role,{role:a.role,model:a.model})
        }
        if(rows.length<500)break
    }
    return Array.from(known.values())
}
export async function blenderContext(id:string,owner:string) {
    const p=await db.from('std_projects').select('*').eq('id',id).eq('employee_email',owner).maybeSingle()
    if(p.error)throw p.error
    if(!p.data)throw Error('프로젝트를 찾을 수 없습니다.')
    const [s,a]=await Promise.all([
        db.from('std_project_scenes').select('*').eq('project_id',id).order('scene_number'),
        db.from('std_project_assets').select('*').eq('project_id',id).eq('asset_type','audio').in('status',['uploaded','assigned']).order('created_at',{ascending:false}).limit(100),
    ])
    if(s.error||a.error)throw s.error||a.error
    const c={project:p.data,scenes:s.data||[],audioAssets:a.data||[]}
    lipSyncPlan(c.project,c.scenes,c.audioAssets)
    const audio=selectNarrationAsset(c.project,c.audioAssets)
    const recording=blenderHash([audio.id,audio.metadata,c.project.project_payload?.subtitles,c.project.project_payload?.render_settings])
    return {...c,audio,recording}
}
export async function queueBlenderScene(id:string,owner:string,number:number,value:any) {
    const c=await blenderContext(id,owner)
    if(!blenderEditable(c.project))throw Error('제출 전 편집 가능한 프로젝트에서 요청해 주세요.')
    const index=c.scenes.findIndex((s:any)=>Number(s.scene_number)===number),scene=c.scenes[index]
    if(!scene)throw Error('프로젝트에 없는 씬입니다.')
    const starts=lipSyncSceneStarts(c.project,c.scenes,c.audio)
    const story=value?.template==='script_3d'
    const clock=blenderClock(index===0&&story?0:starts[index],starts[index+1]??c.audio.metadata.subtitle_timeline.at(-1)?.end,24,story)
    const note=String(value?.note||'').trim()
    if(note.length>500)throw Error('추가 연출 요청은 500자 이내로 입력해 주세요.')
    const sourceStory=story?storySource(c.project,c.scenes,index,c.audio,clock,note):undefined
    let settings:any=blenderSettings(value,sourceStory)
    let recording:any=null
    if(sourceStory&&value.cast!==undefined){
        const cast=validateCast(value.cast,await savedCast(id,owner))
        const lines=bindLines(sourceStory.lines,cast,value.narrate===true)
        settings={...settings,story:{...sourceStory,lines},cast,narrate:value.narrate===true,...performanceMode(value,cast,clock.frames)}
        if(lines.some((l:any)=>l.actor)){
            const ref=storageSourceForAsset(c.audio)
            const sha256=String(c.audio.metadata?.sha256||'')
            if(!ref||!ref.gcsBucket||!ref.gcsPath||!/^[a-f0-9]{64}$/.test(sha256))
                throw Error('확정 음성 원본과 파일 검증값이 필요합니다. 음성 저장 상태를 확인해 주세요.')
            recording={id:c.audio.id,bucket:ref.gcsBucket,path:ref.gcsPath,sha256,
                speech_id:blenderSpeechIdentity(c.project,c.audio,number)}
        }
    }
    let source:any=null,sourceSha:string|null=null
    if(settings.template==='product_card') {
        const found=await db.from('std_project_assets').select('*').eq('project_id',id).eq('scene_number',number).eq('asset_type','image').in('status',['uploaded','assigned']).order('created_at',{ascending:false}).limit(50)
        if(found.error)throw found.error
        const image=(found.data||[]).find((a:any)=>a.id===scene.metadata?.image_asset_id)||(found.data||[])[0]
        assertAssetScope(c.project,image,scene)
        const ref=storageSourceForAsset(image)
        if(!ref)throw Error('장면의 제품 이미지를 먼저 업로드해 주세요.')
        const info=await getGcsObjectMetadata({bucket:ref.gcsBucket,objectPath:ref.gcsPath})
        if(info.size>12*1024*1024||!info.contentType.startsWith('image/'))throw Error('제품 이미지는 12MB 이하 이미지여야 합니다.')
        const bytes=await downloadGcsObject({bucket:ref.gcsBucket,objectPath:ref.gcsPath})
        if(bytes.length>12*1024*1024)throw Error('제품 이미지 크기를 확인해 주세요.')
        sourceSha=blenderHash(bytes)
        if(image.metadata?.sha256&&image.metadata.sha256!==sourceSha)throw Error('원본 이미지가 변경되었습니다.')
        source={id:image.id,bucket:ref.gcsBucket,path:ref.gcsPath,sha256:sourceSha}
    }
    const spec=sceneVideoGeneration(c.project,index),size=spec.width<spec.height?{width:720,height:1280}:{width:1280,height:720}
    const input={contract:BLENDER_CONTRACT,settings,clock,size,source,source_sha256:sourceSha,...(recording?{recording}:{}),
        project_updated_at:c.project.updated_at,scene_updated_at:scene.updated_at,recording_fingerprint:c.recording,
        content_identity:assetContentIdentity(c.project,{type:'video',scene,audioId:c.audio.id})}
    const fingerprint=blenderHash([id,owner,scene.id,input])
    const existing=await db.from('std_blender_scene_jobs').select(BLENDER_COLUMNS).eq('fingerprint',fingerprint).maybeSingle()
    if(existing.error)throw existing.error
    if(existing.data?.status==='cancelled') {
        const released=await db.from('std_blender_scene_jobs').update({fingerprint:`${fingerprint}:cancelled:${existing.data.id}`}).eq('id',existing.data.id).eq('status','cancelled').eq('fingerprint',fingerprint).select('id').maybeSingle()
        if(released.error||!released.data)throw Error('작업 상태가 변경되었습니다. 새로고침해 주세요.')
    } else if(existing.data)return existing.data
    const row=await db.from('std_blender_scene_jobs').insert({id:randomUUID(),project_id:id,scene_id:scene.id,scene_number:number,owner_email:owner,fingerprint,input,status:'queued'}).select(BLENDER_COLUMNS).single()
    if(row.error?.code==='23505') {
        const winner=await db.from('std_blender_scene_jobs').select(BLENDER_COLUMNS).eq('fingerprint',fingerprint).single()
        if(winner.error)throw winner.error
        return winner.data
    }
    if(row.error)throw row.error
    return row.data
}
export async function applyBlenderScene(job:any,owner:string,sha:string,reviewed:boolean,reviewSha?:string) {
    if(job.status==='completed')return job
    if(job.status!=='needs_review'||reviewed!==true||sha!==job.result?.sha256)throw Error('영상을 재생하고 검수 확인을 체크해 주세요.')
    const c=await blenderContext(job.project_id,owner)
    if(c.recording!==job.input.recording_fingerprint)throw Error('음성·자막·시간표가 변경되었습니다. 새 작업을 요청해 주세요.')
    if(job.input.settings.cast){
        validateCast(job.input.settings.cast,await savedCast(job.project_id,owner))
        const p=job.result.performance
        if(job.input.settings.capture&&!captureVerified(job.input.settings,p,job.input.clock.frames))
            throw Error('얼굴 리그 또는 모션 캡처 검증 기록이 없습니다. 다시 제작해 주세요.')
        if(job.input.settings.physical&&(p?.physics?.contract!=='actor_physics/v1'||
            p.physics.frames!==job.input.clock.frames||p.physics.actors?.length!==job.input.settings.cast.length||
            (job.input.settings.duel&&p.physics.checked!==p.exchanges?.length)))
            throw Error('머리카락·의상 움직임 또는 접촉 검수 기록이 없습니다. 다시 제작해 주세요.')
        if(job.input.settings.cinema&&(!p?.cinema||!p.roles?.every((a:any)=>/^[a-f0-9]{64}$/.test(a.detail_sha256))))
            throw Error('인물 세부 묘사 결과를 확인할 수 없습니다.')
        if(job.input.settings.duel&&!p?.exchanges?.length)throw Error('격투 동작 검증 결과가 없습니다.')
        if(p?.contract!=='blender_cast/v1'||!job.input.settings.cast.every((a:Actor)=>p.roles?.some((r:any)=>r.role===a.role&&r.model===a.model&&/^[a-f0-9]{64}$/.test(r.model_sha256))))
            throw Error('인물 연기 결과가 원래 배역과 다릅니다.')
        if(job.input.recording&&(!reviewSha||reviewSha!==job.result.review_sha256||!p.phonetic||p.audio_id!==c.audio.id||p.audio_sha256!==c.audio.metadata.sha256||p.speech_id!==blenderSpeechIdentity(c.project,c.audio,job.scene_number)))
            throw Error('현재 대사와 음성이 들어간 검수 영상을 확인해 주세요.')
    }
    if(job.input.settings.template==='script_3d'){
        const index=c.scenes.findIndex((s:any)=>s.id===job.scene_id)
        const story=job.input.settings.story
        const current=storySource(c.project,c.scenes,index,c.audio,job.input.clock,story.note)
        if(index<0||['previous','current','next'].some(k=>story[k]!==current[k as keyof typeof current]))
            throw Error('대본 또는 앞뒤 장면이 변경되었습니다. 새로 제작해 주세요.')
        if(!job.result.storyboard?.shots?.length||job.result.director_model!=='gpt-6.3-astra')throw Error('아스트라 6.3 연출 정보를 확인할 수 없습니다.')
    }
    const result=await db.rpc('apply_std_blender_scene_job',{p_job_id:job.id,p_owner:owner,p_sha256:sha,p_project_updated_at:c.project.updated_at})
    if(result.error)throw Error('씬 또는 프로젝트가 변경되어 적용하지 않았습니다. 결과 영상은 보존됩니다.')
    return {...job,status:'completed'}
}

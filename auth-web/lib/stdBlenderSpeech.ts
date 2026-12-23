import { contentHash } from './stdContentIdentity'
import { speakerFor } from './stdBlenderCast'

export function blenderSpeechIdentity(project:any,audio:any,number:number){
    const rows=(project.project_payload?.subtitles||[]).flatMap((r:any,i:number)=>{
        if(Number(r.scene_number??r.scene??r.sceneNumber)!==number)return []
        const t=audio.metadata?.subtitle_timeline?.[i]
        return [[r.text,speakerFor(r),r.dialogue_kind||'',r.voice_id||r.voiceId||'',t?.start,t?.end]]
    })
    return contentHash([project.id,number,audio.id,audio.metadata?.sha256,audio.metadata?.scene_timing_starts,rows])
}
export function verifiedActorSpeech(project:any,scene:any,audio:any,asset:any){
    const m=asset?.metadata,p=m?.performance
    return Boolean(p?.contract==='blender_cast/v1'&&p.phonetic===true&&audio&&scene&&asset?.id===scene.metadata?.video_asset_id
        &&asset.project_id===project.id&&asset.scene_id===scene.id&&asset.asset_type==='video'&&['uploaded','assigned'].includes(asset.status)
        &&m.kind==='blender_scene_video'&&m.generation_job_id===asset.id&&m.visual_review==='owner_reviewed'
        &&m.owner_visual_review?.output_sha256===m.sha256&&m.full_decode_passed===true&&m.storage_roundtrip_verified===true
        &&m.gcs_path===`std-projects/${project.id}/blender/${asset.id}/${m.sha256}.mp4`
        &&/^[a-f0-9]{64}$/.test(m.review_sha256)&&p.audio_id===audio.id&&p.audio_sha256===audio.metadata?.sha256
        &&p.speech_id===blenderSpeechIdentity(project,audio,Number(scene.scene_number)))
}

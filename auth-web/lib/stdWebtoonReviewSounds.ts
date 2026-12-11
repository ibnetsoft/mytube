import { createHash } from 'node:crypto'
import { supabaseAdmin as db } from './supabaseAdmin'
import { sharedSfxCatalog } from './stdAiSfx'
import { uploadGcsBuffer } from './gcsStorage'

/** Reuse the platform's existing licensed editorial library; this never generates paid audio. */
export async function seedReviewSounds(projectId:string,assets:any[]) {
    const catalog=await sharedSfxCatalog(), added:any[]=[]
    for(const [event,pattern] of [['caption',/clean-minimal-pop/i],['cut',/simple-whoosh/i]] as const){
        if(assets.some(a=>a.metadata?.editorial_event===event&&a.metadata?.gcs_path))continue
        const source=catalog.find(a=>pattern.test(a.file_name||''))
        if(!source)continue
        const m=source.metadata||{}, downloaded=await db.storage.from(m.storage_bucket||'content-assets').download(m.storage_path)
        if(downloaded.error||!downloaded.data)continue
        if(downloaded.data.size>5*1024*1024)continue
        const buffer=Buffer.from(await downloaded.data.arrayBuffer()),sha=createHash('sha256').update(buffer).digest('hex')
        const key=createHash('sha256').update(`${projectId}:review-sfx:${sha}`).digest('hex'),id=`${key.slice(0,8)}-${key.slice(8,12)}-5${key.slice(13,16)}-a${key.slice(17,20)}-${key.slice(20,32)}`
        const stored=await uploadGcsBuffer({objectPath:`std-projects/${projectId}/review-sfx/${sha}.mp3`,buffer,contentType:'audio/mpeg'})
        const asset={id,project_id:projectId,asset_type:'other',status:'uploaded',file_name:source.file_name,mime_type:'audio/mpeg',file_size:buffer.length,
            metadata:{...m,audio_role:'sfx',kind:'webtoon_review_library_sfx',sfx_library_id:source.id,editorial_event:event,storage_provider:'gcs',gcs_bucket:stored.bucket,gcs_path:stored.path,sha256:sha}}
        const result=await db.from('std_project_assets').upsert(asset,{onConflict:'id',ignoreDuplicates:true}).select('*').maybeSingle()
        if(result.error)throw result.error
        if(result.data)added.push(result.data)
        else{const prior=await db.from('std_project_assets').select('*').eq('id',id).maybeSingle();if(prior.error)throw prior.error;if(prior.data)added.push(prior.data)}
    }
    return added
}

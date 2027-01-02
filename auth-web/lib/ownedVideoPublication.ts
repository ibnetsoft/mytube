import {supabaseAdmin as db} from './supabaseAdmin'
import {SocialStore,socialHash,socialKey} from './socialPublishingStore'
import {SocialOAuth,SocialRemoteError} from './socialPublishingOAuth'
import {SocialTransport,type SocialRemote,type SocialPost} from './socialPublishingTransport'
import {socialDefaults} from './socialPublishing'
import {getGcsPublicationMetadata,readGcsPublicationRange} from './gcsStorage'
import {shoppingMp4Info} from './stdShoppingMedia'

// Operator queue for explicitly approved original local finals. No public API
// inserts these requests; owner UUID, immutable media and actual OAuth identity
// must all match. Existing project/settings/schedule records are never changed.
export const ownedVideoQueue='air_owned_video_publication_queue_v1:'
export function validateOwnedVideo(v:any,key:string){
 if(v?.contract!=='owned_video_publication/v1'||v.confirmed!==true||v.rights_confirmed!==true||v.privacy!=='public'||typeof v.owner_id!=='string'||!/^[a-f0-9-]{36}$/.test(v.owner_id)||!/^[a-f0-9]{64}$/.test(v.id)||!new RegExp('^'+ownedVideoQueue+'[a-f0-9]{64}:'+v.id+'$').test(key)||!/^UC[\w-]{22}$/.test(v.channel_id)||typeof v.handle!=='string'||!v.handle.startsWith('@')||typeof v.title!=='string'||!v.title.trim()||v.title.length>100||typeof v.description!=='string'||v.description.length>5000)throw Error('Invalid approved publication scope')
 const f=v.source;if(!f||!/^[a-f0-9]{64}$/.test(f.sha256)||!/^\d+$/.test(f.generation)||typeof f.bucket!=='string'||!f.bucket||f.width!==1920||f.height!==1080||!(f.duration>180&&f.duration<=3600)||!Number.isSafeInteger(f.size)||f.size<100||f.size>128*1024*1024||f.mime!=='video/mp4')throw Error('Invalid completed longform source')
 if(v.thumbnail_only!==undefined&&(v.thumbnail_only!==true||!/^[-\w]{11}$/.test(v.expected_video_id)||!/^[-\w]{8,80}$/.test(v.thumbnail_request_id)))throw Error('Invalid thumbnail-only request')
 return v
}
export function thumbnailRetryAllowed(v:any,job:any){return v.thumbnail_only===true&&job?.state==='completed'&&job.remote?.post_id===v.expected_video_id&&job.remote?.verified_channel_id===v.channel_id&&job.thumbnail?.request_id!==v.thumbnail_request_id}
export async function processOwnedVideoPublications(rows:any[]){const output:any[]=[]
 for(const row of rows){let v:any,owner:string|undefined,lockedValue:string|undefined,stage='validate';try{
  v=validateOwnedVideo(JSON.parse(row.value),row.key);if(v.lease_until>Date.now()||v.next_tick>Date.now())continue
  stage='ownership';const r=await db.from('profiles').select('email').eq('id',v.owner_id).abortSignal(AbortSignal.timeout(10000)).maybeSingle();if(r.error||!r.data?.email)throw Error('Owner profile missing');owner=String(r.data.email).toLowerCase();const hash=socialHash(owner)
  if(row.key!==ownedVideoQueue+hash+':'+v.id||v.source.path!==`owner-video/${hash}/${v.id}/${v.source.sha256}.mp4`)throw Error('Source owner scope differs')
  lockedValue=JSON.stringify({...v,lease_until:Date.now()+240000});const claim=await db.from('global_settings').update({value:lockedValue,updated_at:new Date().toISOString()}).eq('key',row.key).eq('updated_at',row.updated_at).select('key').maybeSingle();if(claim.error||!claim.data)continue
  const store=new SocialStore(),oauth=new SocialOAuth(store),transport=new SocialTransport(),jobKey=socialKey(owner,'ownedvideojobs',v.id),resultKey='air_owned_video_publication_result_v1:'+hash+':'+v.id
  let journal=await store.get(jobKey),job:any=journal?store.unpack(journal):null
  if(v.thumbnail_only&&(!job||job.state!=='completed'||job.remote?.post_id!==v.expected_video_id||job.remote?.verified_channel_id!==v.channel_id))throw Error('Thumbnail-only request requires the same verified completed video')
  const save=async(patch:any)=>{const next={...job,...patch,revision:(job?.revision||0)+1,updated_at:new Date().toISOString()},saved=journal?await store.cas(journal,next):await store.insert(jobKey,next);if(!saved)throw Error('Publication journal changed');journal=saved;job=next}
  const receipt=async()=>{const result={contract:'owned_video_publication_result/v1',at:new Date().toISOString(),id:v.id,owner_hash:hash,channel:{id:v.channel_id,handle:v.handle},state:job.state,source_sha256:v.source.sha256,title:v.title,post_id:job.remote?.post_id,permalink:job.remote?.permalink,verified_channel_id:job.remote?.verified_channel_id,verified_privacy:job.remote?.verified_privacy,verified_processing:job.remote?.verified_processing,verified_at:job.remote?.verified_at,detail:job.detail,thumbnail:job.thumbnail};const s=await db.from('global_settings').upsert({key:resultKey,value:JSON.stringify(result),updated_at:new Date().toISOString()},{onConflict:'key'});if(s.error)throw Error('Receipt save failed')}
  stage='identity';const a=await oauth.access(owner,'youtube'),identity=await oauth.identity('youtube',a.access_token);if(a.id!==v.channel_id||identity.id!==v.channel_id||identity.username.toLowerCase()!==v.handle.toLowerCase())throw Error('Actual channel differs')
  const approvalHash=socialHash({source:v.source,thumbnail:v.thumbnail||null,title:v.title,description:v.description,channel_id:v.channel_id,handle:v.handle,privacy:v.privacy,owner_id:v.owner_id})
  if(job&&(job.source_sha256!==v.source.sha256||job.account.id!==a.id||job.approval_hash!==approvalHash))throw Error('Existing publication differs')
  if(!job)await save({id:v.id,owner,source_sha256:v.source.sha256,approval_hash:approvalHash,account:{id:a.id,revision:a.revision,app_revision:a.app_revision},state:v.cancelled?'cancelled':'queued',remote:{},attempts:0})
  if(!['completed','failed','cancelled','needs_reconcile'].includes(job.state)){
   stage='source';const meta=await getGcsPublicationMetadata({bucket:v.source.bucket,objectPath:v.source.path});if(meta.generation!==v.source.generation||meta.size!==v.source.size||meta.contentType!=='video/mp4')throw Error('Completed file changed')
   if(!job.source_verified){const chunks:Buffer[]=[];for(let start=0;start<v.source.size;start+=8*1024*1024)chunks.push(await readGcsPublicationRange({...v.source,objectPath:v.source.path,start,end:Math.min(v.source.size-1,start+8*1024*1024-1)}));const data=Buffer.concat(chunks),info=shoppingMp4Info(data,{width:1920,height:1080});if(socialHash(data)!==v.source.sha256||info.width!==v.source.width||info.height!==v.source.height||Math.abs(info.duration_seconds-v.source.duration)>.15)throw Error('Actual source hash or format differs');await save({source_verified:true})}
   const fence=async()=>{const fresh=await db.from('global_settings').select('value').eq('key',row.key).maybeSingle(),current=await oauth.access(owner!,'youtube');return !fresh.error&&fresh.data?.value===lockedValue&&!v.cancelled&&current.id===job.account.id&&current.revision===job.account.revision&&current.app_revision===job.account.app_revision}
   const until=Date.now()+90000
   for(let n=0;n<24&&Date.now()<until;n++){
    const allowed=await fence();const settings={...socialDefaults('youtube'),enabled:true,privacy:'public' as const,rights_confirmed:true,promotion:'none' as const,disclosure:'',made_for_kids:false,synthetic_media:true}
    const source={...v.source,project_id:v.id,asset_id:v.source.sha256,title:v.title,product_name:'',product_url:'',images:[]},post:SocialPost={channel:'youtube',settings,source,content:{title:v.title,body:v.description,caption:v.description},remote:job.remote,read_only:!allowed}
    stage='transport'
    try{await transport.step(post,await oauth.access(owner,'youtube'),await oauth.app(owner,'youtube'),'',async(remote:SocialRemote,state:string)=>{if(remote.intent&&!await fence())throw Error('Publication approval changed');await save({remote,state,detail:remote.detail})},(start,end)=>readGcsPublicationRange({bucket:v.source.bucket,objectPath:v.source.path,generation:v.source.generation,start,end}))}
    catch(e){const remote=job.remote||{},uncertain=e instanceof SocialRemoteError&&e.uncertain&&!!remote.intent,retry=e instanceof SocialRemoteError&&!!(remote.session_url||remote.post_id)&&/network|timeout|connection|429|5\d\d/.test(e.code)&&(job.attempts||0)<7;await save({state:uncertain?'needs_reconcile':retry?'processing':'failed',attempts:(job.attempts||0)+1,detail:e instanceof SocialRemoteError?'YouTube: '+e.code:'Publication approval or connection changed'});break}
    if(['completed','failed','cancelled','needs_reconcile','processing'].includes(job.state))break
   }
  }
  if(job.state==='completed'&&v.thumbnail&&(!job.thumbnail||thumbnailRetryAllowed(v,job))){
   stage='thumbnail';try{
    const f=v.thumbnail;if(f.path!==`owner-video/${hash}/${v.id}/${f.sha256}.jpg`||f.mime!=='image/jpeg'||f.size>2*1024*1024||!/^[a-f0-9]{64}$/.test(f.sha256)||!/^\d+$/.test(f.generation))throw Error('Thumbnail scope differs')
    const meta=await getGcsPublicationMetadata({bucket:f.bucket,objectPath:f.path});if(meta.size!==f.size||meta.generation!==f.generation)throw Error('Thumbnail changed')
    const data=await readGcsPublicationRange({bucket:f.bucket,objectPath:f.path,generation:f.generation,start:0,end:f.size-1});if(socialHash(data)!==f.sha256)throw Error('Thumbnail hash differs')
    const expected=v.thumbnail_only?{id:a.id,revision:a.revision,app_revision:a.app_revision}:job.account,current=await oauth.access(owner,'youtube'),fresh=await db.from('global_settings').select('value').eq('key',row.key).maybeSingle();if(fresh.error||fresh.data?.value!==lockedValue||v.cancelled||current.id!==expected.id||current.revision!==expected.revision||current.app_revision!==expected.app_revision)throw Error('Thumbnail account or approval changed')
    const videosUrl='https://www.googleapis.com/youtube/v3/videos?part=snippet,status&id='+encodeURIComponent(job.remote.post_id),before=(await transport.api(videosUrl,current)).items?.[0],channel=(await transport.api('https://www.googleapis.com/youtube/v3/channels?part=status&mine=true',current)).items?.find((c:any)=>c.id===current.id)
    if(before?.id!==job.remote.post_id||before?.snippet?.channelId!==current.id)throw Error('Existing video ownership changed')
    const diagnostic={request_id:v.thumbnail_request_id||null,at:new Date().toISOString(),video_id:job.remote.post_id,source_sha256:f.sha256,channel_long_uploads:channel?.status?.longUploadsStatus,granted_scopes:current.scope,video_before:{title:before.snippet.title,description_sha256:socialHash(before.snippet.description||''),privacy:before.status.privacyStatus}}
    const response=await fetch('https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId='+encodeURIComponent(job.remote.post_id)+'&uploadType=media',{method:'POST',headers:{Authorization:'Bearer '+current.access_token,'Content-Type':'image/jpeg'},body:new Uint8Array(data),signal:AbortSignal.timeout(20000)})
    if(!response.ok){const error=(await response.json().catch(()=>({}))).error||{};await save({thumbnail:{...diagnostic,state:'unavailable',http_status:response.status,error_reason:String(error.errors?.[0]?.reason||error.status||'unknown').slice(0,100),error_message:String(error.message||'').replace(/ya29\.[\w.-]+/g,'[redacted]').slice(0,600)}})}
    else{const result=await response.json(),after=(await transport.api(videosUrl,current)).items?.[0];await save({thumbnail:{...diagnostic,state:'set',url:result.items?.[0]?.high?.url||result.items?.[0]?.default?.url,unchanged_metadata:after?.snippet?.channelId===current.id&&before.snippet.title===after?.snippet?.title&&socialHash(before.snippet.description||'')===socialHash(after?.snippet?.description||'')&&before.status.privacyStatus===after?.status?.privacyStatus,readback_thumbnails:after?.snippet?.thumbnails,at:new Date().toISOString()}})}
   }catch{await save({thumbnail:{state:'unavailable',request_id:v.thumbnail_request_id||null,reason:'Thumbnail source or permission could not be verified',at:new Date().toISOString()}})}
  }
  await receipt()
  if(['completed','failed','cancelled','needs_reconcile'].includes(job.state)){const removed=await db.from('global_settings').delete().eq('key',row.key).eq('value',lockedValue);if(removed.error)throw Error('Queue cleanup failed')}
  else await db.from('global_settings').update({value:JSON.stringify({...v,lease_until:0,next_tick:Date.now()+30000}),updated_at:new Date().toISOString()}).eq('key',row.key).eq('value',lockedValue)
  output.push({state:job.state})
 }catch{if(owner&&row.key===ownedVideoQueue+socialHash(owner)+':'+v.id)await db.from('global_settings').update({value:JSON.stringify({...v,last_stage:stage,attempts:(v.attempts||0)+1,lease_until:0,next_tick:Date.now()+60000}),updated_at:new Date().toISOString()}).eq('key',row.key).eq('value',lockedValue||row.value);output.push({state:'retrying',stage})}}
 return{processed:output}
}

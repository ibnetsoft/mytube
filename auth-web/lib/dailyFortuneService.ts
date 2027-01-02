import {decision,reportKey,directions,fortuneVariant} from './channelPerformance'
import {randomBytes} from 'node:crypto'
import {SocialStore,socialKey,type SocialRow} from './socialPublishingStore'
import {SocialOAuth,SocialRemoteError,socialOrigin,type SocialAccount} from './socialPublishingOAuth'
import {SocialTransport,type SocialPost,type SocialRemote} from './socialPublishingTransport'
import {socialDefaults,SocialError} from './socialPublishing'
import {fortuneDefaults,fortuneSettings,fortuneDatesDue,fortuneDueAt,localFortuneDate,fortuneHash,fortuneContent,validFortuneDay,FORTUNE_CHANNELS,type FortuneSettings,type FortuneContent,type FortuneChannel} from './dailyFortune'
import {renderFortuneImage,renderFortuneVideo} from './dailyFortuneMedia'
import {uploadGcsBuffer,downloadGcsObject,getGcsPublicationMetadata,createGcsSignedReadUrl,readGcsPublicationRange} from './gcsStorage'
import {shoppingMp4Info} from './stdShoppingMedia'

type Principal={owner:string;external?:boolean}
type Asset={bucket:string;path:string;generation:string;size:number;sha256:string;mime:string}
type Files={image:Asset;video:Asset;layout:any[];duration:number;music:string}
type AccountRef={id:string;revision:number;app_revision:number}
type Profile={revision:number;settings:FortuneSettings;enabled_since:number;accounts:Partial<Record<FortuneChannel,AccountRef>>}
type Post={state:string;remote:SocialRemote;attempts:number;detail?:string}
export type FortuneJob={id:string;owner:string;day:string;kind:'preview'|'scheduled'|'private_test'|'public_now';source_job_id?:string;due:number;profile_revision:number;settings:FortuneSettings;accounts:Profile['accounts'];revision:number;state:string;created_at:string;detail:string;performance?:ReturnType<typeof decision>;emphasis?:'lead'|'sign';content?:FortuneContent;files?:Files;posts:Partial<Record<FortuneChannel,Post>>;lease?:string|null;lease_until?:number;next_tick?:number;attempts:number}
const terminalPosts=['completed','failed','cancelled','needs_reconcile']
const stoppedJobs=['preview_ready','ready','completed','cancelled','failed','attention','expired']
const sent=(r:SocialRemote)=>!!(r.intent||r.container_id||r.post_id||r.session_url||r.publish_id)
const tomorrow=(day:string)=>new Date(Date.parse(day+'T00:00:00Z')+86400000).toISOString().slice(0,10)
export function nextFortuneSlot(settings:FortuneSettings,after:number,startDay?:string){
    let day=startDay||localFortuneDate(after,settings.timezone).day
    for(let i=0;i<370;i++,day=tomorrow(day)){try{const due=fortuneDueAt(day,settings.time,settings.timezone);if(due>after)return{day,due}}catch{}}
    throw Error('다음 운세 게시 시간을 계산하지 못했습니다.')
}
const scheduleKey=(owner:string,revision:number,due:number)=>`air_fortune_schedule_v1:${String(Math.floor((due-600000)/60000)).padStart(12,'0')}:${fortuneHash(owner)}:${revision}`
const queueKey=(owner:string,id:string)=>'air_fortune_queue_v1:'+fortuneHash([owner,id])
export class FortuneMedia {
    async create(owner:string,id:string,content:FortuneContent,settings:FortuneSettings,emphasis?:'sign'|'lead',weekly=false):Promise<Files>{
        const image=await renderFortuneImage(content,emphasis,weekly),video=await renderFortuneVideo(image.png,settings,undefined,undefined,image.motion),info=shoppingMp4Info(video)
        if(info.width!==1080||info.height!==1920||Math.abs(info.duration_seconds-settings.duration)>.1)throw Error('운세 영상의 규격·길이가 다릅니다.')
        const upload=async(bytes:Buffer,name:string,mime:string):Promise<Asset>=>{
            const sha256=fortuneHash(bytes),stored=await uploadGcsBuffer({objectPath:`daily-fortune/${fortuneHash(owner)}/${id}/${sha256}.${name}`,data:bytes,contentType:mime})
            const metadata=await getGcsPublicationMetadata({bucket:stored.bucket,objectPath:stored.path}),raw=await downloadGcsObject({bucket:stored.bucket,objectPath:stored.path})
            if(fortuneHash(raw)!==sha256||metadata.size!==bytes.length)throw Error('저장된 운세 파일의 원본 검증에 실패했습니다.')
            return{bucket:stored.bucket,path:stored.path,generation:metadata.generation,size:bytes.length,sha256,mime}
        }
        const png=await upload(image.png,'png','image/png'),mp4=await upload(video,'mp4','video/mp4')
        return{image:png,video:mp4,layout:image.layout,duration:settings.duration,music:settings.music}
    }
    scoped(owner:string,id:string,file:Asset){if(!file?.path?.startsWith(`daily-fortune/${fortuneHash(owner)}/${id}/`)||!/^\d+$/.test(file.generation)||!/^[a-f0-9]{64}$/.test(file.sha256))throw new SocialError('내 운세 파일의 원본 연결을 확인하세요.',409)}
    async bytes(owner:string,id:string,file:Asset){this.scoped(owner,id,file);const raw=await downloadGcsObject({bucket:file.bucket,objectPath:file.path});if(raw.length!==file.size||fortuneHash(raw)!==file.sha256)throw new SocialError('운세 파일이 변경되었습니다.',409);return raw}
    async verify(owner:string,id:string,file:Asset){this.scoped(owner,id,file);const m=await getGcsPublicationMetadata({bucket:file.bucket,objectPath:file.path});if(m.generation!==file.generation||m.size!==file.size||m.contentType!==file.mime)throw new SocialError('저장된 운세 파일이 변경되었습니다.',409)}
    async url(owner:string,id:string,file:Asset){await this.verify(owner,id,file);return createGcsSignedReadUrl({bucket:file.bucket,objectPath:file.path,expiresInMinutes:180})}
    async range(owner:string,id:string,file:Asset,start:number,end:number){this.scoped(owner,id,file);return readGcsPublicationRange({bucket:file.bucket,objectPath:file.path,generation:file.generation,start,end})}
}

export class DailyFortuneService {
    constructor(public store=new SocialStore(),public oauth=new SocialOAuth(store),public media=new FortuneMedia(),public transport=new SocialTransport(),public now:()=>number=Date.now){}
    owner(p:Principal){if(p.external||!p.owner)throw new SocialError('AIR에 로그인한 내 계정으로 이용하세요.',403);return p.owner.toLowerCase()}
    buildContent(day:string,owner:string,previous:string[]){return fortuneContent(day,fortuneHash(owner),previous)}
    publicationTitle(v:FortuneJob){return `${v.day} 오늘의 띠별 운세`}
    publicationCaption(v:FortuneJob){return v.settings.caption.replaceAll('{date}',v.day)}
    immediateAuthorized(v:FortuneJob){return v.kind==='private_test'&&v.settings.privacy==='private'&&v.settings.channels.length===1&&v.settings.channels[0]==='youtube'}
    async profile(owner:string):Promise<Profile>{const r=await this.store.get(socialKey(owner,'fortunesettings'));return r?this.store.unpack(r):{revision:0,settings:fortuneDefaults(),enabled_since:0,accounts:{}}}
    async state(p:Principal){
        const owner=this.owner(p),profile=await this.profile(owner),rows=await this.store.list(socialKey(owner,'fortunejobs',''),20,true)
        const channels=await Promise.all(FORTUNE_CHANNELS.map(async c=>{try{return{...c,...await this.oauth.summary(owner,c.id)}}catch{return{...c,account:null,connection_error:'채널 연결 설정을 다시 확인하세요.'}}}))
        return{...profile,accounts:undefined,channels,jobs:rows.map(r=>this.publicJob(this.store.unpack(r))),next:profile.settings.enabled?nextFortuneSlot(profile.settings,this.now()):null,today:localFortuneDate(this.now(),profile.settings.timezone).day}
    }
    async pointer(owner:string,revision:number,slot:{day:string;due:number}){await this.store.insert(scheduleKey(owner,revision,slot.due),{owner,revision,...slot})}
    async configure(p:Principal,body:any){
        let settings:FortuneSettings;try{settings=fortuneSettings(body.settings)}catch(e:any){throw new SocialError(e.message)}
        const owner=this.owner(p),key=socialKey(owner,'fortunesettings'),row=await this.store.get(key),old:Profile=row?this.store.unpack(row):await this.profile(owner)
        if(old.revision!==body.expected_revision)throw new SocialError('운세 설정이 바뀌었습니다. 다시 불러오세요.',409)
        const accounts:Profile['accounts']={}
        for(const channel of settings.channels){const a=await this.oauth.access(owner,channel);accounts[channel]={id:a.id,revision:a.revision,app_revision:a.app_revision}}
        const next:Profile={revision:old.revision+1,settings,enabled_since:this.now(),accounts},slot=settings.enabled?nextFortuneSlot(settings,this.now()):null
        // Durable outbox before configuration, then repeat after CAS. A future
        // revision pointer has a short grace period while its save is in flight.
        if(slot)await this.pointer(owner,next.revision,slot)
        if(!(row?await this.store.cas(row,next):await this.store.insert(key,next)))throw new SocialError('다른 화면에서 운세 설정을 변경했습니다.',409)
        if(slot)await this.pointer(owner,next.revision,slot)
        return{revision:next.revision,settings,next:slot}
    }
    jobKey(owner:string,id:string){if(!/^[a-f0-9]{64}$/.test(id))throw new SocialError('운세 작업을 확인하세요.');return socialKey(owner,'fortunejobs',id)}
    async job(owner:string,id:string){const row=await this.store.get(this.jobKey(owner,id));if(!row)throw new SocialError('내 운세 작업을 찾지 못했습니다.',404);const v:FortuneJob=this.store.unpack(row);if(v.owner!==owner||v.id!==id)throw new SocialError('운세 작업의 소유 범위가 다릅니다.',403);return{row,v}}
    publicJob(v:FortuneJob){return{id:v.id,day:v.day,kind:v.kind,revision:v.revision,state:v.state,detail:v.detail,due:v.due,created_at:v.created_at,duration:v.files?.duration,music:v.files?.music,content:v.content,posts:Object.fromEntries(Object.entries(v.posts||{}).map(([key,value])=>[key,{state:value!.state,detail:value!.detail,permalink:value!.remote?.permalink,post_id:value!.remote?.post_id,verified_channel_id:value!.remote?.verified_channel_id,verified_privacy:value!.remote?.verified_privacy,verified_processing:value!.remote?.verified_processing,verified_at:value!.remote?.verified_at}])),...(v.files?{image_url:`/api/std/daily-fortune/file?id=${v.id}&kind=image`,video_url:`/api/std/daily-fortune/file?id=${v.id}&kind=video`}:{})}}
    async ensure(owner:string,profile:Profile,day:string,due:number,kind:'preview'|'scheduled'){
        const id=fortuneHash([owner,day,kind,kind==='preview'?profile.revision:'daily']),key=this.jobKey(owner,id),old=await this.store.get(key)
        if(old){const v:FortuneJob=this.store.unpack(old);if(!stoppedJobs.includes(v.state))await this.queue(owner,id);return v}
        const job:FortuneJob={id,owner,day,kind,due,profile_revision:profile.revision,settings:profile.settings,accounts:profile.accounts,revision:1,state:'queued',created_at:new Date(this.now()).toISOString(),detail:'띠별 운세 이미지·영상 제작 대기',posts:kind==='scheduled'?Object.fromEntries(profile.settings.channels.map(c=>[c,{state:'queued',remote:{},attempts:0}])):{},attempts:0}
        await this.queue(owner,id)
        const saved=await this.store.insert(key,job);if(!saved)return(await this.job(owner,id)).v
        return job
    }
    async queue(owner:string,id:string){const key=queueKey(owner,id),r=await this.store.get(key);if(r)await this.store.cas(r,{owner,id});else await this.store.insert(key,{owner,id})}
    async preview(p:Principal,body:any){const owner=this.owner(p),profile=await this.profile(owner),day=body.day||localFortuneDate(this.now(),profile.settings.timezone).day;if(!validFortuneDay(day)||Math.abs(Date.parse(day+'T00:00:00Z')-Date.parse(localFortuneDate(this.now(),profile.settings.timezone).day+'T00:00:00Z'))>86400000*7)throw new SocialError('미리보기 날짜는 오늘 앞뒤 7일 이내로 선택하세요.');const job=await this.ensure(owner,profile,day,this.now(),'preview');return this.process(p,job.id)}
    async status(p:Principal,id:string){return{job:this.publicJob((await this.job(this.owner(p),id)).v)}}
    async file(p:Principal,id:string,kind:string){const owner=this.owner(p),{v}=await this.job(owner,id);if(!v.files||!['image','video'].includes(kind))throw new SocialError('완성된 운세 파일을 확인하세요.',404);const file=v.files[kind as 'image'|'video'];return{data:await this.media.bytes(owner,v.source_job_id||id,file),mime:file.mime,name:`fortune-${v.day}.${kind==='image'?'png':'mp4'}`}}
    async privateTest(p:Principal,body:any){
        const owner=this.owner(p),profile=await this.profile(owner),{v:preview}=await this.job(owner,body.id)
        if(body.confirmed!==true||profile.revision!==body.expected_profile_revision||preview.kind!=='preview'||preview.state!=='preview_ready'||!preview.files||preview.revision!==body.expected_revision)throw new SocialError('완성된 미리보기와 비공개 업로드를 확인하세요.',409)
        const a=await this.oauth.access(owner,'youtube'),identity=await this.oauth.identity('youtube',a.access_token)
        if(!body.expected_channel_id||!body.expected_handle||identity.id!==body.expected_channel_id||identity.id!==a.id||identity.username?.toLowerCase()!==String(body.expected_handle).toLowerCase()||a.revision!==body.expected_account_revision||a.app_revision!==body.expected_app_revision)throw new SocialError('업로드할 유튜브 채널 ID·핸들·연결 버전을 다시 확인하세요.',409)
        await this.media.verify(owner,preview.id,preview.files.video)
        const id=fortuneHash([owner,'private_test',preview.id,preview.files.video.sha256,a.id]),key=this.jobKey(owner,id),old=await this.store.get(key)
        if(old)return{job:this.publicJob(this.store.unpack(old))}
        const v:FortuneJob={...preview,id,kind:'private_test',source_job_id:preview.id,profile_revision:profile.revision,settings:{...preview.settings,channels:['youtube'],privacy:'private'},accounts:{youtube:{id:a.id,revision:a.revision,app_revision:a.app_revision}},due:this.now(),revision:1,state:'queued',created_at:new Date(this.now()).toISOString(),detail:'확인한 운세 영상의 유튜브 비공개 테스트',posts:{youtube:{state:'queued',remote:{},attempts:0}},lease:null,lease_until:0,next_tick:0,attempts:0}
        // Immutable same-owner media, a distinct job and a stable upload identity.
        // The preview itself remains read-only and can never enter publishing.
        await this.queue(owner,id);await this.store.insert(key,v)
        return{job:this.publicJob((await this.job(owner,id)).v)}
    }
    async drain(p:Principal,id:string){const until=Date.now()+180000;while(Date.now()<until){const r=await this.process(p,id);if(r.busy||!r.job||stoppedJobs.includes(r.job.state))return r;await new Promise(resolve=>setTimeout(resolve,1000))}}
    async fence(v:FortuneJob,channel?:FortuneChannel){
        const current=await this.profile(v.owner)
        const valid=this.immediateAuthorized(v)||v.kind==='scheduled'&&current.settings.enabled&&(!channel||current.settings.channels.includes(channel))
        if(!valid||current.revision!==v.profile_revision||this.now()<v.due||this.now()>v.due+3600000)throw new SocialError('운세 일정이 바뀌었거나 게시 시간이 지나 새 전송을 중지했습니다.',409)
        if(channel){const a=await this.oauth.access(v.owner,channel),expected=v.accounts[channel];if(!expected||a.id!==expected.id||a.revision!==expected.revision||a.app_revision!==expected.app_revision)throw new SocialError('운세 게시 계정이 바뀌어 새 전송을 중지했습니다.',409)}
    }
    async process(p:Principal,id:string){
        const owner=this.owner(p);let{row,v}=await this.job(owner,id)
        if(stoppedJobs.includes(v.state))return{job:this.publicJob(v)}
        if(Number(v.lease_until)>this.now()||Number(v.next_tick)>this.now())return{job:this.publicJob(v),busy:true}
        const locked=await this.store.cas(row,{...v,lease:randomBytes(16).toString('hex'),lease_until:this.now()+240000,revision:v.revision+1})
        if(!locked)return{busy:true};row=locked;v=this.store.unpack(row)
        const save=async(patch:Partial<FortuneJob>)=>{const next={...v,...patch,revision:v.revision+1};const saved=await this.store.cas(row,next);if(!saved)throw new SocialError('운세 작업 버전이 변경됐습니다.',409);row=saved;v=next}
        try{
            const profile=await this.profile(owner),allowed=v.kind==='preview'||(this.immediateAuthorized(v)||v.kind==='scheduled'&&profile.settings.enabled)&&profile.revision===v.profile_revision
            if(!allowed&&!Object.values(v.posts).some(post=>sent(post!.remote))){await save({state:'cancelled',detail:'운세 설정 변경으로 대기 작업을 취소했습니다.'});return{job:this.publicJob(v)}}
            if(v.kind==='scheduled'&&this.now()>v.due+3600000&&!Object.values(v.posts).some(post=>sent(post!.remote))){await save({state:'expired',detail:'게시 시간이 지나 지난 운세를 전송하지 않았습니다.'});return{job:this.publicJob(v)}}
            if(!v.files){
                const history=await this.store.list(socialKey(owner,'fortunejobs',''),20,true)
                const previous=history.map(r=>this.store.unpack(r)).filter(r=>r.kind==='scheduled'&&r.day!==v.day).flatMap(r=>r.content?.cards?.map((c:any)=>c.sha256)||[])
                const channel=v.accounts?.youtube?.id
                let performance=v.performance, emphasis=v.emphasis
                if(!performance&&v.kind==='scheduled'&&channel===directions.fortune.channel&&v.settings.channels.includes('youtube')&&v.settings.privacy==='public'){
                    const report=await this.store.get(reportKey(channel)).then(r=>r?JSON.parse(r.value):undefined).catch(()=>undefined)
                    performance=decision(report,'fortune',this.now())
                    const signal=await this.store.get('air_fortune_layout_v1:'+channel).then(r=>r?JSON.parse(r.value):null).catch(()=>null)
                    emphasis=fortuneVariant(performance,signal)
                }
                const content=this.buildContent(v.day,owner,previous);await save({performance,emphasis,state:'generating',detail:'운세 본문·글자 조판·배경음 영상 제작 중'})
                const weekly=channel===directions.fortune.channel&&v.settings.channels.includes('youtube')
                const files=await this.media.create(owner,id,content,v.settings,emphasis,weekly),current=await this.profile(owner)
                if(current.revision!==v.profile_revision){await save({state:'cancelled',detail:'제작 중 설정이 바뀌어 새 파일은 게시하지 않았습니다.'});return{job:this.publicJob(v)}}
                await save({content,files,state:v.kind==='preview'?'preview_ready':v.settings.channels.length?'waiting':'ready',detail:v.kind==='preview'?'이미지·배경음 영상 미리보기 저장 완료 · 외부 게시 없음':v.settings.channels.length?'이미지·영상 준비 완료 · 예약 시간 대기':'이미지·영상 준비 완료 · 게시 채널 선택 대기',attempts:0})
                return{job:this.publicJob(v)}
            }
            if(this.now()<v.due)return{job:this.publicJob(v)}
            const channel=v.settings.channels.find(c=>!terminalPosts.includes(v.posts[c]?.state||'queued'))
            if(!channel){const states=Object.values(v.posts).map(s=>s!.state),ok=states.length&&states.every(s=>s==='completed');await save({state:ok?'completed':states.length?'attention':'ready',detail:ok?'선택한 플랫폼의 실제 게시 결과를 확인했습니다.':states.length?'채널별 게시 결과를 확인하세요. 중복 전송은 중지했습니다.':'이미지·영상 준비 완료 · 게시 채널 선택 대기'});return{job:this.publicJob(v)}}
            const post=v.posts[channel]||{state:'queued',remote:{},attempts:0}
            try{
            const a=await this.oauth.access(owner,channel),expected=v.accounts[channel]
            if(!expected||a.id!==expected.id||a.revision!==expected.revision||a.app_revision!==expected.app_revision)throw new SocialError('게시 계정이 변경되었습니다.',409)
            const identity=await this.oauth.identity(channel,a.access_token);if(identity.id!==a.id)throw new SocialError('게시 계정을 확인하지 못했습니다.',409)
            const imageMode=channel==='threads'&&v.settings.threads_format==='image',file=imageMode?v.files!.image:v.files!.video
            const mediaJob=v.source_job_id||id
            await this.media.verify(owner,mediaJob,file)
            let readOnly=false;try{await this.fence(v,channel)}catch{readOnly=true}
            const title=this.publicationTitle(v),caption=this.publicationCaption(v)
            const settings={...socialDefaults(channel),enabled:true,rights_confirmed:true,promotion:'none' as const,disclosure:'',privacy:v.settings.privacy,made_for_kids:false,synthetic_media:true}
            const source={project_id:id,asset_id:file.sha256,sha256:file.sha256,title,product_name:'',product_url:'',width:1080,height:1920,duration:v.files!.duration,size:file.size,bucket:file.bucket,path:file.path,generation:file.generation,images:[]}
            const input:SocialPost={channel,settings,source,content:{title,body:caption,caption},remote:post.remote,read_only:readOnly}
            const savePost=async(remote:SocialRemote,state:string)=>{
                if(remote.intent&&['uploading','publishing'].includes(state))await this.fence(v,channel)
                await save({posts:{...v.posts,[channel]:{...post,remote,state,detail:remote.detail}},state:'publishing',detail:`${FORTUNE_CHANNELS.find(c=>c.id===channel)!.name} · ${state==='completed'?'실제 게시 결과 확인':'게시 진행 중'}`})
            }
                const mediaUrl=channel==='youtube'?'':await this.media.url(owner,mediaJob,file)
                if(imageMode)await this.threadImage(input,a,mediaUrl,savePost)
                else await this.transport.step(input,a,await this.oauth.app(owner,channel),mediaUrl,savePost,(s,e)=>this.media.range(owner,mediaJob,file,s,e))
            }catch(e:any){
                const remote=v.posts[channel]?.remote||post.remote,uncertain=!!remote.intent&&e instanceof SocialRemoteError&&e.uncertain
                const retryable=e instanceof SocialRemoteError&&post.attempts<7&&!!(remote.container_id||remote.post_id||remote.session_url)&&/network|connection|timeout|429|5\d\d/.test(e.code)
                const state=uncertain?'needs_reconcile':e instanceof SocialError&&e.status===409?'cancelled':retryable?'processing':'failed'
                const safeRemote=e instanceof SocialRemoteError&&!e.uncertain&&!remote.container_id&&!remote.post_id&&!remote.session_url?{}:remote
                await save({posts:{...v.posts,[channel]:{state,remote:safeRemote,attempts:post.attempts+1,detail:e instanceof SocialError?e.message:e instanceof SocialRemoteError?`계정 권한·채널 결과를 확인하세요. (${e.code})`:'게시 결과를 확인하지 못했습니다.'}},detail:state==='needs_reconcile'?'전송 응답이 불확실해 같은 게시물을 다시 보내지 않습니다.':'채널별 처리 상태를 확인하세요.'})
            }
            return{job:this.publicJob(v)}
        }catch(e:any){
            const attempts=v.attempts+1
            await save({state:attempts<3?'retrying':'failed',attempts,next_tick:this.now()+60000*attempts,detail:e instanceof SocialError?e.message:'운세 제작·연결 상태를 다시 확인합니다.'})
            return{job:this.publicJob(v)}
        }finally{
            if(v.lease)await this.store.cas(row,{...v,lease:null,lease_until:0,revision:v.revision+1}).catch(()=>null)
        }
    }
    async threadImage(post:SocialPost,a:SocialAccount,url:string,save:(remote:SocialRemote,state:string)=>Promise<void>){
        const r={...post.remote},host='https://graph.threads.net/v1.0'
        if(r.post_id){const data=await this.transport.api(`${host}/${r.post_id}?fields=id,permalink,username`,a);if(data.id!==r.post_id||data.username!==a.username||!this.transport.permalink('threads',data.permalink))throw new SocialRemoteError('image_readback_identity');await save({...r,permalink:data.permalink,phase:'done',intent:undefined},'completed');return}
        if(!r.container_id){if(r.intent)throw new SocialRemoteError('image_container_uncertain',true);if(post.read_only){await save({...r,detail:'설정 변경으로 이미지 전송을 중지했습니다.'},'cancelled');return};await save({...r,intent:'create_image'},'uploading');const data=await this.transport.api(`${host}/${a.id}/threads`,a,{media_type:'IMAGE',image_url:url,text:post.content.caption});if(typeof data.id!=='string'||!/^[A-Za-z0-9_-]{3,128}$/.test(data.id))throw new SocialRemoteError('image_container_id',true);await save({...r,container_id:data.id,intent:undefined,phase:'container'},'processing');return}
        const data=await this.transport.api(`${host}/${r.container_id}?fields=status,error_message`,a)
        if(['ERROR','EXPIRED'].includes(data.status))throw new SocialRemoteError('image_'+data.status.toLowerCase())
        if(data.status==='PUBLISHED'||r.intent==='publish_image')throw new SocialRemoteError('image_publish_uncertain',true)
        if(data.status!=='FINISHED'){await save(r,'processing');return}
        if(post.read_only){await save({...r,detail:'설정 변경으로 이미지 게시를 중지했습니다.'},'cancelled');return}
        await save({...r,intent:'publish_image'},'publishing');const result=await this.transport.api(`${host}/${a.id}/threads_publish`,a,{creation_id:r.container_id})
        if(typeof result.id!=='string'||!/^[A-Za-z0-9_-]{3,128}$/.test(result.id))throw new SocialRemoteError('image_publish_id',true)
        await save({...r,post_id:result.id,intent:undefined,phase:'readback'},'publishing')
    }
}

export async function processDailyFortunes(service=new DailyFortuneService(),selection?:{now:number;schedules:SocialRow[];queue?:SocialRow[]}){
    const output:any[]=[],now=selection?.now??service.now(),schedules=selection?.schedules??await service.store.dueFortuneSchedules(now,3)
    for(const pointer of schedules){try{
        const value=service.store.unpack(pointer),profile=await service.profile(value.owner)
        if(profile.revision<value.revision&&now-Date.parse(pointer.updated_at)<120000)continue
        if(profile.revision===value.revision&&profile.settings.enabled){
            if(fortuneDatesDue(profile.settings,profile.enabled_since,now).some(d=>d.day===value.day))await service.ensure(value.owner,profile,value.day,value.due,'scheduled')
            const slot=nextFortuneSlot(profile.settings,Math.max(now,value.due),tomorrow(value.day));await service.pointer(value.owner,profile.revision,slot)
        }
        await service.store.remove(pointer)
    }catch{output.push({state:'schedule_retry'})}}
    const queue=selection?.queue??await service.store.list('air_fortune_queue_v1:',3)
    for(const pointer of queue){try{
        const value=service.store.unpack(pointer),result=await service.process({owner:value.owner},value.id)
        output.push({id:value.id,state:result.job?.state||'busy'})
        if(result.job&&stoppedJobs.includes(result.job.state))await service.store.remove(pointer);else await service.store.cas(pointer,value)
    }catch{output.push({state:'job_retry'})}}
    return{processed:output}
}

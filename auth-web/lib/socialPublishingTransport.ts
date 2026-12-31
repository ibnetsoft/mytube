import {FACEBOOK_GRAPH,FACEBOOK_VERSION,socialRequest,SocialRemoteError,type SocialAccount,type SocialApp} from './socialPublishingOAuth'
import {socialFail,type SocialSettings,type SocialSource} from './socialPublishing'
export type SocialRemote={intent?:string;session_url?:string;offset?:number;container_id?:string;post_id?:string;publish_id?:string;phase?:string;permalink?:string;detail?:string;attempted_at?:number;resume_status?:number;resume_location?:boolean;verified_channel_id?:string;verified_privacy?:string;verified_processing?:string;verified_at?:string}
export type SocialPost={koreanTravel?:boolean;publishAt?:string;channel:string;settings:SocialSettings;source:SocialSource;content:{title:string;body:string;caption:string};remote:SocialRemote;tiktok?:any;read_only?:boolean}
const remoteId=(id:unknown)=>{if(typeof id!=='string'||!/^[A-Za-z0-9_-]{3,128}$/.test(id))throw new SocialRemoteError('provider_missing_id',true);return id}
export class SocialTransport {
    constructor(private readonly fetcher:typeof fetch=fetch){}
    async api(url:string,account:SocialAccount,body?:any){return socialRequest(url,{headers:{Authorization:'Bearer '+account.access_token,...(body?{'Content-Type':'application/x-www-form-urlencoded'}:{})},...(body?{method:'POST',body:new URLSearchParams(Object.fromEntries(Object.entries(body).map(([k,v])=>[k,String(v)])))}:{})},this.fetcher)}
    async tik(account:SocialAccount,path:string,body:any){return socialRequest('https://open.tiktokapis.com/v2/post/publish/'+path+'/',{method:'POST',headers:{Authorization:'Bearer '+account.access_token,'Content-Type':'application/json'},body:JSON.stringify(body)},this.fetcher)}
    async creator(account:SocialAccount){const r=await this.tik(account,'creator_info/query',{}),v=r.data;if(!v||!Array.isArray(v.privacy_level_options)||!Number.isFinite(v.max_video_post_duration_sec))throw new SocialRemoteError('creator_info_invalid');return v}
    validateTik(post:SocialPost,creator:any,app:SocialApp){const t=post.tiktok
        if(!app.domain_verified)socialFail('TikTok 앱에서 AIR 동영상 도메인·URL 접두사 검증을 마친 뒤 앱 설정에 표시하세요.')
        if(!t||t.confirmed!==true||!creator.privacy_level_options.includes(t.privacy_level)||post.source.duration>creator.max_video_post_duration_sec)socialFail('틱톡 계정의 현재 공개 범위와 게시 가능 길이를 다시 확인하세요.')
        if(!app.public_access&&t.privacy_level!=='SELF_ONLY')socialFail('심사 전 TikTok 앱은 나만 보기로만 게시할 수 있습니다.')
        if(typeof t.commercial_disclosure!=='boolean'||t.commercial_disclosure!==!!(t.brand_content_toggle||t.brand_organic_toggle))socialFail('틱톡 홍보 콘텐츠 표시를 켰다면 내 브랜드·유료 파트너십 중 하나 이상 선택하세요.')
        if(t.brand_content_toggle&&t.privacy_level==='SELF_ONLY')socialFail('TikTok 유료 파트너십 콘텐츠는 나만 보기로 게시할 수 없습니다.')
        for(const k of ['disable_comment','disable_duet','disable_stitch','brand_content_toggle','brand_organic_toggle','is_aigc'])if(typeof t[k]!=='boolean')socialFail('틱톡 게시 동의와 광고·AI·상호작용 선택을 확인하세요.')
        return{title:post.content.caption,privacy_level:t.privacy_level,disable_comment:t.disable_comment||creator.comment_disabled,disable_duet:t.disable_duet||creator.duet_disabled,disable_stitch:t.disable_stitch||creator.stitch_disabled,brand_content_toggle:t.brand_content_toggle,brand_organic_toggle:t.brand_organic_toggle,is_aigc:t.is_aigc,video_cover_timestamp_ms:0}
    }
    async step(post:SocialPost,account:SocialAccount,app:SocialApp,mediaUrl:string,save:(remote:SocialRemote,state:string)=>Promise<void>,range:(start:number,end:number)=>Promise<Buffer>){
        const r={...post.remote},provider=post.channel
        if(provider==='facebook')return this.facebook(post,account,mediaUrl,save)
        if(provider==='youtube')return this.youtube(post,account,save,range)
        if(provider==='tiktok'){
            if(!r.publish_id){if(r.intent)throw new SocialRemoteError('posting_result_uncertain',true)
                if(post.read_only){await save({...r,detail:'채널 설정이 바뀌어 새 전송을 중지했습니다.'},'cancelled');return}
                const creator=await this.creator(account),info=this.validateTik(post,creator,app)
                await save({...r,intent:'tiktok_init',attempted_at:Date.now()},'publishing')
                const result=await this.tik(account,'video/init',{post_info:info,source_info:{source:'PULL_FROM_URL',video_url:mediaUrl}})
                await save({...r,publish_id:remoteId(result.data?.publish_id),phase:'processing'},'processing');return
            }
            const result=await this.tik(account,'status/fetch',{publish_id:r.publish_id}),data=result.data||{}
            if(data.status==='FAILED')throw new SocialRemoteError('tiktok_publish_failed')
            if(data.status==='PUBLISH_COMPLETE'){
                const ids=data.publicaly_available_post_id||data.publicly_available_post_id||[],id=ids[0]?remoteId(String(ids[0])):undefined
                await save({...r,intent:undefined,post_id:id,phase:'done',detail:'TikTok PUBLISH_COMPLETE 응답 확인. 비공개·심사 중 게시물은 공개 링크가 없을 수 있습니다.'},'completed');return
            }
            await save(r,'processing');return
        }
        const instagram=provider==='instagram',host=instagram?'https://graph.instagram.com':'https://graph.threads.com/v1.0'
        if(r.post_id){const fields=instagram?'id,permalink,media_type,username':'id,permalink,username',data=await this.api(`${host}/${r.post_id}?fields=${fields}`,account)
            if(String(data.id)!==r.post_id||data.username!==account.username)throw new SocialRemoteError('post_readback_identity')
            const url=String(data.permalink||'');if(!this.permalink(provider,url))throw new SocialRemoteError('post_permalink_invalid')
            await save({...r,permalink:url,phase:'done',intent:undefined,verified_at:new Date().toISOString(),verified_channel_id:account.id},'completed');return
        }
        if(!r.container_id){if(r.intent)throw new SocialRemoteError('container_result_uncertain',true)
            if(post.read_only){await save({...r,detail:'채널 설정이 바뀌어 새 전송을 중지했습니다.'},'cancelled');return}
            await save({...r,intent:'create_container',attempted_at:Date.now()},'uploading')
            const data=await this.api(`${host}/${account.id}/${instagram?'media':'threads'}`,account,instagram?{media_type:'REELS',video_url:mediaUrl,caption:post.content.caption,share_to_feed:post.settings.share_to_feed,thumb_offset:0}:post.settings.threads_text_only?{media_type:'TEXT',text:post.content.caption}:{media_type:'VIDEO',video_url:mediaUrl,text:post.content.caption})
            await save({...r,container_id:remoteId(data.id),phase:'container',intent:undefined},'processing');return
        }
        const data=await this.api(`${host}/${r.container_id}?fields=${instagram?'status_code,status':'status,error_message'}`,account),status=instagram?data.status_code:data.status
        if(['ERROR','EXPIRED'].includes(status))throw new SocialRemoteError('container_'+status.toLowerCase())
        if(status==='PUBLISHED'){throw new SocialRemoteError('published_id_reconciliation_required',true)}
        if(status!=='FINISHED'){await save(r,'processing');return}
        if(r.intent==='publish_container')throw new SocialRemoteError('publish_result_uncertain',true)
        if(post.read_only){await save({...r,detail:'채널 설정이 바뀌어 준비된 영상의 게시를 중지했습니다. 플랫폼 컨테이너 이력은 보존했습니다.'},'cancelled');return}
        await save({...r,intent:'publish_container',attempted_at:Date.now()},'publishing')
        const published=await this.api(`${host}/${account.id}/${instagram?'media_publish':'threads_publish'}`,account,{creation_id:r.container_id})
        await save({...r,post_id:remoteId(published.id),phase:'readback',intent:undefined},'publishing')
    }
    private async facebook(post:SocialPost,a:SocialAccount,mediaUrl:string,save:(r:SocialRemote,state:string)=>Promise<void>){
        const r={...post.remote},endpoint=FACEBOOK_GRAPH+'/'+a.id+'/video_reels'
        if(!/^\d+$/.test(a.id)||post.source.duration<3||post.source.duration>90)
            socialFail('페이스북 페이지와 릴스 길이(3~90초)를 확인하세요.')
        // Once finish has been attempted only poll the existing video, including on timeout.
        if(r.container_id&&(r.intent==='fb_finish'||r.phase==='readback')){
            const result=await this.api(FACEBOOK_GRAPH+'/'+r.container_id+'?fields=id,status',a)
            if(result.id!==r.container_id)throw new SocialRemoteError('facebook_video_mismatch',true)
            const status=result.status,phase=status?.publishing_phase
            if(['error','expired','upload_failed'].includes(status?.video_status)||phase?.status==='error'||phase?.publish_status==='error')
                throw new SocialRemoteError('facebook_processing_failed')
            if(phase?.status!=='completed'||phase.publish_status!=='published'){
                if(Date.now()-Number(r.attempted_at)>3600000)throw new SocialRemoteError('facebook_check_page',true)
                return save(r,'processing')
            }
            return save({...r,post_id:r.container_id,phase:'done',intent:undefined,
                permalink:'https://www.facebook.com/reel/'+r.container_id,
                verified_at:new Date().toISOString(),verified_channel_id:a.id},'completed')
        }
        if(r.intent)throw new SocialRemoteError('facebook_upload_uncertain',true)
        if(post.read_only)return save({...r,detail:'페이지 게시 설정이 변경되어 전송을 중지했습니다.'},'cancelled')
        if(!r.container_id){
            await save({...r,intent:'fb_start',attempted_at:Date.now()},'uploading')
            const start=await this.api(endpoint,a,{upload_phase:'start'})
            if(typeof start.video_id!=='string'||!/^\d{3,32}$/.test(start.video_id))
                throw new SocialRemoteError('facebook_missing_video',true)
            return save({...r,container_id:start.video_id,phase:'fb_upload'},'uploading')
        }
        if(r.phase==='fb_upload'){
            await save({...r,intent:'fb_upload',attempted_at:Date.now()},'uploading')
            const uploaded=await socialRequest('https://rupload.facebook.com/video-upload/'+FACEBOOK_VERSION+'/'+r.container_id,
                {method:'POST',headers:{Authorization:'OAuth '+a.access_token,file_url:mediaUrl}},this.fetcher)
            if(uploaded.success!==true)throw new SocialRemoteError('facebook_upload_failed')
            return save({...r,phase:'fb_finish'},'publishing')
        }
        if(r.phase!=='fb_finish')throw new SocialRemoteError('facebook_phase_invalid')
        const attempted_at=Date.now()
        await save({...r,intent:'fb_finish',attempted_at},'publishing')
        const finish=await this.api(endpoint,a,{upload_phase:'finish',video_id:r.container_id,
            video_state:'PUBLISHED',title:post.content.title,description:post.content.caption})
        if(finish.success!==true)throw new SocialRemoteError('facebook_publish_failed',true)
        return save({...r,phase:'readback',attempted_at},'processing')
    }
    permalink(provider:string,url:string){try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password&&(provider==='instagram'?['www.instagram.com','instagram.com'].includes(u.hostname):['www.threads.net','threads.net','www.threads.com','threads.com'].includes(u.hostname))}catch{return false}}
    private async raw(url:string,init:RequestInit,phase:string){try{return await this.fetcher(url,{...init,redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(25000)})}catch(e:any){const code=String(e?.cause?.code||e?.code||e?.name||'network'),safe=['UND_ERR_REQ_CONTENT_LENGTH_MISMATCH','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_SOCKET','ECONNRESET','ETIMEDOUT','ENOTFOUND','AbortError','TimeoutError'].includes(code)?code:'network';throw new SocialRemoteError(`youtube_${phase}_${safe}`,true)}}
    private session(url:string){const u=new URL(url);if(u.protocol!=='https:'||u.hostname!=='www.googleapis.com'||!u.pathname.startsWith('/upload/youtube/v3/videos')||u.username||u.password)throw new SocialRemoteError('youtube_session_invalid');return u.toString()}
    private async youtube(post:SocialPost,a:SocialAccount,save:(remote:SocialRemote,state:string)=>Promise<void>,range:(s:number,e:number)=>Promise<Buffer>){
        const r={...post.remote},total=post.source.size
        if(r.post_id){const data=await this.api(`https://www.googleapis.com/youtube/v3/videos?part=snippet,status,processingDetails&id=${encodeURIComponent(r.post_id)}`,a),v=data.items?.find((v:any)=>v.id===r.post_id)
            if(!v){await save({...r,detail:'유튜브 처리 결과를 기다립니다.'},'processing');return}
            if(v.snippet?.channelId!==a.id)throw new SocialRemoteError('youtube_channel_changed')
            if(['failed','terminated'].includes(v.processingDetails?.processingStatus)||['failed','rejected','deleted'].includes(v.status?.uploadStatus))throw new SocialRemoteError('youtube_processing_failed')
            if(v.status?.uploadStatus==='processed'||v.processingDetails?.processingStatus==='succeeded'){
                const publishedOnSchedule=post.publishAt && Date.parse(post.publishAt)<=Date.now() && v.status?.privacyStatus==='public'
                if(post.publishAt && !publishedOnSchedule && Date.parse(v.status?.publishAt)!==Date.parse(post.publishAt))throw new SocialRemoteError('youtube_schedule_mismatch')
                if(!publishedOnSchedule && v.status?.privacyStatus!==post.settings.privacy)throw new SocialRemoteError('youtube_privacy_mismatch')
                await save({...r,phase:'done',intent:undefined,permalink:`https://www.youtube.com/watch?v=${r.post_id}`,verified_channel_id:v.snippet.channelId,verified_privacy:v.status.privacyStatus,verified_processing:v.status.uploadStatus||v.processingDetails?.processingStatus,verified_at:new Date().toISOString(),detail:'업로드·처리·계정·공개 범위 확인. Shorts 피드 배치는 플랫폼에서 결정합니다.'},'completed');return
            }
            await save(r,'processing');return
        }
        const headers={Authorization:'Bearer '+a.access_token}
        if(!r.session_url){if(r.intent)throw new SocialRemoteError('youtube_session_result_uncertain',true)
            if(post.read_only){await save({...r,detail:'프로젝트 또는 게시 설정이 바뀌어 새 업로드를 중지했습니다.'},'cancelled');return}
            await save({...r,intent:'youtube_session',attempted_at:Date.now()},'uploading')
            const response=await this.raw('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',{method:'POST',headers:{...headers,'Content-Type':'application/json','X-Upload-Content-Length':String(total),'X-Upload-Content-Type':'video/mp4'},body:JSON.stringify({snippet:{title:post.content.title,description:post.content.body,...(post.koreanTravel?{categoryId:'19',defaultLanguage:'ko',defaultAudioLanguage:'ko'}:{categoryId:'22'})},status:{privacyStatus:post.settings.privacy,...(post.publishAt?{publishAt:post.publishAt}:{}),selfDeclaredMadeForKids:post.settings.made_for_kids,containsSyntheticMedia:post.settings.synthetic_media}})},'session')
            if(!response.ok)throw new SocialRemoteError('youtube_session_'+response.status,response.status>=500||response.status===429)
            const url=response.headers.get('location');if(!url)throw new SocialRemoteError('youtube_session_missing',true)
            await save({...r,session_url:this.session(url),phase:'upload',offset:0,intent:undefined},'uploading');return
        }
        let url=this.session(r.session_url)
        const complete=async(response:Response)=>{const raw=await response.text();if(raw.length>262144)throw new SocialRemoteError('youtube_response_size',true);let v:any;try{v=JSON.parse(raw)}catch{throw new SocialRemoteError('youtube_response_invalid',true)};await save({...r,post_id:remoteId(v.id),session_url:undefined,phase:'readback',intent:undefined,offset:total},'processing')}
        const probe=await this.raw(url,{method:'PUT',headers:{...headers,'Content-Length':'0','Content-Range':`bytes */${total}`}},'probe')
        if(probe.ok){await complete(probe);return}
        if(probe.status!==308)throw new SocialRemoteError('youtube_resume_'+probe.status,true)
        r.resume_status=probe.status;r.resume_location=!!probe.headers.get('location')
        if(probe.headers.get('location')){url=this.session(new URL(probe.headers.get('location')!,url).toString());r.session_url=url}
        if(post.read_only){await save({...r,intent:undefined,detail:'프로젝트 또는 게시 설정이 바뀌어 남은 업로드를 중지했습니다. 접수 세션은 보존했습니다.'},'cancelled');return}
        const match=/^bytes=0-(\d+)$/.exec(probe.headers.get('range')||''),start=match?Number(match[1])+1:0
        if(!Number.isSafeInteger(start)||start<0||start>=total)throw new SocialRemoteError('youtube_resume_offset',true)
        const end=Math.min(total-1,start+8*1024*1024-1),buffer=await range(start,end)
        await save({...r,offset:start,intent:'youtube_chunk'},'uploading')
        const sent=await this.raw(url,{method:'PUT',headers:{...headers,'Content-Type':'video/mp4','Content-Length':String(buffer.length),'Content-Range':`bytes ${start}-${end}/${total}`},body:new Uint8Array(buffer)},'chunk')
        if(sent.ok){await complete(sent);return}
        if(sent.status!==308)throw new SocialRemoteError('youtube_chunk_'+sent.status,true)
        const acknowledged=/^bytes=0-(\d+)$/.exec(sent.headers.get('range')||''),offset=acknowledged?Number(acknowledged[1])+1:0
        if(!Number.isSafeInteger(offset)||offset<0||offset>end+1)throw new SocialRemoteError('youtube_chunk_offset',true)
        const location=sent.headers.get('location'),session_url=location?this.session(new URL(location,url).toString()):url
        await save({...r,session_url,offset,resume_status:308,resume_location:!!location,intent:undefined},'uploading')
    }
}

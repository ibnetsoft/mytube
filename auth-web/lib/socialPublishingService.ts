import {randomBytes} from 'node:crypto'
import {supabaseAdmin} from './supabaseAdmin'
import {SocialStore,SocialCredentialReadError,socialKey,socialHash,type SocialRow} from './socialPublishingStore'
import {youtubeRecoverySnapshot,prepareYoutubeReconnect} from './socialPublishingRecovery'
import {socialGoogleApp} from './socialGoogleApp'
import {SocialOAuth,SocialRemoteError,socialOrigin,type SocialAccount} from './socialPublishingOAuth'
import {SocialTransport,type SocialPost,type SocialRemote} from './socialPublishingTransport'
import {SocialSourceReader} from './socialPublishingSource'
import {metaSlotToday,SOCIAL_CHANNELS,socialProvider,socialSlot,socialChannel,socialDefaults,socialSettings,socialContent,socialBlogPackage,socialFail,type SocialChannel,type SocialProvider,type SocialSource,type SocialSettings} from './socialPublishing'

type Principal={owner:string;external?:boolean}
const stopped=['completed','failed','cancelled','manual_ready','awaiting_confirmation']
export class SocialPublishingService {
    constructor(public readonly store=new SocialStore(),public readonly oauth=new SocialOAuth(store),public readonly source=new SocialSourceReader(undefined,store),public readonly transport=new SocialTransport()){}
    private owner(p:Principal){if(p.external||!p.owner)socialFail('채널 설정은 AIR 로그인으로 이용하세요.',403);return p.owner.toLowerCase()}
    private settingsKey(owner:string,channel:SocialChannel,slot=''){
        return socialSlot(slot)?socialKey(owner,'profilesettings',channel+':'+slot):socialKey(owner,'settings',channel)
    }
    private async settings(owner:string,channel:SocialChannel,slot=''){const row=await this.store.get(this.settingsKey(owner,channel,slot));return row?this.store.unpack(row):{revision:0,settings:socialDefaults(channel),enabled_since:null}}
    async travelChannel(p:Principal){
        const owner=this.owner(p)
        const [config,summary]=await Promise.all([this.settings(owner,'youtube'),this.oauth.summary(owner,'youtube')])
        const {account}=summary, settings=config.settings
        if(!account?.app_current||!settings.enabled||!settings.auto_after_render||!config.enabled_since||!settings.rights_confirmed||settings.promotion==='paid')return null
        return {name:account.name,privacy:settings.privacy,delay:settings.delay_minutes,
            target:{account_id:account.id,account_revision:account.revision,settings_revision:config.revision}}
    }
    async state(p:Principal){
        const owner=this.owner(p),channels=await Promise.all(SOCIAL_CHANNELS.map(async c=>{
            try{const settings=await this.settings(owner,c.id);return{...c,...settings,...(c.mode!=='manual'?await this.oauth.summary(owner,c.id):{})}}
            catch(e){if(!(e instanceof SocialCredentialReadError)||c.id!=='youtube')throw e
                const recovery=await youtubeRecoverySnapshot(owner,this.store)
                return{...c,revision:0,settings:socialDefaults(c.id),account:null,app:{configured:false,revision:0},managed_available:!!await socialGoogleApp(),recovery:{fingerprint:recovery.fingerprint},connection_error:e.message}
            }
        })),rows=await this.store.list(socialKey(owner,'jobs',''),50,true),jobs:any[]=[];let preserved_history=0
        for(const row of rows){try{jobs.push(this.publicJob(this.store.unpack(row)))}catch(e){if(!(e instanceof SocialCredentialReadError))throw e;preserved_history++}}
        // Return additional profiles separately. Legacy callers expect one entry per platform.
        const [profiles,configs]=await Promise.all(['profiles','profilesettings'].map(kind=>this.store.list(socialKey(owner,kind,''),50,true)))
        const settingsMap=new Map(configs.map(r=>[r.key,r]))
        const additional=[]
        for(const row of profiles){
            try{
                const a:SocialAccount=this.store.unpack(row)
                if(a.revoked)continue
                const base=channels.find(c=>c.id===a.provider) as any
                if(!base?.app||base.recovery||base.account?.id===a.id)continue
                const config=settingsMap.get(this.settingsKey(owner,a.provider,a.id))
                const saved=config?this.store.unpack(config):{revision:0,settings:{...socialDefaults(a.provider),promotion:'none',disclosure:'',body_template:''}}
                additional.push({...base,...saved,slot:a.id,account:{id:a.id,name:a.name,username:a.username,
                    revision:a.revision,app_current:a.app_revision===base.app.revision}})
            }catch(e){if(!(e instanceof SocialCredentialReadError))throw e;preserved_history++}
        }
        return{channels,additional,jobs:jobs.sort((a,b)=>b.created_at.localeCompare(a.created_at)),preserved_history,origin:socialOrigin()}
    }
    async prepareReconnect(p:Principal,b:any){return prepareYoutubeReconnect(this.owner(p),b,this.store)}
    async configure(p:Principal,b:any){const owner=this.owner(p),channel=socialChannel(b.channel),settings=socialSettings(b),slot=socialSlot(b.slot),key=this.settingsKey(owner,channel,slot),row=await this.store.get(key),old=row?this.store.unpack(row):null
        if((old?.revision||0)!==b.expected_revision)socialFail('게시 설정이 바뀌었습니다. 새로 불러오세요.',409)
        if(slot){
            const account=await this.store.get(socialKey(owner,'profiles',socialProvider(channel)+':'+slot))
            if(!account||this.store.unpack(account).revoked||this.store.unpack(account).id!==slot)socialFail('연결된 계정을 확인하세요.',409)
            if(settings.auto_after_render)socialFail('추가 계정은 선택 게시만 가능합니다.')
        }
        if(settings.daily_time&&(!b.account_id||!b.account_revision))socialFail('매일 게시할 기본 계정을 확인하세요.')
        if(b.account_id){
            const row=await this.store.get(slot?socialKey(owner,'profiles',channel+':'+slot):socialKey(owner,'accounts',channel))
            if(!row||this.store.unpack(row).id!==b.account_id||this.store.unpack(row).revision!==b.account_revision)socialFail('계정이 변경됐습니다. 다시 확인하세요.',409)
        }
        if(settings.enabled&&SOCIAL_CHANNELS.find(c=>c.id===channel)!.mode!=='manual'){await this.oauth.access(owner,channel as SocialProvider,undefined,slot);const app=await this.oauth.app(owner,channel as SocialProvider);if(channel==='tiktok'&&!app.domain_verified)socialFail('TikTok 개발자 앱에서 AIR 동영상 도메인 검증을 먼저 완료하세요.')}
        const now=new Date().toISOString(),automatic=settings.enabled&&settings.auto_after_render,previous=old?.settings.enabled&&old?.settings.auto_after_render
        const sameMode=!!old?.settings.daily_time===!!settings.daily_time
        const next={revision:(old?.revision||0)+1,settings,enabled_since:automatic?(previous&&sameMode?old.enabled_since:now):null,
            ...(settings.daily_time?{daily_account:{id:b.account_id,revision:b.account_revision}}:{})}
        if(settings.enabled)await this.watch(owner,now)
        if(!(row?await this.store.cas(row,next):await this.store.insert(key,next)))socialFail('게시 설정이 변경됐습니다.',409)
        return next
    }
    private async watch(owner:string,after:string){const key='air_social_watch_v1:'+socialHash(owner);await this.store.insert(key,{owner,cursor:after})}
    // One authenticated request, using the same source/account/version gates as preview + start.
    async publish(p:Principal,b:any){
        const owner=this.owner(p);if(b.channel!=='youtube'||b.confirmed!==true)socialFail('유튜브 계정과 저장된 게시 설정을 확인하고 시작하세요.')
        const current=await this.settings(owner,'youtube');if(b.expected_revision!==current.revision)socialFail('게시 설정이 바뀌었습니다. 새로 확인하세요.',409)
        const preview=await this.preview(p,b)
        if(b.expected_asset_id&&b.expected_asset_id!==preview.source.asset_id)socialFail('선택된 최종 영상이 바뀌었습니다.',409)
        return this.start(p,{preview_id:preview.preview_id,confirmed:true})
    }
    async publishSaved(p:Principal,b:any){const owner=this.owner(p),channel=socialChannel(b.channel),current=await this.settings(owner,channel);if(SOCIAL_CHANNELS.find(c=>c.id===channel)!.mode!=='automatic')socialFail('이 플랫폼은 영상별 확인 또는 수동 등록이 필요합니다.',409);if(current.revision!==b.expected_revision)socialFail('통합 작업의 게시 정책이 변경됐습니다.',409);const account=await this.oauth.access(owner,channel as SocialProvider);if(account.id!==b.account_id||account.revision!==b.account_revision)socialFail('통합 작업의 게시 계정이 변경됐습니다.',409);const v=await this.preview(p,b);return this.start(p,{preview_id:v.preview_id,confirmed:true})}
    async prepareSaved(p:Principal,b:any){const owner=this.owner(p),channel=socialChannel(b.channel),mode=SOCIAL_CHANNELS.find(c=>c.id===channel)!.mode;if(mode==='automatic')return this.publishSaved(p,b);const current=await this.settings(owner,channel);if(current.revision!==b.expected_revision)socialFail('통합 작업의 게시 정책이 변경됐습니다.',409);if(mode!=='manual'){const a=await this.oauth.access(owner,channel as SocialProvider);if(a.id!==b.account_id||a.revision!==b.account_revision)socialFail('통합 작업의 게시 계정이 변경됐습니다.',409)}const preview=await this.preview(p,b);if(mode==='manual')return this.start(p,{preview_id:preview.preview_id,confirmed:true});const row=await this.store.get(socialKey(owner,'previews',socialHash(preview.preview_id)));if(!row)socialFail('게시 확인 자료를 다시 준비하세요.');return{job:this.publicJob(await this.enqueue(owner,this.store.unpack(row),'awaiting_confirmation'))}}
    // Only called with an already committed, owner-bound completion receipt.
    async finalCompleted(owner:string,projectId:string,assetId:string,completedAt:string){
        owner=this.owner({owner});const v=await this.settings(owner,'youtube')
        if(!v.settings.enabled||!v.settings.auto_after_render||!v.enabled_since||!Number.isFinite(Date.parse(completedAt))||Date.parse(completedAt)<=Date.parse(v.enabled_since))return{skipped:true}
        if(!await this.source.transmissionAllowed(owner,projectId))return{skipped:true}
        const source=await this.source.resolve(owner,projectId)
        if(source.publication_workflow_id)return{skipped:true,workflow_id:source.publication_workflow_id}
        if(source.auto_publish_disabled)return{skipped:true,reason:'save_only'}
        if(source.asset_id!==assetId||await this.automaticBlocked(owner,source,completedAt))return{skipped:true}
        const target=source.travel_channel
        if(target&&target.settings_revision!==v.revision)return{skipped:true,reason:'settings_changed'}
        await this.source.bytes(source)
        const account=await this.oauth.access(owner,'youtube'),identity=await this.oauth.identity('youtube',account.access_token)
        if(target&&(account.id!==target.account_id||account.revision!==target.account_revision))return{skipped:true,reason:'channel_changed'}
        if(identity.id!==account.id)socialFail('게시 계정이 바뀌었습니다.',409)
        const job=await this.enqueue(owner,{channel:'youtube',source,content:socialContent(v.settings,source),settings:v.settings,settings_revision:v.revision,account:{id:account.id,revision:account.revision,name:account.name}},'queued')
        return{job:this.publicJob(job)}
    }
    async notifications(p:Principal){const owner=this.owner(p),rows=await this.store.list(socialKey(owner,'notices',''),30,true);return{items:rows.map(r=>this.store.unpack(r))}}
    async status(p:Principal,id:string){const owner=this.owner(p);return{job:this.publicJob(this.store.unpack(await this.job(owner,id)))}}
    async acknowledge(p:Principal,b:any){const owner=this.owner(p);if(!/^[a-f0-9]{64}$/.test(b.id||''))socialFail('알림을 확인하세요.');const row=await this.store.get(socialKey(owner,'notices',b.id));if(!row)socialFail('내 알림을 찾지 못했습니다.',404);const v=this.store.unpack(row);if(!v.read_at)await this.store.cas(row,{...v,read_at:new Date().toISOString()});return{read:true}}
    private async notify(owner:string,v:any){
        if(!['completed','failed','needs_reconcile'].includes(v.state))return
        if(v.state==='completed'&&v.channel==='youtube'&&(!v.remote?.verified_at||v.remote?.verified_channel_id!==v.account.id||v.remote?.verified_privacy!==v.settings.privacy))return
        const id=socialHash([v.id,v.state]);await this.store.insert(socialKey(owner,'notices',id),{id,channel:v.channel,job_id:v.id,project_id:v.source.project_id,title:v.source.title,state:v.state,detail:v.detail,permalink:v.remote?.verified_at?v.remote?.permalink:null,privacy:v.remote?.verified_privacy||null,created_at:new Date().toISOString(),read_at:null})
    }
    async projects(p:Principal){const owner=this.owner(p),r=await supabaseAdmin.from('std_projects').select('id,title,topic_queue_id').eq('employee_email',owner).order('updated_at',{ascending:false}).limit(30).abortSignal(AbortSignal.timeout(10000));if(r.error)socialFail('내 쇼츠 목록 조회에 실패했습니다.',503);const rows=r.data||[];if(!rows.length)return{items:[]}
        const assets=await supabaseAdmin.from('std_project_assets').select('project_id,duration:metadata->>duration_seconds').in('project_id',rows.map(p=>p.id)).eq('metadata->>kind','motion_final').eq('metadata->>width','1080').eq('metadata->>height','1920').in('status',['uploaded','assigned']).order('created_at',{ascending:false}).limit(100).abortSignal(AbortSignal.timeout(10000));if(assets.error)socialFail('영상 규격 목록 조회에 실패했습니다.',503);const ids=new Set((assets.data||[]).filter(a=>Number(a.duration)>0&&Number(a.duration)<=180).map(a=>a.project_id));return{recent:rows.map(p=>({id:p.id,title:p.title})),items:rows.filter(p=>ids.has(p.id)).map(p=>({id:p.id,title:p.title,topic_queue_id:p.topic_queue_id}))}
    }
    async preview(p:Principal,b:any,shared?:SocialSource,batchId?:string){
        const owner=this.owner(p),channel=socialChannel(b.channel),slot=batchId?socialSlot(b.slot):'',settings=await this.settings(owner,channel,slot);
        if(batchId&&settings.revision!==b.settings_revision)socialFail('게시 설정이 변경됐습니다. 새로고침하세요.',409)
        if(!settings.settings.enabled)socialFail('이 채널의 설정을 저장하고 사용을 켜세요.')
        const source=shared||await this.source.resolve(owner,String(b.project_id||''));if(!shared)await this.source.bytes(source)
        if(source.publication_workflow_id){const r=await this.store.get(socialKey(owner,'commercereleases',source.publication_workflow_id)),release=r?this.store.unpack(r):null;if(!release||release.revoked||release.asset_id!==source.asset_id||release.sha256!==source.sha256||release.project_id!==source.project_id||release.channels?.[channel]!==settings.revision)socialFail('통합 판매 작업의 마켓 등록·구매 링크 확인 후 발행할 수 있습니다.',409);if(!b.edit)b={...b,edit:release.edit};if(Object.values(release.market_links||{}).some((v:any)=>!b.edit?.body?.includes(v.url)))socialFail('확인된 내 마켓 구매 링크를 게시 본문에 포함하세요.',409)}
        const content=socialContent(settings.settings,source,b.edit),mode=SOCIAL_CHANNELS.find(c=>c.id===channel)!.mode
        let account:SocialAccount|null=null,creator:any=null
        if(mode!=='manual'){account=await this.oauth.access(owner,channel as SocialProvider,undefined,slot);
            if(batchId&&(account.id!==b.account_id||account.revision!==b.account_revision))socialFail('계정 연결이 변경됐습니다. 새로고침하세요.',409)
            const identity=await this.oauth.identity(channel as SocialProvider,account.access_token);if(identity.id!==account.id)socialFail('연결된 게시 계정이 변경됐습니다.',409);if(channel==='tiktok')creator=await this.transport.creator(account)}
        const id=randomBytes(24).toString('base64url'),v={owner,channel,slot,batchId,settings:settings.settings,settings_revision:settings.revision,source,content,account:account?{id:account.id,revision:account.revision,name:account.name}:null,creator,expires:Date.now()+600000}
        if(!await this.store.insert(socialKey(owner,'previews',socialHash(id)),v))socialFail('게시 미리보기 저장에 실패했습니다.')
        return{preview_id:id,channel,slot,source:this.publicSource(source),content,account:v.account,creator,settings:v.settings,expires_at:v.expires,package:mode==='manual'?socialBlogPackage(v.settings,source,content):null}
    }
    async start(p:Principal,b:any){
        const v=await this.checkStart(p,b)
        const mode=SOCIAL_CHANNELS.find(c=>c.id===v.channel)!.mode
        const job=await this.enqueue(this.owner(p),v,mode==='manual'?'manual_ready':'queued',b.tiktok,true)
        return{job:this.publicJob(job)}
    }
    private async checkStart(p:Principal,b:any,batchId?:string){const owner=this.owner(p);if(b.confirmed!==true)socialFail('미리보기와 게시 설정을 확인하고 게시를 시작하세요.');if(!/^[A-Za-z0-9_-]{32}$/.test(b.preview_id||''))socialFail('게시 미리보기를 다시 확인하세요.')
        const row=await this.store.get(socialKey(owner,'previews',socialHash(b.preview_id))),v=row?this.store.unpack(row):null;if(!v||v.expires<Date.now())socialFail('게시 미리보기가 만료됐습니다. 다시 확인하세요.',409)
        if(v.owner!==owner||v.batchId!==batchId)socialFail('해당 게시 미리보기를 다시 확인하세요.',409)
        const current=await this.settings(owner,v.channel,v.slot);if(!current.settings.enabled||current.revision!==v.settings_revision)socialFail('게시 설정이 바뀌었습니다. 다시 확인하세요.',409)
        if(!batchId)await this.source.verify(owner,v.source)
        if(v.source.publication_workflow_id){const r=await this.store.get(socialKey(owner,'commercereleases',v.source.publication_workflow_id)),release=r?this.store.unpack(r):null;if(!release||release.revoked||release.asset_id!==v.source.asset_id||release.sha256!==v.source.sha256||release.channels?.[v.channel]!==v.settings_revision)socialFail('통합 판매 작업의 발행 허용 상태가 바뀌었습니다.',409)}
        const mode=SOCIAL_CHANNELS.find(c=>c.id===v.channel)!.mode
        if(mode!=='manual'){const account=await this.oauth.access(owner,v.channel,undefined,v.slot);if(account.id!==v.account.id||account.revision!==v.account.revision)socialFail('게시 계정이 바뀌었습니다. 다시 확인하세요.',409)
            if(v.channel==='tiktok'){if(b.upload_consent!==true||b.music_consent!==true||b.tiktok?.brand_content_toggle&&b.branded_consent!==true)socialFail('TikTok 업로드 동의와 음악 사용 확인에 동의하세요.');const creator=await this.transport.creator(account);this.transport.validateTik({...v,tiktok:b.tiktok},creator,await this.oauth.app(owner,'tiktok'))}
        }
        if(v.channel==='tiktok')v.tiktok_consent={at:new Date().toISOString(),upload:true,music_usage:true,branded_policy:b.branded_consent===true,preview_sha256:socialHash({account:v.account,source:v.source.sha256,content:v.content,tiktok:b.tiktok})}
        return v
    }
    // Only explicit destinations receive this final. Do not change global render settings.
    private routeKey(owner:string,source:SocialSource){
        return socialKey(owner,'selection',socialHash([source.project_id,source.sha256]))
    }
    private async automaticBlocked(owner:string,source:SocialSource,at:string){
        const [route,project]=await Promise.all([this.store.get(this.routeKey(owner,source)),this.store.get(socialKey(owner,'projectmode',source.project_id))])
        if(route)return true
        if(!project)return false
        const mode=this.store.unpack(project)
        return mode.manual||Date.parse(at)<=Date.parse(mode.updated_at)
    }
    async projectMode(p:Principal,b:any){
        const owner=this.owner(p),project=b.project_id
        if(typeof project!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(project)||
           !await this.source.transmissionAllowed(owner,project))socialFail('내 쇼츠 프로젝트를 선택하세요.')
        const key=socialKey(owner,'projectmode',project),row=await this.store.get(key)
        const current=row?this.store.unpack(row):{manual:false,revision:0}
        if(b.manual===undefined)return current
        if(typeof b.manual!=='boolean'||current.revision!==b.expected_revision)socialFail('프로젝트 게시 설정을 다시 확인하세요.',409)
        const next={manual:b.manual,revision:current.revision+1,updated_at:new Date().toISOString()}
        if(!(row?await this.store.cas(row,next):await this.store.insert(key,next)))socialFail('프로젝트 게시 설정이 변경됐습니다.',409)
        return next
    }
    // This preview is bound to one reviewed shopping final. It cannot be submitted
    // through the generic start or batch endpoint.
    async shoppingPreview(p:Principal,project:string,asset:string,sha:string,accountId:string,edit:{title:string;body:string}){
        const owner=this.owner(p),source=await this.source.resolve(owner,project)
        if(source.publication_workflow_id||source.travel_channel||!source.auto_publish_disabled||source.asset_id!==asset||source.sha256!==sha)
            socialFail('최종본과 제작 범위를 확인하세요.',409)
        const state=await this.state(p)
        const item:any=[...state.channels,...state.additional].find((x:any)=>x.id==='youtube'&&x.account?.id===accountId)
        if(!item?.settings?.enabled||!item.settings.rights_confirmed||item.settings.promotion==='paid')socialFail('채널 관리에서 사용 설정과 권리 확인을 완료하세요. 유료 협찬은 Studio에서 확인하세요.')
        await this.source.bytes(source)
        const batch=randomBytes(24).toString('base64url')
        const view=await this.preview(p,{channel:'youtube',slot:item.slot,account_id:accountId,settings_revision:item.revision,account_revision:item.account.revision,edit},source,batch)
        return {...view,batch}
    }
    async shoppingStart(p:Principal,view:any,opsId:string,publishAt?:string){
        const owner=this.owner(p)
        const v=await this.checkStart(p,{confirmed:true,preview_id:view.preview_id},view.batch)
        if(v.channel!=='youtube'||!v.batchId||v.account.id!==view.account.id||v.source.sha256!==view.source.sha256)
            socialFail('승인한 영상과 계정을 확인하세요.',409)
        await this.source.verify(owner,v.source)
        if(publishAt){
            if(!(Date.parse(publishAt)>Date.now()+1800000))socialFail('예약까지 30분 이상 필요합니다.')
            v.publishAt=publishAt
        }
        v.settings={...v.settings,privacy:publishAt?'private':view.privacy,delay_minutes:0}
        v.opsId=opsId
        const job=await this.enqueue(owner,v,'queued',undefined,true)
        if(job.opsId!==opsId||job.publishAt!==publishAt||job.settings.privacy!==v.settings.privacy||socialHash(job.content)!==socialHash(v.content))socialFail('이미 접수한 작업입니다. 채널 관리에서 게시 이력을 확인하세요.',409)
        return this.publicJob(job)
    }
    async previewBatch(p:Principal,b:any){
        const owner=this.owner(p)
        if(!['instagram','selected'].includes(b.mode)||!Array.isArray(b.targets)||!b.targets.length||b.targets.length>50)
            socialFail('게시할 계정을 선택하세요.')
        const seen=new Set<string>()
        for(const target of b.targets){
            const channel=socialProvider(target?.channel),slot=socialSlot(target.slot),id=socialSlot(target.account_id)
            if(b.mode==='instagram'&&channel!=='instagram')socialFail('인스타 전용 게시에는 인스타그램 계정만 선택하세요.')
            if(!id||slot&&slot!==id||seen.has(channel+':'+id))socialFail('중복되거나 잘못된 게시 계정입니다.')
            seen.add(channel+':'+id)
        }
        const source=await this.source.resolve(owner,String(b.project_id||''))
        if(source.publication_workflow_id||source.travel_channel)socialFail('판매·여행 예약에 연결된 영상은 기존 승인 절차로 게시하세요.',409)
        await this.source.bytes(source)
        const batchId=randomBytes(24).toString('base64url'),previews=[]
        for(let i=0;i<b.targets.length;i+=5){
            const part=await Promise.all(b.targets.slice(i,i+5).map(async (target:any)=>{
                try{return await this.preview(p,target,source,batchId)}
                catch(e:any){
                    const name=SOCIAL_CHANNELS.find(c=>c.id===target.channel)?.name
                    socialFail(name+' · '+target.account_id+' — '+(e.name==='SocialError'||e.name==='SocialRemoteError'?e.message:'게시 계정을 확인하세요.'),e.status||400)
                }
            }))
            previews.push(...part)
        }
        const batch={ids:previews.map(v=>v.preview_id),mode:b.mode,expires:Math.min(...previews.map(v=>v.expires_at))}
        if(!await this.store.insert(socialKey(owner,'batches',socialHash(batchId)),batch))socialFail('다시 준비하세요.',409)
        return{batch_id:batchId,mode:b.mode,previews}
    }
    async startBatch(p:Principal,b:any){
        const owner=this.owner(p)
        if(!/^[A-Za-z0-9_-]{32}$/.test(b.batch_id)||!Array.isArray(b.targets)||b.confirmed!==true)socialFail('최종 게시 대상을 확인하세요.')
        const row=await this.store.get(socialKey(owner,'batches',socialHash(b.batch_id)))
        const batch=row?this.store.unpack(row):null
        if(!batch||batch.expires<Date.now()||batch.mode!==b.mode||batch.ids.length!==b.targets.length||
            batch.ids.some((id:string,i:number)=>id!==b.targets[i]?.preview_id))socialFail('대상이 바뀌었거나 미리보기가 만료됐습니다.',409)
        // Check all accounts and per-post TikTok consent before queuing any work.
        const checked=[]
        for(let i=0;i<b.targets.length;i+=5){
            checked.push(...await Promise.all(b.targets.slice(i,i+5).map((t:any)=>this.checkStart(p,t,b.batch_id))))
        }
        const source=checked[0].source
        await this.source.verify(owner,source)
        await this.store.insert(this.routeKey(owner,source),{explicit_only:true})
        const results=[]
        for(const [i,v] of checked.entries()){
            try{
                const job=await this.enqueue(owner,v,'queued',b.targets[i].tiktok,true)
                results.push({job:this.publicJob(job)})
            }catch(e:any){
                results.push({channel:v.channel,account:v.account,error:e.name==='SocialError'?e.message:'접수 결과를 게시 이력에서 확인하세요.'})
            }
        }
        return{results}
    }
    private async enqueue(owner:string,v:any,state:string,tiktok?:any,explicit=false){
        const id=socialHash([v.channel,v.account?.id||v.settings.blog_id,v.source.project_id,v.source.sha256]),key=socialKey(owner,'jobs',id),oldRow=await this.store.get(key),old=oldRow?this.store.unpack(oldRow):null
        const retry=explicit&&old&&['failed','cancelled'].includes(old.state)&&!Object.values(old.remote||{}).some(Boolean)
        const adopt=explicit&&old?.automatic&&old.state==='queued'&&!Object.values(old.remote||{}).some(Boolean)&&!(old.lease_until>Date.now())
        if(old&&old.state!=='awaiting_confirmation'&&!retry&&!adopt){if(!stopped.includes(old.state))await this.pointer(owner,id);return old}
        const job={id,owner,...(v.opsId?{opsId:v.opsId,publishAt:v.publishAt}:{}),automatic:!explicit&&!v.source.publication_workflow_id,channel:v.channel,slot:v.slot,source:v.source,content:v.content,settings:v.settings,settings_revision:v.settings_revision,account:v.account,created_at:old?.created_at||new Date().toISOString(),state,revision:(old?.revision||0)+1,daily_day:v.daily_day,due_at:v.opsId?Math.max(Date.now()+15000,v.publishAt?Date.parse(v.publishAt)-3600000:0):v.daily_day?Date.now():Date.now()+v.settings.delay_minutes*60000,remote:{},tiktok_consent:v.tiktok_consent,tiktok:tiktok?{privacy_level:tiktok.privacy_level,commercial_disclosure:tiktok.commercial_disclosure===true,confirmed:tiktok.confirmed===true,disable_comment:tiktok.disable_comment===true,disable_duet:tiktok.disable_duet===true,disable_stitch:tiktok.disable_stitch===true,brand_content_toggle:tiktok.brand_content_toggle===true,brand_organic_toggle:tiktok.brand_organic_toggle===true,is_aigc:tiktok.is_aigc===true}:undefined,attempts:0,detail:v.auto_error|| (state==='manual_ready'?'게시용 초안을 준비했습니다. 편집기에서 등록을 마치세요.':state==='awaiting_confirmation'?'TikTok 영상·공개 범위·업로드 동의를 확인하세요.':'저장된 설정으로 게시를 기다립니다.')}
        // Durable pointer first: if the subsequent insert fails cron can retire this dangling pointer safely.
        if(state==='queued')await this.pointer(owner,id)
        const saved=oldRow?await this.store.cas(oldRow,job):await this.store.insert(key,job)
        if(!saved){const concurrent=await this.store.get(key);if(concurrent)return this.store.unpack(concurrent);socialFail('게시 작업 저장에 실패했습니다.',503)}
        if(state==='queued')await this.pointer(owner,id)
        return job
    }
    private async pointer(owner:string,id:string){const key='air_social_queue_v1:'+socialHash([owner,id]),v={owner,id},row=await this.store.get(key);if(row)await this.store.cas(row,v);else await this.store.insert(key,v)}
    private publicSource(s:SocialSource){return{project_id:s.project_id,asset_id:s.asset_id,sha256:s.sha256,title:s.title,width:s.width,height:s.height,duration:s.duration,size:s.size,video_url:`/api/std/projects/${s.project_id}/assets/file?assetId=${s.asset_id}`}}
    publicJob(v:any){return{id:v.id,channel:v.channel,category:v.settings?.category,state:v.state,revision:v.revision,created_at:v.created_at,due_at:v.due_at,detail:v.detail,workflow_id:v.source.publication_workflow_id,source:this.publicSource(v.source),content:v.content,account:v.account,remote:{post_id:v.remote?.post_id,publish_id:v.remote?.publish_id,permalink:v.remote?.permalink,offset:v.remote?.offset,phase:v.remote?.phase,session_received:!!v.remote?.session_url,resume_status:v.remote?.resume_status,resume_location:v.remote?.resume_location,verified_channel_id:v.remote?.verified_channel_id,verified_privacy:v.remote?.verified_privacy,verified_processing:v.remote?.verified_processing,verified_at:v.remote?.verified_at},package:v.state==='manual_ready'?socialBlogPackage(v.settings,v.source,v.content):null}}
    async cancel(p:Principal,b:any){const owner=this.owner(p),row=await this.job(owner,b.id),v=this.store.unpack(row);if(v.revision!==b.expected_revision)socialFail('게시 상태가 바뀌었습니다. 새로 불러오세요.',409);if(v.lease_until>Date.now()||v.remote?.intent||v.remote?.post_id||v.remote?.publish_id||v.state==='completed')socialFail('이미 플랫폼에 접수된 작업입니다. 결과를 확인하고 해당 플랫폼에서 관리하세요.',409);if(!await this.store.cas(row,{...v,state:'cancelled',revision:v.revision+1,detail:'게시 대기를 취소했습니다.'}))socialFail('게시 상태가 바뀌었습니다.',409);return{state:'cancelled'}}
    private async job(owner:string,id:string){if(!/^[a-f0-9]{64}$/.test(id||''))socialFail('게시 작업을 확인하세요.');const row=await this.store.get(socialKey(owner,'jobs',id));if(!row)socialFail('내 게시 작업을 찾지 못했습니다.',404);return row}
    async process(p:Principal,b:any){return this.run(p,b.id,false,b.reconcile_now===true)}
    async drain(p:Principal,id:string){return this.run(p,id,true)}
    private async run(p:Principal,id:string,continuous:boolean,reconcile=false){
        const owner=this.owner(p),job=this.store.unpack(await this.job(owner,id)),key=socialKey(owner,'locks',socialHash([job.channel,job.account?.id])),before=await this.store.get(key),token=randomBytes(16).toString('hex')
        if(before&&this.store.unpack(before).until>Date.now())return{busy:true}
        const locked=before?await this.store.cas(before,{token,until:Date.now()+300000}):await this.store.insert(key,{token,until:Date.now()+300000});if(!locked)return{busy:true}
        const deadline=Date.now()+150000;let result:any
        try{for(let n=0;n<(continuous?40:1)&&Date.now()<deadline;n++){
            result=await this.processStep(p,{id,reconcile_now:reconcile});reconcile=false
            if(result.busy||!result.job||stopped.includes(result.job.state))break
            const fresh=this.store.unpack(await this.job(owner,id))
            if(fresh.lease_until>Date.now()||fresh.due_at>Date.now())break
            const delay=Number(fresh.next_tick_at||0)-Date.now()
            if(delay>0){if(!continuous||fresh.channel!=='youtube'||fresh.state!=='processing'||fresh.attempts||!fresh.remote?.post_id||delay>30000||Date.now()+delay+15000>deadline)break;await new Promise(resolve=>setTimeout(resolve,Math.max(1,delay)))}
        }return result||{busy:true}}finally{const row=await this.store.get(key);if(row&&this.store.unpack(row).token===token)await this.store.cas(row,{token:null,until:0})}
    }
    private async processStep(p:Principal,b:any){const owner=this.owner(p);let row=await this.job(owner,b.id),v=this.store.unpack(row)
        const reconcile=b.reconcile_now===true&&!!(v.remote?.post_id||v.remote?.publish_id||v.remote?.session_url||v.remote?.container_id)&&Date.now()-Number(v.last_tick_at||0)>=30000
        if(stopped.includes(v.state)){await this.notify(owner,v);return{job:this.publicJob(v)}}
        if(v.due_at>Date.now()||v.next_tick_at>Date.now()&&!reconcile||v.lease_until>Date.now())return{job:this.publicJob(v)}
        const lease=randomBytes(16).toString('hex'),locked=await this.store.cas(row,{...v,lease,lease_until:Date.now()+300000,last_tick_at:Date.now(),revision:v.revision+1});if(!locked)return{busy:true};row=locked;v=this.store.unpack(row)
        const save=async(remote:SocialRemote,state:string,detail?:string)=>{const next={...v,remote,state,detail:detail||remote.detail||({uploading:'플랫폼에 영상 전달 중',processing:'플랫폼의 동영상 처리 상태 확인 중',publishing:'플랫폼 게시 결과 확인 중',completed:'플랫폼 게시 결과를 확인했습니다.'} as any)[state]||v.detail,revision:v.revision+1};const saved=await this.store.cas(row,next);if(!saved)socialFail('게시 작업 버전이 변경됐습니다.',409);row=saved;v=next}
        try{
            const sent=!!(v.remote.intent||v.remote.container_id||v.remote.publish_id||v.remote.session_url||v.remote.post_id)
            if(v.opsId&&!sent){
                const {shoppingTransferAllowed}=await import('./shoppingOpsGuard')
                if(!await shoppingTransferAllowed(this.store,owner,v))socialFail('쇼핑쇼츠 승인·재고·예약 시간이 바뀌어 전송을 중지했습니다.',409)
            }
            if(!sent&&v.automatic&&await this.automaticBlocked(owner,v.source,v.created_at)){
                v={...v,state:'cancelled',revision:v.revision+1,lease_until:0,lease:null,detail:'영상별 선택 게시로 자동 전송을 취소했습니다.'}
                await this.store.cas(row,v)
                return{job:this.publicJob(v)}
            }
            const settings=await this.settings(owner,v.channel,v.slot)
            if(!sent&&(!settings.settings.enabled||settings.revision!==v.settings_revision))socialFail('채널 설정이 바뀌어 대기 작업을 중지했습니다. 새 설정으로 미리보기를 확인하세요.',409)
            const a=await this.oauth.access(owner,v.channel,undefined,v.slot),app=await this.oauth.app(owner,v.channel)
            if(a.id!==v.account.id||a.revision!==v.account.revision)socialFail('게시 계정이 바뀌어 작업을 중지했습니다.',409)
            const identity=await this.oauth.identity(v.channel,a.access_token);if(identity.id!==a.id)socialFail('게시 계정 확인에 실패했습니다.',409)
            // Already accepted posts must be reconciled even if a newer final video is selected.
            if(v.daily_day&&!v.remote.post_id&&!v.remote.intent&&v.remote.phase!=='readback'){
                const current=await this.source.resolve(owner,v.source.project_id)
                if(current.asset_id!==v.source.asset_id||current.sha256!==v.source.sha256||
                    current.generation!==v.source.generation||current.path!==v.source.path||current.bucket!==v.source.bucket||
                    current.travel_channel||current.publication_workflow_id||current.auto_publish_disabled||
                    await this.automaticBlocked(owner,v.source,v.created_at))
                    socialFail('최종 영상 또는 자동 게시 범위가 변경되었습니다.',409)
            }
            if(!sent){
                if(!v.daily_day)await this.source.verify(owner,v.source)
                await this.source.bytes(v.source)
            }
            if(!v.media_url&&v.channel!=='youtube'&&!(v.channel==='threads'&&v.settings.threads_text_only)){const url=await this.source.capability(owner,v.id,v.source,socialOrigin());const next={...v,media_url:url};const saved=await this.store.cas(row,next);if(!saved)socialFail('미디어 전달 상태가 변경됐습니다.',409);row=saved;v=next}
            const previous=socialHash(v.remote||{}),hadPost=!!v.remote?.post_id
            let allowed=!sent||await this.source.transmissionAllowed(owner,v.source.project_id)
            if(v.opsId&&sent&&!v.remote.post_id){
                const {shoppingTransferAllowed}=await import('./shoppingOpsGuard')
                allowed=allowed&&await shoppingTransferAllowed(this.store,owner,v)
            }
            if(v.source.publication_workflow_id){const r=await this.store.get(socialKey(owner,'commercereleases',v.source.publication_workflow_id)),release=r?this.store.unpack(r):null;allowed=allowed&&!!release&&!release.revoked&&release.asset_id===v.source.asset_id&&release.sha256===v.source.sha256}
            await this.transport.step({...v,read_only:!allowed||!settings.settings.enabled||settings.revision!==v.settings_revision} as SocialPost,a,app,v.media_url||'',save,(s,e)=>this.source.range(v.source,s,e))
            const advancing=v.channel==='youtube'&&previous!==socialHash(v.remote||{})&&(v.state==='uploading'||!hadPost&&!!v.remote?.post_id)
            v={...v,lease_until:0,lease:null,next_tick_at:advancing?0:Date.now()+30000,attempts:0};await this.store.cas(row,v)
        }catch(e:any){const remote=v.remote||{},uncertain=e instanceof SocialRemoteError&&e.uncertain,accepted=!!(remote.post_id||remote.publish_id||remote.session_url||remote.container_id),attempts=(v.attempts||0)+1
            const recoverable=e instanceof SocialRemoteError&&(uncertain||e.code.endsWith('_429')||e.code==='provider_connection'),state=uncertain?'needs_reconcile':recoverable&&(accepted||v.daily_day&&!remote.intent)&&attempts<8?'processing':'failed'
            const rejected=e instanceof SocialRemoteError&&!e.uncertain&&!accepted
            v={...v,remote:rejected?{}:remote,state,lease_until:0,lease:null,revision:v.revision+1,attempts,next_tick_at:Date.now()+Math.min(3600000,60000*2**Math.min(6,attempts)),detail:e instanceof SocialRemoteError?`${e.message} (${e.code})${uncertain?' 기존 접수 결과부터 조회하며 다시 등록하지 않습니다.':''}`:e.name==='SocialError'?e.message:'게시 작업을 처리하지 못했습니다. 계정 연결과 최종 파일을 확인하세요.'}
            await this.store.cas(row,v)
        }
        await this.notify(owner,v)
        return{job:this.publicJob(v)}
    }
    // Each daily channel has its own ordered cursor. Atomically reserve the day and
    // exact payload together. A crash between reservation and enqueue replays only that job.
    private async daily(owner:string,config:any,now:number){
        const settings:SocialSettings=config.settings,channel=settings.channel as SocialProvider
        const {day,at}=metaSlotToday(settings.daily_time!,now)
        if(now<at||Date.parse(config.enabled_since)>=at)return
        const key=socialKey(owner,'daily',channel),row=await this.store.get(key)
        const previous=row?this.store.unpack(row):null
        const commit=(value:any)=>row?this.store.cas(row,value):this.store.insert(key,value)
        const deliver=async(reservation:SocialRow)=>{
            const {pending,...progress}=this.store.unpack(reservation)
            if(pending.settings_revision===config.revision){
                // Never start a new remote job for a missed past day.
                if(pending.daily_day!==day&&!await this.store.get(socialKey(owner,'jobs',
                    socialHash([channel,pending.account.id,pending.source.project_id,pending.source.sha256])))){
                    await this.store.cas(reservation,progress)
                    return
                }
                const job=await this.enqueue(owner,pending,pending.auto_error?'failed':'queued')
                if(job.state==='failed')await this.notify(owner,job)
            }
            await this.store.cas(reservation,progress)
        }
        if(previous?.pending){await deliver(row!);return}
        if(previous?.day>=day)return
        // Refresh expiring long-lived tokens even on a day with no new video.
        if(channel!=='facebook'){
            const {account}=await this.oauth.summary(owner,channel)
            if(account?.app_current&&account.id===config.daily_account.id&&account.revision===config.daily_account.revision&&
                account.expires_at>now&&account.expires_at<=now+7*86400000)
                await this.oauth.access(owner,channel).catch(()=>null)
        }
        const sameWindow=previous?.since===config.enabled_since
        let cursor=sameWindow?previous.cursor:{at:config.enabled_since,id:''}
        const runs=await this.source.completed(owner,cursor.at,cursor.id)
        let pending,exhausted=runs.length<10
        for(const run of runs){
            if(Date.parse(run.updated_at)>at){exhausted=true;break}
            cursor={at:run.updated_at,id:run.id}
            if(!Number.isFinite(Date.parse(run.updated_at))||Date.parse(run.updated_at)<=Date.parse(config.enabled_since))continue
            let source:SocialSource
            try{source=await this.source.resolve(owner,run.project_id)}
            catch(e:any){if([400,404,409].includes(e.status))continue;throw e}
            // A newer final must wait for its own completion event.
            if((run.final_asset_id&&run.final_asset_id!==source.asset_id)||
                (run.final_sha256&&run.final_sha256!==source.sha256)||
                source.publication_workflow_id||source.auto_publish_disabled||source.travel_channel||
                await this.automaticBlocked(owner,source,run.updated_at))continue
            const target=config.daily_account
            const jobId=socialHash([channel,target.id,source.project_id,source.sha256])
            if(await this.store.get(socialKey(owner,'jobs',jobId)))continue
            const account=(await this.oauth.summary(owner,channel)).account
            let content,auto_error
            try{
                if(!account?.app_current||account.id!==target.id||account.revision!==target.revision)
                    socialFail('기본 계정을 다시 확인하고 매일 게시 설정을 저장하세요.')
                content=socialContent(settings,source)
            }catch(e:any){auto_error=e.message;content={title:source.title,body:'',caption:''}}
            pending={source,channel,settings,settings_revision:config.revision,content,auto_error,
                account:{...target,name:account&&account.id===target.id?account.name:channel},daily_day:day}
            break
        }
        const saved=await commit({since:config.enabled_since,cursor,day:pending||exhausted?day:previous?.day,pending})
        if(saved&&pending)await deliver(saved)
    }
    async discover(owner:string,cursor:string,cursorId='',now=Date.now()){
        const all=await Promise.all(SOCIAL_CHANNELS.map(c=>this.settings(owner,c.id)))
        const automatic=all.filter(v=>v.settings.enabled&&v.settings.auto_after_render&&v.enabled_since)
        const daily=await Promise.allSettled(automatic.filter(v=>v.settings.daily_time).map(v=>this.daily(owner,v,now)))
        const enabled=automatic.filter(v=>!v.settings.daily_time)
        const finish=(next:{at:string;id:string})=>{
            if(daily.some(r=>r.status==='rejected'))socialFail('매일 게시 대기열을 다시 확인합니다.',503)
            return next
        }
        if(!enabled.length)return finish({at:new Date(now).toISOString(),id:''})
        const runs=await this.source.completed(owner,cursor,cursorId);let next={at:cursor,id:cursorId}
        for(const run of runs){let source:SocialSource
            try{source=await this.source.resolve(owner,run.project_id)}catch(e:any){if(e.status===400||e.status===404){next={at:run.updated_at,id:run.id};continue}throw e}
            if(source.publication_workflow_id||source.auto_publish_disabled||await this.automaticBlocked(owner,source,run.updated_at)){next={at:run.updated_at,id:run.id};continue}
            for(const v of enabled){if(run.updated_at<=v.enabled_since)continue;const mode=SOCIAL_CHANNELS.find(c=>c.id===v.settings.channel)!.mode
                const summary=mode==='manual'?null:await this.oauth.summary(owner,v.settings.channel),account=summary?.account
                if(mode!=='manual'&&(!account||!account.app_current))continue
                const target=source.travel_channel
                if(target&&(v.settings.channel!=='youtube'||v.revision!==target.settings_revision||
                    account?.id!==target.account_id||account?.revision!==target.account_revision))continue
                let content;try{content=socialContent(v.settings,source)}catch(e:any){await this.enqueue(owner,{channel:v.settings.channel,source,settings:v.settings,settings_revision:v.revision,account:account?{id:account.id,revision:account.revision,name:account.name}:null,content:{title:source.title,body:'',caption:''},auto_error:e.message},'failed');continue}
                await this.enqueue(owner,{channel:v.settings.channel,source,content,settings:v.settings,settings_revision:v.revision,account:account?{id:account.id,revision:account.revision,name:account.name}:null},mode==='manual'?'manual_ready':mode==='confirmation'?'awaiting_confirmation':'queued')
            }next={at:run.updated_at,id:run.id}
        }
        return finish(next)
    }
    async cleanup(owner:string){for(const kind of ['previews','batches','oauth','media']){const rows=await this.store.list(socialKey(owner,kind,''),5);for(const row of rows){const v=this.store.unpack(row);if(v.expires&&v.expires<Date.now()-86400000)await this.store.remove(row)}}}
}
const unreadableWatches=new Map<string,{revision:string;until:number}>()
export async function processSocialPublishingQueue(service=new SocialPublishingService(),selection?:{pointers:SocialRow[];watches?:SocialRow[]}){
    const processed:any[]=[],pointers=selection?.pointers??await service.store.list('air_social_queue_v1:',3)
    await Promise.allSettled(pointers.map(async pointer=>{try{const v=service.store.unpack(pointer),row=await service.store.get(socialKey(v.owner,'jobs',v.id));if(!row){if(Date.now()-Date.parse(pointer.updated_at)>300000)await service.store.remove(pointer);return}const result=await service.drain({owner:v.owner},v.id);processed.push({id:v.id,state:result.job?.state||'busy'});if(result.job&&stopped.includes(result.job.state))await service.store.remove(pointer);else await service.store.cas(pointer,v)}catch{processed.push({state:'retry'})}}))
    // Bounded owner cursor, no project payload expansion and no retroactive publication.
    const watches=selection?.watches??await service.store.list('air_social_watch_v1:',2)
    for(const watch of watches){
        const blocked=unreadableWatches.get(watch.key)
        if(blocked?.revision===watch.updated_at&&blocked.until>Date.now()){processed.push({state:'credential_recovery_required'});continue}
        let v:any
        try{v=service.store.unpack(watch)}catch{
            // Preserve unreadable originals. One owner's old envelope must not starve other owners.
            if(unreadableWatches.size>=100)unreadableWatches.delete(unreadableWatches.keys().next().value!)
            unreadableWatches.set(watch.key,{revision:watch.updated_at,until:Date.now()+900000})
            console.warn('[social-watch] credential_read_failed')
            processed.push({state:'credential_recovery_required'});continue
        }
        unreadableWatches.delete(watch.key)
        if(Number(v.retry_after||0)>Date.now())continue
        try{const cursor=await service.discover(v.owner,v.cursor,v.cursor_id||'');await service.cleanup(v.owner);await service.store.cas(watch,{...v,cursor:cursor.at,cursor_id:cursor.id,last_error:null,retries:0,retry_after:0});processed.push({state:'discovered'})}
        catch{const retries=Math.min(6,Number(v.retries||0)+1);await service.store.cas(watch,{...v,retries,retry_after:Date.now()+Math.min(3600000,60000*2**retries),last_error:'완성 쇼츠 조회를 다시 시도합니다.'});processed.push({state:'discovery_retry'})}
        break
    }
    return{processed}
}

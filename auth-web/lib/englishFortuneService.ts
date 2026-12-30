import {DailyFortuneService,type FortuneJob} from './dailyFortuneService'
import {socialKey} from './socialPublishingStore'
import {SocialError} from './socialPublishing'
import {fortuneHash,localFortuneDate,type FortuneContent} from './dailyFortune'
import {englishDefaults,type EnglishEdition} from './englishFortuneContract'
import {englishContent,type EnglishContent} from './englishFortune'
import {EnglishFortuneStore} from './englishFortuneStore'
import {EnglishFortuneOAuth} from './englishFortuneOAuth'
import {EnglishFortuneMedia} from './englishFortuneMedia'
import {scriptureRetirementKey} from './dailyScriptureContract'

export class EnglishFortuneService extends DailyFortuneService{
    constructor(public readonly edition:EnglishEdition,deps:{store?:any;oauth?:any;media?:any;transport?:any;now?:()=>number}={}){
        const store=deps.store||new EnglishFortuneStore(edition)
        super(store,deps.oauth||new EnglishFortuneOAuth(store),deps.media||new EnglishFortuneMedia(),deps.transport,deps.now)
    }
    async retired(owner:string){const row=await this.store.get(scriptureRetirementKey(fortuneHash(owner)));if(!row)return false;const v=JSON.parse(row.value);if(v.contract!=='english_retirement/v1'||v.owner_hash!==fortuneHash(owner)||v.retired!==true)throw new SocialError('영어 콘텐츠 전환 상태를 확인하세요.',409);return true}
    async profile(owner:string){const row=await this.store.get(socialKey(owner,'fortunesettings')),profile=row?this.store.unpack(row):{revision:0,settings:englishDefaults(this.edition),enabled_since:0,accounts:{}};return await this.retired(owner)?{...profile,settings:{...profile.settings,enabled:false,channels:[]}}:profile}
    async fence(v:FortuneJob,channel?:any){if(await this.retired(v.owner))throw new SocialError('사용자 요청으로 타로·별자리 제작과 게시를 중지했습니다.',409);return super.fence(v,channel)}
    buildContent(day:string,owner:string,previous:string[]){return englishContent(this.edition,day,fortuneHash(owner),previous) as unknown as FortuneContent}
    publicationTitle(v:FortuneJob){return `${v.day} ${this.edition==='tarot_en'?'Daily Tarot | Pick a Card':'Daily Horoscope | All 12 Zodiac Signs'}`}
    immediateAuthorized(v:FortuneJob){return super.immediateAuthorized(v)||v.kind==='public_now'&&!!v.source_job_id&&v.settings.privacy==='public'&&v.settings.channels.length===1&&v.settings.channels[0]==='youtube'}
    publicJob(v:FortuneJob){const job=super.publicJob(v),root=`/api/std/daily-english-fortune/file?edition=${this.edition}&id=${v.id}`;return{...job,edition:this.edition,...(v.files?{image_url:root+'&kind=image',video_url:root+'&kind=video'}:{})}}
    async state(p:{owner:string;external?:boolean}){const owner=this.owner(p),state=await super.state(p),pending=await this.store.list(socialKey(owner,'oauth',''),3,true),receipt=await this.store.get(socialKey(owner,'english_oauth_result'));return{...state,retired:await this.retired(owner),edition:this.edition,language:'en',channels:state.channels.filter(c=>c.id==='youtube'),oauth_result:receipt?this.store.unpack(receipt):null,oauth_requests:pending.map(row=>{const v=this.store.unpack(row);return{requested_at:new Date(v.expires-600000).toISOString(),expires_at:new Date(v.expires).toISOString(),expired:v.expires<this.now(),used:v.used,expected_handle:v.expected_handle}})}}
    async publishNow(p:{owner:string;external?:boolean},body:any){
        const owner=this.owner(p),profile=await this.profile(owner),{v:preview}=await this.job(owner,body.id)
        if(await this.retired(owner))throw new SocialError('타로·별자리 게시가 중지됐습니다.',409)
        if(body.confirmed!==true||body.privacy!=='public'||profile.revision!==body.expected_profile_revision||preview.kind!=='preview'||preview.state!=='preview_ready'||!preview.files||preview.revision!==body.expected_revision||preview.day!==localFortuneDate(this.now(),preview.settings.timezone).day)throw new SocialError('오늘의 완성된 미리보기와 지금 공개 업로드를 확인하세요.',409)
        const a=await this.oauth.access(owner,'youtube'),identity=await this.oauth.identity('youtube',a.access_token)
        if(!body.expected_channel_id||!body.expected_handle||identity.id!==body.expected_channel_id||identity.id!==a.id||identity.username.toLowerCase()!==String(body.expected_handle).toLowerCase()||identity.username.toLowerCase()!=='@ksocks-d3z'||a.revision!==body.expected_account_revision||a.app_revision!==body.expected_app_revision)throw new SocialError('공개 업로드 대상 채널 ID·핸들·연결 버전을 다시 확인하세요.',409)
        await this.media.verify(owner,preview.id,preview.files.video)
        // Share the daily publication identity: today's immediate post also
        // satisfies today's later schedule instead of posting the same edition twice.
        const id=fortuneHash([owner,this.edition,preview.day,'scheduled','daily']),key=this.jobKey(owner,id),old=await this.store.get(key)
        if(old){const previous:FortuneJob=this.store.unpack(old);if(previous.accounts.youtube?.id!==a.id||previous.kind!=='public_now')throw new SocialError('오늘의 기존 예약·게시 이력을 먼저 확인하세요. 중복 업로드하지 않았습니다.',409);return{job:this.publicJob(previous)}}
        const v:FortuneJob={...preview,id,kind:'public_now',source_job_id:preview.id,profile_revision:profile.revision,settings:{...preview.settings,channels:['youtube'],privacy:'public'},accounts:{youtube:{id:a.id,revision:a.revision,app_revision:a.app_revision}},due:this.now(),revision:1,state:'queued',created_at:new Date(this.now()).toISOString(),detail:'확인한 영어 운세 영상 지금 공개 업로드',posts:{youtube:{state:'queued',remote:{},attempts:0}},lease:null,lease_until:0,next_tick:0,attempts:0}
        await this.queue(owner,id);await this.store.insert(key,v);return{job:this.publicJob((await this.job(owner,id)).v)}
    }
    async configure(p:{owner:string;external?:boolean},body:any){
        const owner=this.owner(p),settings=body.settings
        if((settings?.enabled||settings?.channels?.length)&&await this.retired(owner))throw new SocialError('타로·별자리 대신 영어 말씀 자동 게시로 전환됐습니다.',409)
        if(settings?.channels?.some((c:string)=>c!=='youtube')||settings?.duration!==30||/[^\x20-\x7e\n]/.test(settings?.caption||''))throw new SocialError('영어 운세는 영어 문구·30초·유튜브 전용입니다.')
        if(settings.channels.includes('youtube')){
            const a=await this.oauth.access(owner,'youtube'),identity=await this.oauth.identity('youtube',a.access_token)
            if(!body.expected_channel_id||!body.expected_handle||identity.id!==body.expected_channel_id||identity.username.toLowerCase()!==String(body.expected_handle).toLowerCase()||a.id!==identity.id||a.revision!==body.expected_account_revision)throw new SocialError('영어 운세 게시 채널 ID·핸들·연결 버전을 다시 확인하세요.',409)
        }
        return super.configure(p,body)
    }
    async ensure(owner:string,profile:any,day:string,due:number,kind:'preview'|'scheduled'){
        if(await this.retired(owner))throw new SocialError('타로·별자리 제작이 중지됐습니다.',409)
        const id=fortuneHash([owner,this.edition,day,kind,kind==='preview'?profile.revision:'daily']),key=this.jobKey(owner,id),old=await this.store.get(key)
        if(old){const v:FortuneJob=this.store.unpack(old);if(!['preview_ready','ready','completed','cancelled','failed','attention','expired'].includes(v.state))await this.queue(owner,id);return v}
        const job:FortuneJob={id,owner,day,kind,due,profile_revision:profile.revision,settings:profile.settings,accounts:profile.accounts,revision:1,state:'queued',created_at:new Date(this.now()).toISOString(),detail:'영어 운세 이미지·영상 제작 대기',posts:kind==='scheduled'?Object.fromEntries(profile.settings.channels.map((c:string)=>[c,{state:'queued',remote:{},attempts:0}])):{},attempts:0}
        await this.queue(owner,id);const saved=await this.store.insert(key,job);return saved?job:(await this.job(owner,id)).v
    }
    async file(p:{owner:string;external?:boolean},id:string,kind:string){const file=await super.file(p,id,kind),{v}=await this.job(this.owner(p),id);return{...file,name:`${this.edition}-${v.day}.${kind==='image'?'png':'mp4'}`}}
}

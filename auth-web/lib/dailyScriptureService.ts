import {DailyFortuneService,type FortuneJob} from './dailyFortuneService'
import {DailyScriptureStore} from './dailyScriptureStore'
import {DailyScriptureMedia} from './dailyScriptureMedia'
import {EnglishFortuneOAuth} from './englishFortuneOAuth'
import {scriptureDefaults,SCRIPTURE_CHANNEL} from './dailyScriptureContract'
import {scriptureContent} from './dailyScriptureContent'
import {fortuneHash,type FortuneContent} from './dailyFortune'
import {socialKey} from './socialPublishingStore'
import {SocialError} from './socialPublishing'
export class DailyScriptureService extends DailyFortuneService{
    constructor(deps:{store?:any;oauth?:any;media?:any;transport?:any;now?:()=>number}={}){const store=deps.store||new DailyScriptureStore();super(store,deps.oauth||new EnglishFortuneOAuth(store),deps.media||new DailyScriptureMedia(),deps.transport,deps.now)}
    async profile(owner:string){const row=await this.store.get(socialKey(owner,'fortunesettings'));return row?this.store.unpack(row):{revision:0,settings:scriptureDefaults(),enabled_since:0,accounts:{}}}
    buildContent(day:string,owner:string,previous:string[]){return scriptureContent(day,fortuneHash(owner),previous) as unknown as FortuneContent}
    publicationTitle(v:FortuneJob){return `${v.day} ${v.content?.cards[0]?.sign||'Psalms & Proverbs'} | Daily Scripture`}
    publicationCaption(v:FortuneJob){const verse=v.content?.cards[0];return `${verse?.sign} (World English Bible)\n\n${verse?.text}\n\n${v.settings.caption.replaceAll('{date}',v.day)}\nhttps://ebible.org/engwebp/`}
    publicJob(v:FortuneJob){const job=super.publicJob(v),root=`/api/std/daily-scripture/file?id=${v.id}`;return{...job,edition:'scripture_en',...(v.files?{image_url:root+'&kind=image',video_url:root+'&kind=video'}:{})}}
    async state(p:{owner:string;external?:boolean}){const state=await super.state(p);return{...state,language:'en',translation:'World English Bible Updated',edition:'scripture_en',channels:state.channels.filter(c=>c.id==='youtube')}}
    async configure(p:{owner:string;external?:boolean},body:any){
        const owner=this.owner(p),s=body.settings
        if(!s||!Array.isArray(s.channels)||s.time!=='20:00'||s.timezone!=='Asia/Seoul'||s.duration!==30||s.music!=='gentle'||s.music_volume!==.18||s.privacy!=='public'||s.channels.some((v:string)=>v!=='youtube')||s.enabled&&s.channels.length!==1)throw new SocialError('말씀 예약은 매일 20:00 한국 시간·30초·잔잔한 찬양풍 연주·유튜브 공개입니다.')
        if(s.channels.includes('youtube')){const a=await this.oauth.access(owner,'youtube'),i=await this.oauth.identity('youtube',a.access_token);if(i.id!==SCRIPTURE_CHANNEL.id||i.username.toLowerCase()!==SCRIPTURE_CHANNEL.handle||a.id!==i.id||body.expected_channel_id!==i.id||body.expected_handle?.toLowerCase()!==i.username.toLowerCase()||body.expected_account_revision!==a.revision)throw new SocialError('말씀을 게시할 ksocks 채널 ID·핸들·연결 버전을 확인하세요.',409)}
        return super.configure(p,body)
    }
    async ensure(owner:string,profile:any,day:string,due:number,kind:'preview'|'scheduled'){
        const id=fortuneHash([owner,'scripture_en',day,kind,kind==='preview'?profile.revision:'daily']),key=this.jobKey(owner,id),old=await this.store.get(key)
        if(old){const v:FortuneJob=this.store.unpack(old);if(!['preview_ready','ready','completed','cancelled','failed','attention','expired'].includes(v.state))await this.queue(owner,id);return v}
        const v:FortuneJob={id,owner,day,kind,due,profile_revision:profile.revision,settings:profile.settings,accounts:profile.accounts,revision:1,state:'queued',created_at:new Date(this.now()).toISOString(),detail:'영어 말씀·찬양풍 배경음 영상 제작 대기',posts:kind==='scheduled'?Object.fromEntries(profile.settings.channels.map((c:string)=>[c,{state:'queued',remote:{},attempts:0}])):{},attempts:0}
        await this.queue(owner,id);await this.store.insert(key,v);return(await this.job(owner,id)).v
    }
    async file(p:{owner:string;external?:boolean},id:string,kind:string){const f=await super.file(p,id,kind),{v}=await this.job(this.owner(p),id);return{...f,name:`daily-scripture-${v.day}.${kind==='image'?'png':'mp4'}`}}
}

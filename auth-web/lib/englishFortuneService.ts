import {DailyFortuneService,type FortuneJob} from './dailyFortuneService'
import {socialKey} from './socialPublishingStore'
import {SocialError} from './socialPublishing'
import {fortuneHash,type FortuneContent} from './dailyFortune'
import {englishDefaults,type EnglishEdition} from './englishFortuneContract'
import {englishContent,type EnglishContent} from './englishFortune'
import {EnglishFortuneStore} from './englishFortuneStore'
import {EnglishFortuneOAuth} from './englishFortuneOAuth'
import {EnglishFortuneMedia} from './englishFortuneMedia'

export class EnglishFortuneService extends DailyFortuneService{
    constructor(public readonly edition:EnglishEdition,deps:{store?:any;oauth?:any;media?:any;transport?:any;now?:()=>number}={}){
        const store=deps.store||new EnglishFortuneStore(edition)
        super(store,deps.oauth||new EnglishFortuneOAuth(store),deps.media||new EnglishFortuneMedia(),deps.transport,deps.now)
    }
    async profile(owner:string){const row=await this.store.get(socialKey(owner,'fortunesettings'));return row?this.store.unpack(row):{revision:0,settings:englishDefaults(this.edition),enabled_since:0,accounts:{}}}
    buildContent(day:string,owner:string,previous:string[]){return englishContent(this.edition,day,fortuneHash(owner),previous) as unknown as FortuneContent}
    publicationTitle(v:FortuneJob){return `${v.day} ${this.edition==='tarot_en'?'Daily Tarot | Pick a Card':'Daily Horoscope | All 12 Zodiac Signs'}`}
    publicJob(v:FortuneJob){const job=super.publicJob(v),root=`/api/std/daily-english-fortune/file?edition=${this.edition}&id=${v.id}`;return{...job,edition:this.edition,...(v.files?{image_url:root+'&kind=image',video_url:root+'&kind=video'}:{})}}
    async state(p:{owner:string;external?:boolean}){const state=await super.state(p);return{...state,edition:this.edition,language:'en',channels:state.channels.filter(c=>c.id==='youtube')}}
    async configure(p:{owner:string;external?:boolean},body:any){
        const owner=this.owner(p),settings=body.settings
        if(settings?.channels?.some((c:string)=>c!=='youtube')||settings?.duration!==30||/[^\x20-\x7e\n]/.test(settings?.caption||''))throw new SocialError('영어 운세는 영어 문구·30초·유튜브 전용입니다.')
        if(settings.channels.includes('youtube')){
            const a=await this.oauth.access(owner,'youtube'),identity=await this.oauth.identity('youtube',a.access_token)
            if(!body.expected_channel_id||!body.expected_handle||identity.id!==body.expected_channel_id||identity.username.toLowerCase()!==String(body.expected_handle).toLowerCase()||a.id!==identity.id||a.revision!==body.expected_account_revision)throw new SocialError('영어 운세 게시 채널 ID·핸들·연결 버전을 다시 확인하세요.',409)
        }
        return super.configure(p,body)
    }
    async ensure(owner:string,profile:any,day:string,due:number,kind:'preview'|'scheduled'){
        const id=fortuneHash([owner,this.edition,day,kind,kind==='preview'?profile.revision:'daily']),key=this.jobKey(owner,id),old=await this.store.get(key)
        if(old){const v:FortuneJob=this.store.unpack(old);if(!['preview_ready','ready','completed','cancelled','failed','attention','expired'].includes(v.state))await this.queue(owner,id);return v}
        const job:FortuneJob={id,owner,day,kind,due,profile_revision:profile.revision,settings:profile.settings,accounts:profile.accounts,revision:1,state:'queued',created_at:new Date(this.now()).toISOString(),detail:'영어 운세 이미지·영상 제작 대기',posts:kind==='scheduled'?Object.fromEntries(profile.settings.channels.map((c:string)=>[c,{state:'queued',remote:{},attempts:0}])):{},attempts:0}
        await this.queue(owner,id);const saved=await this.store.insert(key,job);return saved?job:(await this.job(owner,id)).v
    }
    async file(p:{owner:string;external?:boolean},id:string,kind:string){const file=await super.file(p,id,kind),{v}=await this.job(this.owner(p),id);return{...file,name:`${this.edition}-${v.day}.${kind==='image'?'png':'mp4'}`}}
}

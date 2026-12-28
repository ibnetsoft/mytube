import {creativeBrief,ids,reportKey,type Series} from './channelPerformance'
import {SocialOAuth} from './socialPublishingOAuth'
import {SocialStore} from './socialPublishingStore'
import {SocialTransport,type SocialRemote} from './socialPublishingTransport'
import {socialDefaults,type SocialSettings,type SocialSource} from './socialPublishing'
import {readGcsPublicationRange} from './gcsStorage'
import {enqueueSeriesDay} from './webSeriesQueue'
import {dailySlot,koreanDay} from './dailySeriesRun'
import {scheduleKey,decode,encode,dueAt,insert,replace,getRow,dueRows,nextStart,reserved,oldClaimKey,digest,idle,cfgPrefix,jobPrefix, type Row,type Schedule} from './webSeriesStore'
import {outline,makePart,assemble,type Part,type Outline} from './webSeriesMedia'

type Job={schedule:Schedule;day:string;phase:string;publishAt:string|null;attempts:number;detail:string;plan?:Outline;parts:Part[];file?:Awaited<ReturnType<typeof assemble>>;sealed?:string;video?:string}
const after=(ms:number)=>new Date(Date.now()+ms).toISOString()
const paused=['완료','중지','확인 필요']
async function fence(key:string,job:string){
    const value=JSON.stringify({phase:'web',attempt:job})
    return !!await insert(key,value)||(await getRow(key))?.value===value
}
export async function dispatch(row:Row,now:Date){
    const s=decode<Schedule>(row)
    if(!s.enabled||dueAt(row)>now.toISOString())return
    const day=koreanDay(now),slot=dailySlot(s,day)
    if(+slot.start<=+now)await enqueueSeriesDay(s,now)
    // Insert first. Concurrent ticks and a crash before advancing share the same day key.
    await replace(row,encode(nextStart(s.production,now),s))
}
class Disabled extends Error {}
async function active(s:Schedule){
    const row=await getRow(scheduleKey(s)),cfg=row&&decode<Schedule>(row)
    if(!cfg?.enabled||cfg.revision!==s.revision||await reserved(s))throw new Disabled('예약이 변경되거나 중지되었습니다.')
}
export async function runJob(initial:Row){
    if(dueAt(initial)>new Date().toISOString())return
    const j=decode<Job>(initial),s=j.schedule,key=initial.key
    let row=await replace(initial,encode(after(360000),j))
    if(!row)return
    async function save(at:string){
        const next=await replace(row!,encode(at,j))
        if(!next)throw Error('실행 권한이 변경되었습니다.')
        row=next
    }
    const store=new SocialStore()
    let remote:SocialRemote=j.sealed?store.unpack({key,value:j.sealed,updated_at:row.updated_at}):{}
    try{
        await active(s)
        if(j.publishAt && Date.parse(j.publishAt)<=Date.now()&&!remote.session_url&&!remote.intent&&!remote.post_id)throw new Disabled('공개 시각이 지나 이번 회차를 중지했습니다.')
        if(j.phase==='대기'){
            const personal=await oldClaimKey(s,j.day)
            if(personal&&!await fence(personal,key))throw new Disabled('기존 제작 채팅이 이미 이 회차를 시작했습니다.')
            if(!await fence('air_webvideo_channel_day_v1:'+digest(JSON.stringify([s.channel,s.id,j.day])),key))throw new Disabled('이 채널의 같은 카테고리 회차가 이미 있습니다.')
            const a=await new SocialOAuth().access(s.owner,'youtube')
            if(a.id!==s.channel||a.revision!==s.binding||a.app_revision!==s.appRevision)throw new Disabled('유튜브 연결이 변경되었습니다. 예약에서 채널을 다시 선택하세요.')
            if(ids.includes(s.series as Series)&&creativeBrief(s.series as Series,s.channel)){
                const report=await getRow(reportKey(s.channel)).then(r=>r?JSON.parse(r.value):undefined).catch(()=>undefined)
                // Freeze once with this job. A later collection must not rewrite in-flight shots.
                s.brief+='\n'+creativeBrief(s.series as Series,s.channel,report)
            }
            j.plan=await outline(s,j.day)
            j.phase='장면 제작'
        }else if(j.phase==='장면 제작'){
            j.parts.push(await makePart(s,j.day,j.plan!,j.parts.length))
            if(j.parts.length===j.plan!.shots.length)j.phase='최종 편집'
        }else if(j.phase==='최종 편집'){
            j.file=await assemble(s,j.day,j.parts,j.plan?.workTitle)
            if(j.file.dialogueSource && !j.plan!.sources.includes(j.file.dialogueSource))j.plan!.sources.push(j.file.dialogueSource)
            j.phase='업로드'
        }else if(j.phase==='업로드'){
            const auth=new SocialOAuth(store),a=await auth.access(s.owner,'youtube'),app=await auth.app(s.owner,'youtube')
            if(a.id!==s.channel||a.revision!==s.binding||a.app_revision!==s.appRevision)throw new Disabled('승인된 게시 채널이 변경되었습니다.')
            const f=j.file!,transport=new SocialTransport()
            const source:SocialSource={...f,asset_id:key,project_id:key,sha256:'',title:j.plan!.title,product_name:'',product_url:'',images:[],width:s.format==='shorts'?720:1280,height:s.format==='shorts'?1280:720,duration:f.duration??j.parts.reduce((n,p)=>n+p.seconds,0)}
            const settings:SocialSettings={...socialDefaults('youtube'),privacy:j.publishAt?'private':'public'}
            const content={title:j.plan!.title,body:[j.plan!.description,...j.plan!.sources].join('\n').slice(0,4800),caption:''}
            const until=Date.now()+75000
            do{
                await active(s)
                await transport.step({channel:'youtube',settings,source,content,remote,publishAt:j.publishAt||undefined},a,app,'',async(r,state)=>{
                    if(r.intent)await active(s)
                    remote=r;j.sealed=store.pack(key,r)
                    if(r.post_id)j.video=r.post_id
                    if(state==='completed'){j.phase='완료';j.detail='유튜브 처리 및 공개 설정 확인'+(s.series==='screen-review'&&s.dialogue?(f.dialogueCount?' · 실제 대사 '+f.dialogueCount+'곳':' · 사용 가능한 대사 없어 해설만 사용'):'')}
                    await save(after(360000))
                },(start,end)=>readGcsPublicationRange({bucket:f.bucket,objectPath:f.path,generation:f.generation,start,end}))
                if(remote.post_id)break
            }while(Date.now()<until)
        }
        j.attempts=0
        if(j.phase!=='완료')j.detail=''
        await save(paused.includes(j.phase)?idle:after(1000))
    }catch(e){
        const message=e instanceof Error?e.message:'제작 상태 확인 필요'
        j.detail=message.slice(0,200)
        j.attempts++
        if(e instanceof Disabled){j.phase=remote.intent||remote.session_url||remote.post_id?'확인 필요':'중지'}
        else if(j.attempts>=5 || (remote.intent&&!remote.session_url&&!remote.post_id))j.phase='확인 필요'
        await save(paused.includes(j.phase)?idle:after(Math.min(3600000,60000*2**(j.attempts-1))))
    }
}
export async function tick(now=new Date()){
    const schedules=await dueRows(cfgPrefix,now,24)
    await Promise.all(schedules.map(row=>dispatch(row,now)))
    const jobs=await dueRows(jobPrefix,new Date(),3)
    const results=await Promise.allSettled(jobs.map(runJob))
    return {scheduled:schedules.length,jobs:jobs.length,errors:results.filter(r=>r.status==='rejected').length}
}

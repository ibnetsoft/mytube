import {subtitleDialogueSpeakerName} from './stdDialogueSceneIndex'
/** Shared, fixed-clock video-toon model. Library files are immutable project assets. */
export const VIDEO_TOON = 'video_toon/v1'
export const VIDEO_TOON_REVIEW = 'video_toon_actual_sources/v4'
export const VIDEO_TOON_ACTING = 'video_toon/v2'
export const TOON_ROLES = ['background','pose','mouth_closed','mouth_half','mouth_open','blink','part'] as const
export type ToonRole = typeof TOON_ROLES[number]
export type ToonRect = [number,number,number,number]
export type ToonCue = { hidden?:boolean; subtitle_index:number|null; pose_asset_id:string; gesture_asset_id?:string; phase?:'start'|'end'|'scene_start'; offset_seconds?:number; reason?:string }
export type ToonActor = { id:string; speaker:string; pose_asset_id:string; rect:ToonRect; cues:ToonCue[] }
export type ToonMessage = { subtitle_index:number; side:'left'|'right'; speaker:string; text:string }
export type ToonScene = { kind:'stage'|'messenger'; background_asset_id?:string; actors:ToonActor[]; messages:ToonMessage[]; title:string }
export type VideoToonDraft = { contract:typeof VIDEO_TOON; enabled:boolean; scenes:Record<string,ToonScene> }
export const emptyVideoToon = ():VideoToonDraft => ({contract:VIDEO_TOON,enabled:false,scenes:{}})
export const toonEnabled = (p:any) => p?.project_payload?.render_settings?.video_toon?.contract===VIDEO_TOON && p.project_payload.render_settings.video_toon.enabled===true
/** Subtitle/BGM forms may carry stale settings; only the scoped route edits this plan. */
export function preserveVideoToonSettings(stored:any,patch:any){
    const next={...patch}
    for(const key of ['video_toon','video_toon_previous_motion','video_toon_last_preparation']){
        if(Object.prototype.hasOwnProperty.call(stored||{},key))next[key]=stored[key]
        else delete next[key]
    }
    return next
}
const fail = (s:string):never => {throw Error('영상툰: '+s)}
const text = (v:any,max=100) => typeof v==='string' && v.trim().length>0 && v.length<=max
const list = (v:any,max:number) => Array.isArray(v) && v.length<=max
export function toonRect(r:any):r is ToonRect {return Array.isArray(r)&&r.length===4&&r.every(v=>typeof v==='number'&&Number.isFinite(v))&&r[0]>=0&&r[1]>=0&&r[2]>.01&&r[3]>.01&&r[0]+r[2]<=1.000001&&r[1]+r[3]<=1.000001}
export function normalizeVideoToon(raw:any):VideoToonDraft {
    if(!raw||raw.contract!==VIDEO_TOON||typeof raw.enabled!=='boolean'||!raw.scenes||typeof raw.scenes!=='object'||Array.isArray(raw.scenes)||Object.keys(raw.scenes).length>1000)fail('제작 설정을 확인하세요.')
    const scenes:Record<string,ToonScene>={}
    for(const [number,v] of Object.entries(raw.scenes)){
        const s=v as any
        if(!/^[1-9]\d{0,4}$/.test(number)||!s||!['stage','messenger'].includes(s.kind)||!list(s.actors,8)||!list(s.messages,100)||typeof s.title!=='string'||s.title.length>80)fail('장면 종류·제목을 확인하세요.')
        if(s.kind==='stage'&&(!text(s.background_asset_id)||!s.actors.length||s.messages.length))fail('배경과 등장인물을 선택하세요.')
        if(s.kind==='messenger'&&(!s.messages.length||s.actors.length))fail('메신저 대사를 연결하세요.')
        const ids=new Set<string>()
        const actors:ToonActor[]=s.actors.map((a:any)=>{
            if(!text(a.id)||ids.has(a.id)||!text(a.speaker)||!text(a.pose_asset_id)||!toonRect(a.rect)||!list(a.cues,300))fail('등장인물·배치·연기를 확인하세요.')
            ids.add(a.id);const indexes=new Set<string>()
            const cues=a.cues.map((c:any)=>{
                const phase=c.phase??'start',offset=c.offset_seconds??0,key=`${c.subtitle_index}:${phase}:${offset}`
                const anchorOk=phase==='scene_start'
                    ?c.subtitle_index===null&&offset>=0&&offset<=45
                    :['start','end'].includes(phase)&&Number.isInteger(c.subtitle_index)&&c.subtitle_index>=0&&Math.abs(offset)<=10
                if(c.hidden!==undefined&&(typeof c.hidden!=='boolean'||c.hidden&&(phase!=='scene_start'||c.gesture_asset_id)))fail('레이어 숨김은 부품 회전 없이 씬 시작 기준으로 설정하세요.')
                if(!anchorOk||indexes.has(key)||!text(c.pose_asset_id)||(c.gesture_asset_id!==undefined&&!text(c.gesture_asset_id))||typeof offset!=='number'||!Number.isFinite(offset)||(c.reason!==undefined&&!text(c.reason,1000)))fail('씬 또는 대사 기준 시각과 연기 시간을 확인하세요.')
                indexes.add(key);return {...(c.hidden?{hidden:true}:{}),subtitle_index:c.subtitle_index,pose_asset_id:c.pose_asset_id,...(c.gesture_asset_id?{gesture_asset_id:c.gesture_asset_id}:{}),...(c.phase!==undefined?{phase}:{}),...(c.offset_seconds!==undefined?{offset_seconds:offset}:{}),...(c.reason?{reason:c.reason}:{})}
            })
            return {id:a.id,speaker:a.speaker.trim(),pose_asset_id:a.pose_asset_id,rect:[...a.rect] as ToonRect,cues}
        })
        const messages:ToonMessage[]=s.messages.map((m:any)=>{if(!Number.isInteger(m.subtitle_index)||m.subtitle_index<0||!['left','right'].includes(m.side)||!text(m.speaker)||!text(m.text,500))fail('메신저 문구·화자를 확인하세요.');return {subtitle_index:m.subtitle_index,side:m.side,speaker:m.speaker.trim(),text:m.text}})
        if(new Set(messages.map(m=>m.subtitle_index)).size!==messages.length)fail('같은 대사가 두 번 연결됐습니다.')
        scenes[number]={kind:s.kind,...(s.background_asset_id?{background_asset_id:s.background_asset_id}:{}),actors,messages,title:s.title}
    }
    return {contract:VIDEO_TOON,enabled:raw.enabled,scenes}
}
export function toonLibrary(assets:any[],projectId:string) {return assets.filter(a=>a.project_id===projectId&&['uploaded','assigned'].includes(a.status)&&a.metadata?.kind==='video_toon_library').sort((a,b)=>String(b.created_at||b.metadata.review?.reviewed_at||'').localeCompare(String(a.created_at||a.metadata.review?.reviewed_at||''))||String(b.id).localeCompare(String(a.id)))}
export function requireToonAsset(assets:any[],id:string,projectId:string,role?:ToonRole) {
    const a=toonLibrary(assets,projectId).find(a=>a.id===id),m=a?.metadata
    if(!a||!TOON_ROLES.includes(m.role)||role&&m.role!==role||!m.gcs_bucket||!m.gcs_path||!/^[a-f0-9]{64}$/.test(m.sha256||'')||m.review?.sha256!==m.sha256||!text(m.review?.observations,2000)||m.review?.passed!==true||!Number.isInteger(m.width)||!Number.isInteger(m.height)||m.width<2||m.height<2)fail('현재 프로젝트의 검토된 자산이 필요합니다: '+id)
    if(m.role!=='background'&&m.has_transparency!==true)fail('인물·움직이는 부품은 배경이 없는 투명 PNG여야 합니다.')
    return a
}
export function validateToonScene(s:ToonScene,projectId:string,number:number,assets:any[],subtitles:any[]) {
    const asset=(id:string,role?:ToonRole)=>requireToonAsset(assets,id,projectId,role)
    if(s.background_asset_id)asset(s.background_asset_id,'background')
    const line=(i:number)=>{const r=subtitles[i];if(!r||Number(r.scene_number)!==number)fail('다른 씬 또는 변경된 대사를 참조합니다.');return r}
    for(const actor of s.actors){
        const pose=asset(actor.pose_asset_id,'pose')
        if(pose.metadata.character!==actor.speaker)fail('캐릭터 이름과 자산의 화자가 다릅니다.')
        for(const cue of actor.cues){
            if(cue.phase==='scene_start'){
                if(cue.subtitle_index!==null)fail('씬 시작 기준에는 대사를 지정할 수 없습니다.')
            }else if(cue.subtitle_index===null)fail('연기 기준 대사가 필요합니다.')
            else line(cue.subtitle_index)
            const p=asset(cue.pose_asset_id,'pose');if(p.metadata.character!==actor.speaker)fail('다른 캐릭터의 표정을 연결할 수 없습니다.')
            if(cue.gesture_asset_id){const part=asset(cue.gesture_asset_id,'part');if(part.metadata.pose_asset_id!==p.id||part.metadata.width!==p.metadata.width||part.metadata.height!==p.metadata.height||!Array.isArray(part.metadata.pivot)||part.metadata.pivot.length!==2||part.metadata.pivot.some((v:any)=>typeof v!=='number'||!Number.isFinite(v)||v<0||v>1)||part.metadata.clean_underlay!==true)fail('동작 부품과 그 아래 복원된 포즈를 함께 준비하세요.')}
        }
    }
    for(const m of s.messages){const r=line(m.subtitle_index);if(m.text!==r.text||m.speaker!==toonSpeaker(r))fail('메신저 대사·화자가 원본과 다릅니다. 대사 연결을 갱신하세요.')}
}
export function toonSpeaker(row:any):string {return subtitleDialogueSpeakerName(row)||String(row?.speaker_name||(typeof row?.speaker==='string'?row.speaker:'')||row?.character_name||'').trim()}
const emotion=(direction:string)=> /분노|화난|angry/i.test(direction)?'angry':/두려|무서|공포|afraid/i.test(direction)?'afraid':/놀라|놀란|surpris/i.test(direction)?'surprised':/슬프|슬픈|sad/i.test(direction)?'sad':/웃|기쁘|행복|happy/i.test(direction)?'happy':/생각|의심|thinking/i.test(direction)?'thinking':'neutral'
/** Choose ONLY existing same-character/same-view assets. No invented art or speaker. */
export function autoToonCues(scene:ToonScene,number:number,subtitles:any[],assets:any[]):ToonScene {
    const lines=subtitles.map((r,i)=>({r,i})).filter(({r})=>Number(r.scene_number)===number)
    if(scene.kind==='messenger'){
        const speakers=[...new Set(lines.map(({r})=>toonSpeaker(r)).filter(Boolean))]
        if(lines.some(({r})=>!toonSpeaker(r)))fail('메신저 대사의 실제 화자 이름을 먼저 지정하세요.')
        return {...scene,messages:lines.map(({r,i})=>({subtitle_index:i,side:toonSpeaker(r)===speakers[0]?'left':'right',speaker:toonSpeaker(r),text:r.text}))}
    }
    return {...scene,actors:scene.actors.map(actor=>{
        // A dialogue reaction must never reveal an explicitly hidden layer.
        if(actor.cues.some(c=>c.hidden))return actor
        const base=assets.find(a=>a.id===actor.pose_asset_id),view=base?.metadata?.view
        const poses=assets.filter(a=>a.metadata?.kind==='video_toon_library'&&a.metadata.role==='pose'&&a.metadata.character===actor.speaker&&a.metadata.view===view&&a.metadata.review?.passed===true)
        const preserved=actor.cues.filter(c=>c.reason||c.phase==='scene_start'||c.phase==='end'||Boolean(c.offset_seconds))
        const cues:ToonCue[]=lines.flatMap(({r,i})=>{const wanted=toonSpeaker(r)===actor.speaker?emotion(String(r.direction||'')):'listening',p=poses.find(p=>p.metadata.expression===wanted)||poses.find(p=>p.metadata.expression==='neutral')||base;return p?[{subtitle_index:i,pose_asset_id:p.id}]:[]}).filter(c=>!preserved.some(p=>p.subtitle_index===c.subtitle_index&&(p.phase||'start')==='start'&&!(p.offset_seconds||0)))
        cues.push(...preserved)
        return {...actor,cues}
    })}
}

export type FrozenToon = {contract:typeof VIDEO_TOON|typeof VIDEO_TOON_ACTING; fps?:number; scene:ToonScene; assets:any[]; lines:{index:number;start:number;end:number;speaker:string;text:string;kind:string}[]; duration:number}
export function toonCueTime(c:ToonCue,lines:FrozenToon['lines'],fps?:number) {
    const line=lines.find(l=>l.index===c.subtitle_index)
    if(c.phase==='scene_start'?c.subtitle_index!==null:!line)fail('연기 기준 대사가 바뀌었습니다.')
    const at=(c.phase==='scene_start'?0:line![c.phase==='end'?'end':'start'])+(c.offset_seconds??0)
    return fps?Math.round(at*fps)/fps:at
}
export function freezeToonScene(project:any,number:number,assets:any[],rows:any[],start:number,end:number):FrozenToon|null {
    if(!toonEnabled(project))return null
    const draft=normalizeVideoToon(project.project_payload.render_settings.video_toon),s=draft.scenes[String(number)]
    if(!s)return null
    validateToonScene(s,project.id,number,assets,rows)
    if(!Number.isFinite(start+end)||end<=start)fail('확정 음성의 씬 구간을 확인하세요.')
    const used=new Set<string>(s.background_asset_id?[s.background_asset_id]:[])
    for(const a of s.actors){used.add(a.pose_asset_id);for(const c of a.cues){used.add(c.pose_asset_id);if(c.gesture_asset_id)used.add(c.gesture_asset_id)}}
    const companions=new Set<string>()
    const selectedParts=new Map<string,string>()
    for(const id of used){const a=assets.find(a=>a.id===id);if(a?.metadata?.role==='part'){const prior=selectedParts.get(a.metadata.pose_asset_id);if(prior&&prior!==id)fail('같은 포즈에는 한 종류의 동작 부품을 연결하세요. 다른 부품 상태는 별도 포즈로 등록합니다.');selectedParts.set(a.metadata.pose_asset_id,id)}}
    for(const a of toonLibrary(assets,project.id))if(['mouth_closed','mouth_half','mouth_open','blink','part'].includes(a.metadata.role)&&used.has(a.metadata.pose_asset_id)&&!companions.has(a.metadata.pose_asset_id+':'+a.metadata.role)){
        if(a.metadata.role==='part'&&selectedParts.has(a.metadata.pose_asset_id)&&selectedParts.get(a.metadata.pose_asset_id)!==a.id)continue
        const p=assets.find(p=>p.id===a.metadata.pose_asset_id)
        if(a.metadata.width!==p.metadata.width||a.metadata.height!==p.metadata.height)fail('입·눈 패치는 포즈와 같은 캔버스여야 합니다.')
        used.add(a.id)
        companions.add(a.metadata.pose_asset_id+':'+a.metadata.role)
    }
    const frozenAssets=[...used].map(id=>{const a=requireToonAsset(assets,id,project.id);return {id:a.id,...a.metadata}})
    const lines=rows.flatMap((r,index)=>Number(r.scene_number)===number?[{index,start:Math.max(0,r.start-start),end:Math.min(end-start,r.end-start),speaker:toonSpeaker(r),text:String(r.text||''),kind:String(r.dialogue_kind||'dialogue')}]:[])
    if(lines.some(r=>!Number.isFinite(r.start+r.end)||r.end<=r.start))fail('확정 대사 시간표를 확인하세요.')
    const contract=s.actors.some(a=>a.cues.some(c=>c.phase==='scene_start'||c.phase==='end'||Boolean(c.offset_seconds)))?VIDEO_TOON_ACTING:VIDEO_TOON,fps=Number(project.project_payload?.render_settings?.motion?.fps)||24
    for(const a of s.actors){const frames=new Set<number>();for(const c of a.cues){const t=toonCueTime(c,lines,contract===VIDEO_TOON_ACTING?fps:undefined),frame=Math.round(t*fps);if(t<0||t>=end-start||frames.has(frame))fail('연기 시각이 씬 밖이거나 같은 프레임에 겹칩니다. 기준 대사와 지연을 확인하세요.');frames.add(frame)}}
    return {contract,...(contract===VIDEO_TOON_ACTING?{fps}:{}),scene:s,assets:frozenAssets,lines,duration:end-start}
}

export function toonActorAt(actor:ToonActor,f:FrozenToon,t:number) {
    const cues=actor.cues.map(c=>({...c,line:f.lines.find(l=>l.index===c.subtitle_index),at:toonCueTime(c,f.lines,f.contract===VIDEO_TOON_ACTING?f.fps||24:undefined)})).sort((a,b)=>a.at-b.at)
    const cue=cues.filter(c=>c.at<=t).at(-1),poseId=cue?.pose_asset_id||actor.pose_asset_id
    const related=(role:string)=>f.assets.find(a=>a.role===role&&a.pose_asset_id===poseId)
    const speaking=f.lines.some(l=>l.speaker===actor.speaker&&!['thought','screen_only','narration'].includes(l.kind)&&t>=l.start&&t<l.end)
    const elapsed=cue?t-cue.at:Infinity,angle=cue?.gesture_asset_id&&elapsed>=0&&elapsed<.48?4*Math.sin(elapsed/.48*Math.PI):0
    return {poseId,cue,hidden:cue?.hidden===true,speaking,angle,closed:related('mouth_closed'),half:related('mouth_half'),open:related('mouth_open'),blink:related('blink'),blinking:t%4>=3.72&&t%4<3.86}
}
/** Amplitude timing is approximate articulation; it never alters the approved audio. */
export function toonMouthLevel(pcm:Float32Array,rate:number,seconds:number):number {
    const from=Math.max(0,Math.floor((seconds-.02)*rate)),end=Math.min(pcm.length,Math.ceil((seconds+.02)*rate));let sum=0
    for(let i=from;i<end;i++)sum+=pcm[i]*pcm[i]
    const rms=Math.sqrt(sum/Math.max(1,end-from));return rms>.06?2:rms>.012?1:0
}

// Supervised silent hand actions have no dialogue cue to motivate a reaction cut.
// Frame the whole stage once so isolated poses never slide against the background.
export function silentHandCamera(f:FrozenToon, action:unknown, fps:number) {
    if(f.scene.kind!=='stage'||f.lines.length||f.duration<4||![24,30].includes(fps)
        ||typeof action!=='string'||!/(손끝|두 손|손이|손으로|매듭|바늘귀)/u.test(action))return
    const actors=f.scene.actors
    if(actors.length!==2||actors.some(a=>a.rect[3]<.68||a.rect[1]+a.rect[3]<.94||a.cues.length))return
    const [left,right]=actors.map(a=>a.rect[0]+a.rect[2]/2).sort((a,b)=>a-b)
    if(left<.14||right>.86||right-left<.14)return
    const close=right-left<.32
    const scale=close?1.94:1.26
    const edge=.5/scale+.01
    const x=Math.min(1-edge,Math.max(edge,(left+right)/2))
    const y=close ? .60 : .535
    const frames=Math.round(f.duration*fps)
    const key=(frame:number,detail=false)=>({t:frame/frames,x:detail?x:.5,y:detail?y:.5,scale:detail?scale:1,rotation:0,opacity:100})
    // Keep wide heads readable on a short push. A close hand insert cuts in
    // on a single frame, then cuts back to the resulting state.
    const first=Math.round(frames*.28),last=Math.round(frames*.72),move=close?1:Math.round(.42*fps)
    return {direction:close?'두 사람의 손이 맞닿는 동작을 가까이 보여 준 뒤 전경으로 복귀':'두 인물 사이의 손동작을 짧게 강조하고 전경으로 복귀',
        keys:[key(0),key(first),key(first+move,true),key(last,true),key(last+move),key(frames)]}
}

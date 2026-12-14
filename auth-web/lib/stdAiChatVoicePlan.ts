import {createHash} from 'node:crypto'
export const voiceSpeechHash=(project:any)=>createHash('sha256').update(JSON.stringify([project.language,project.project_payload?.script,(project.project_payload?.subtitles||[]).map((r:any)=>[r.text,r.scene_number,r.dialogue_kind,r.dialogue_override,r.dialogue_speaker,r.editor_speaker?.name,r.voice_direction,r.voice_performance])])).digest('hex')
export const voiceRole=(row:any)=>row.dialogue_override===false||row.dialogue_kind==='narration'?'narrator':String(row.dialogue_speaker||row.editor_speaker?.name||'').trim()||'narrator'
export function planVoiceAuditions(project:any,catalog:any[],preferences='') {
    const rows=(project.project_payload?.subtitles||[]).filter((r:any)=>String(r.text||'').trim())
    if(!rows.length)throw Error('발화 원문이 있는 자막을 저장해 주세요.')
    const names=[...new Set<string>(rows.map(voiceRole))]
    const structure=project.project_payload?.structure||{}
    const characters=[...(Array.isArray(structure.characters)?structure.characters:[]),...(structure.main_character?[structure.main_character]:[]),...(Array.isArray(structure.supporting_characters)?structure.supporting_characters:[])]
    return names.map(role=>{
        const own=rows.filter((r:any)=>voiceRole(r)===role)
        if(role==='narrator'&&own.some((r:any)=>r.dialogue_kind==='dialogue'||r.dialogue_override===true))throw Error('대사의 화자 이름을 먼저 확인해 주세요.')
        const character=characters.find((c:any)=>c.name===role),rawGender=String(character?.gender||own[0]?.editor_speaker?.gender||'').toLowerCase()
        const gender=['male','남','남성','남자','ชาย'].includes(rawGender)?'male':['female','여','여성','여자','หญิง'].includes(rawGender)?'female':''
        const existing=[...new Set<string>(own.map((r:any)=>String(r.voice_id||project.project_payload?.voice_map?.[role]||(role==='narrator'?project.project_payload?.voice_id:'')||'')).filter(Boolean))]
        if(existing.length>1)throw Error('같은 인물의 성우 설정을 확인해 주세요.')
        let text=''
        for(const row of own){if(text.length&&text.length+row.text.length>220)break;text+=(text?' ':'')+row.text;if(text.length>=120)break}
        const words=preferences.toLowerCase().split(/[\s,;]+/).filter(word=>word.length>1)
        const score=(voice:any)=>(voice.language===project.language?10:0)+(['male','female'].includes(gender)&&voice.gender===gender?5:0)+(voice.category==='custom'?2:0)+words.filter(word=>(voice.name+' '+voice.description).toLowerCase().includes(word)).length
        const ranked=[...catalog].filter(v=>v.id&&!String(v.id).startsWith('google_')&&(!['male','female'].includes(gender)||!['male','female'].includes(v.gender)||v.gender===gender)).sort((a,b)=>score(b)-score(a)||String(a.id).localeCompare(String(b.id)))
        const candidates=ranked.slice(0,3)
        // An unspecified fictional role should not get three identical voice profiles
        // just because of the order of opaque provider IDs.
        if(!existing.length&&!gender&&role!=='narrator'&&structure.script_style==='story_animation_2d'){
            const profiles=['female','male'].map(g=>ranked.find(v=>v.gender===g&&v.language===project.language))
            const used=new Set(candidates.map(v=>v.id))
            for(const match of profiles){
                if(!match||used.has(match.id))continue
                const slot=candidates.findLastIndex(v=>!profiles.includes(v))
                if(slot>=0){used.delete(candidates[slot].id);candidates[slot]=match;used.add(match.id)}
            }
        }
        if(!existing.length&&candidates.length<2)throw Error('비교할 성우 후보를 준비하지 못했습니다. 음성 설정을 확인해 주세요.')
        return {role,label:role==='narrator'?'내레이션':role,gender,sample_text:text,scene_number:own[0].scene_number,selected_voice_id:existing[0]||null,selected_voice_name:own[0].voice_name||existing[0]||null,candidates:existing.length?[]:candidates.map((v:any)=>({voice_id:v.id,voice_name:v.name}))}
    })
}
export function applyVoiceCast(project:any,cast:any[]) {
    const byRole=new Map(cast.map(r=>[r.role,r]))
    const subtitles=(project.project_payload?.subtitles||[]).map((row:any)=>{
        if(!String(row.text||'').trim())return row
        const role=voiceRole(row),chosen=byRole.get(role)
        if(!chosen?.selected_voice_id)throw Error('모든 화자의 음성을 선택해 주세요.')
        if(row.voice_id&&row.voice_id!==chosen.selected_voice_id)throw Error('기존에 선택한 성우가 바뀌었습니다. 현재 설정을 확인해 주세요.')
        return {...row,voice_id:chosen.selected_voice_id,voice_name:chosen.selected_voice_name,editor_speaker:{...row.editor_speaker,name:role==='narrator'?'내레이션':role,gender:chosen.gender||'',text:row.text},...(role==='narrator'?{dialogue_override:false,dialogue_kind:'narration'}:{dialogue_override:true,dialogue_kind:'dialogue',dialogue_speaker:role})}
    })
    const narrator=byRole.get('narrator')||cast[0]
    return {...project.project_payload,subtitles,voice_id:narrator.selected_voice_id,voice_map:Object.fromEntries(cast.map(r=>[r.role,r.selected_voice_id])),multi_voice:cast.length>1}
}

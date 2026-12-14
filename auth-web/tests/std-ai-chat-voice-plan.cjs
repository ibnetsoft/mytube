const assert=require('node:assert/strict'),rt=require('../../scripts/std_web_runtime.cjs'),{planVoiceAuditions,applyVoiceCast,voiceSpeechHash}=rt.load('stdAiChatVoicePlan')
const project={id:'fixture',language:'ko',project_payload:{script:'문이 열렸다.\n안녕하세요.',subtitles:[{id:'1',text:'문이 열렸다.',scene_number:1,dialogue_kind:'narration',dialogue_override:false},{id:'2',text:'안녕하세요.',scene_number:1,dialogue_kind:'dialogue',dialogue_override:true,dialogue_speaker:'서연',editor_speaker:{name:'서연'}}],structure:{characters:[{name:'서연',gender:'여성'}]}}}
const catalog=[{id:'female-1',name:'맑은 목소리',gender:'female',language:'ko'},{id:'female-2',name:'차분한 목소리',gender:'female',language:'ko'},{id:'female-3',name:'부드러운 목소리',gender:'female',language:'ko'},{id:'male-1',name:'남성',gender:'male',language:'ko'}]
const planned=planVoiceAuditions(project,catalog,'차분한');assert.equal(planned.length,2)
const seoyeon=planned.find(r=>r.role==='서연');assert.equal(seoyeon.candidates.length,3);assert(seoyeon.candidates.every(c=>c.voice_id.startsWith('female')));assert.equal(seoyeon.candidates[0].voice_id,'female-2');assert.equal(seoyeon.sample_text,'안녕하세요.')
assert.throws(()=>applyVoiceCast(project,planned),/모든 화자/)
const selected=planned.map(r=>({...r,selected_voice_id:r.candidates[0].voice_id,selected_voice_name:r.candidates[0].voice_name}))
const payload=applyVoiceCast(project,selected);assert.deepEqual(payload.subtitles.map(r=>r.text),project.project_payload.subtitles.map(r=>r.text));assert(payload.subtitles.every(r=>r.editor_speaker.text===r.text));assert.equal(payload.subtitles[0].dialogue_override,false);assert.equal(payload.voice_map['서연'],'female-2')
const same={...project,project_payload:payload};const timed={...same,project_payload:{...payload,subtitles:payload.subtitles.map(r=>({...r,start_num:1,end_num:2}))}};assert.equal(voiceSpeechHash(same),voiceSpeechHash(timed))
assert.notEqual(voiceSpeechHash(same),voiceSpeechHash({...same,project_payload:{...payload,subtitles:[{...payload.subtitles[0],text:'다른 대사'}]}}))
const preserved=planVoiceAuditions(same,catalog);assert(preserved.every(r=>r.selected_voice_id&&r.candidates.length===0))
assert.throws(()=>applyVoiceCast(same,selected.map(r=>({...r,selected_voice_id:'changed'}))),/기존에 선택/)
const validate=rt.load('stdAiChatFullProduction').validatedFullProductionSettings,settings={script:{...rt.load('stdAiChatProduction').scriptDefaults(),title:'Fixture',category:'Test'},voice:{strategy:'confirm_cast',notes:''},delivery:{target:'youtube',channel_id:18,visibility:'public'},allowed_stages:['script','images','voice','postproduction','render','youtube']}
assert.throws(()=>validate(settings),/최종 영상 저장/)
console.log('PASS: source-bound actual audition lines, confirmed gender, preference shortlist, explicit cast selection, preserved voices/text, timing-independent speech fence, upload exclusion')

const unspecified={language:'ko',project_payload:{structure:{script_style:'story_animation_2d'},subtitles:[{text:'다시 보자.',scene_number:1,dialogue_speaker:'태린'}]}}
const options=planVoiceAuditions(unspecified,catalog)[0]
assert.equal(options.gender,'')
assert.equal(options.candidates.length,3)
assert(options.candidates.some(row=>row.voice_id==='male-1'))
assert(options.candidates.some(row=>row.voice_id==='female-1'))

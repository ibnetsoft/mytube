const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const {freezePortraitSubtitles}=load('lib/stdPortraitSubtitles.ts')
const {stdRenderWorkerMode}=load('lib/stdPortraitSubtitles.ts')
test('only frozen shopping portrait jobs use the current source worker; other productions keep their renderer',()=>{
 const shopping={project_payload:{structure:{shopping_video_plan:{contract:'shopping_shorts_plan/v1'}}}}
 const portrait={render_settings:{subtitle_layout_contract:'portrait_frozen_pixels_and_lines/v1'}}
 assert.equal(stdRenderWorkerMode(shopping,portrait),'gcs_portrait_v1')
 assert.equal(stdRenderWorkerMode(shopping,{render_settings:{}}),'gcs_api')
 assert.equal(stdRenderWorkerMode({project_payload:{structure:{}}},portrait),'gcs_api')
 assert.equal(stdRenderWorkerMode({},{}),'gcs_api')
})
test('portrait handoff freezes readable pixel size and bounded lines while preserving speech, timing and input',()=>{
 const rows=[{text:'검은 티셔츠, 뭘 보고 고르세요? 목선, 어깨, 소매를 차례로 볼게요.',start:0,end:5.808,voice_id:'approved'}],settings={subtitle_font_size:'8',subtitle_max_chars:'20'},before=JSON.stringify(rows)
 const frozen=freezePortraitSubtitles(rows,settings)
 assert.equal(frozen.settings.subtitle_font_size,54);assert(frozen.rows[0].text.includes('\n'))
 assert(frozen.rows[0].text.split('\n').every(line=>Array.from(line).length<=16))
 assert.equal(frozen.rows[0].text.replace(/\s/g,''),rows[0].text.replace(/\s/g,''))
 assert.equal(frozen.rows[0].voice_id,'approved');assert.equal(frozen.rows[0].end,5.808);assert.equal(JSON.stringify(rows),before)
 assert.equal(settings.subtitle_font_size,'8');assert.equal(freezePortraitSubtitles(rows,{subtitle_font_size:54}).settings.subtitle_font_size,54)
})

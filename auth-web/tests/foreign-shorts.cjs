const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const {youtubeSource,foreignShortsSettings}=load('lib/foreignShorts.ts')
const base={contract:'foreign_shorts/v1',source_url:'https://youtu.be/abcdefghijk',language:'ko',target_seconds:60,video_count:1,framing:'contain',original_audio:'mute',publish:'save_only'}
test('video and channel URLs produce canonical, separately typed requests',()=>{
 assert.equal(youtubeSource(base.source_url).url,'https://www.youtube.com/watch?v=abcdefghijk')
 assert.equal(youtubeSource('https://youtube.com/@example/shorts').kind,'channel')
 assert.equal(youtubeSource('https://youtube.com/@%E7%A7%91%E5%AD%A6/videos').kind,'channel')
 for(const language of ['ko','ja']){const v=foreignShortsSettings({...base,language});assert.equal(v.language,language);assert.equal(v.source_kind,'video');assert.equal(v.publish,'save_only')}
 assert.equal(foreignShortsSettings({...base,source_url:'https://youtube.com/@example',video_count:5}).video_count,5)
})
test('seven executable template defaults are independently customizable and reject invalid sound combinations',()=>{
 const {FOREIGN_SHORTS_TEMPLATES,templateStyle,foreignStyle}=load('lib/foreignShorts.ts')
 assert.equal(FOREIGN_SHORTS_TEMPLATES.length,7)
 for(const t of FOREIGN_SHORTS_TEMPLATES){const style=foreignStyle(templateStyle(t.id));assert.equal(style.template_id,t.id);assert.equal(foreignShortsSettings({...base,...style,contract:'foreign_shorts/v2',source_snapshot_id:null}).layout,style.layout)}
 assert.equal(templateStyle('animal_moment').narration,'off');assert.equal(templateStyle('asmr_process').caption_mode,'none')
 assert.throws(()=>foreignStyle({...templateStyle('scenic'),original_audio:'duck'}))
 assert.throws(()=>foreignStyle({...templateStyle('explain'),caption_mode:'translate'}))
 const format=load('lib/stdOutputFormat.ts');assert.deepEqual(format.outputDimensions('1:1'),{width:1080,height:1080});assert.equal(format.normalizeOutputFormat({version:1,mode:'shorts',aspect_ratio:'1:1'}).aspect_ratio,'1:1')
})
test('no arbitrary host, credentials, playlist, language, source audio or shopping payload',()=>{
 for(const source_url of ['https://youtube.com.evil.test/@example','file:///tmp/source','https://u:p@youtube.com/@x','https://youtube.com:8443/@x','https://youtube.com/playlist?list=x','https://127.0.0.1/x','https://youtube.com/@a/../../x'])assert.throws(()=>foreignShortsSettings({...base,source_url}))
 for(const patch of [{language:'en'},{target_seconds:0},{target_seconds:181},{video_count:6},{contract:'shopping_video_settings/v1'},{original_audio:'keep'},{publish:'youtube'},{framing:'arbitrary'}])assert.throws(()=>foreignShortsSettings({...base,...patch}))
})

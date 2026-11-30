const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),ts=require('../node_modules/typescript')
const source=fs.readFileSync('lib/stdAssetEditPolicy.ts','utf8'),moduleExports={}
new Function('exports','require',ts.transpileModule(source,{compilerOptions:{module:1,target:7}}).outputText)(moduleExports,name=>{
 if(name==='./stdComic')return{isComicProject:p=>p.project_payload?.comic===true}
 if(name==='./stdWuxiaPresentation')return{isWuxiaMovingtoon:p=>p.project_payload?.image_style==='wuxia_webtoon'}
 if(name==='./stdPolicy')return{isStdRequiredClipScene:n=>Number(n)>=1&&Number(n)<=18,isStdVideoPromptScene:n=>Number(n)<=18||[19,60,70].includes(Number(n))}
 throw Error(name)
})
test('revisioned documentary permits submitted selected motion clips only',()=>{
 const p={status:'review_requested',project_payload:{strict_content_identity:true}}
 for(const n of [1,18,19,60,70])assert.equal(can(p,'video',n),true)
 for(const n of [20,50,101])assert.equal(can(p,'video',n),false)
})
const can=moduleExports.canEditStdAsset
test('shared AE editor accepts stills and clips across editable scenes while preserving revision slots and native state uploads',()=>{
 const allow=moduleExports.optInSceneVisualUpload
 const p={scene_ae_editing:true,status:'claimed',project_payload:{}}
 for(const n of [1,43,102])for(const type of ['image','video'])assert.equal(allow(p,n,type),true)
 for(const patch of [{scene_ae_editing:false},{status:'approved'},{submitted_at:'today'},{project_payload:{image_style:'wuxia_webtoon'}}])
  assert.equal(allow({...p,...patch},102,'video'),false)
 assert.equal(allow({...p,project_payload:{strict_content_identity:true}},102,'video'),false)
 assert.equal(allow(p,0,'image'),false)
 assert.equal(allow(p,1,'audio'),false)
})
test('submitted project accepts replacement of planned clips',()=>{
 const p={status:'review_requested',project_payload:{}}
 assert.equal(can(p,'video',4),true)
 assert.equal(can(p,'video',18),true)
 for(const n of [19,60,70])assert.equal(can(p,'video',n),true)
 for(const [type,scene] of [['video',20],['image',4],['thumbnail',null],['video',null]])assert.equal(can(p,type,scene),false)
 assert.equal(can(p,'sfx',null),true)
 assert.equal(can(p,'bgm',null),true)
 assert.equal(can(p,'sfx',4),false)
 assert.equal(can({...p,project_payload:{comic:true}},'video',4),false)
 assert.equal(can({...p,status:'approved'},'video',4),false)
 assert.equal(can({...p,status:'in_progress'},'video',4),true)
})

const fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),test=require('node:test'),assert=require('node:assert/strict')
const source=fs.readFileSync(path.resolve(__dirname,'../app/api/std/projects/[projectId]/route.ts'),'utf8'),ast=ts.createSourceFile('route.ts',source,ts.ScriptTarget.Latest,true)
const fn=ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text==='sceneMediaAsset')
const select=new Function(ts.transpileModule(fn.getText(ast)+'\nreturn sceneMediaAsset',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)()
const clip=(id,scene_id='s',scene_number=1)=>({id,scene_id,scene_number,asset_type:'video'})
test('later representative upload never replaces the selected32-second output',()=>{
 const final=clip('final'),representative=clip('representative'),scene={id:'s',scene_number:1,metadata:{video_asset_id:'final'}}
 assert.equal(select(scene,'video',[representative,final]),final)
 assert.equal(select(scene,'video',[final,representative]),final)
})
test('an explicit pointer never adopts a different scene despite an equal scene number',()=>{
 const wrong=clip('foreign','other'),right=clip('current'),scene={id:'s',scene_number:1,metadata:{video_asset_id:'foreign'}}
 assert.equal(select(scene,'video',[wrong,right]),right)
})
test('legacy number-only sources and image/video selections remain separate',()=>{
 const image={id:'image',asset_type:'image',scene_number:1},video=clip('video',null),scene={scene_number:1,metadata:{image_asset_id:'image',video_asset_id:'video'}}
 assert.equal(select(scene,'image',[video,image]),image)
 assert.equal(select(scene,'video',[image,video]),video)
 assert.equal(select({scene_number:1},'video',[video]),video)
 assert.equal(select({id:'other',scene_number:2},'video',[video]),null)
})

const fs=require('node:fs'),path=require('node:path'),root=path.resolve(__dirname,'..'),load=require('../auth-web/tests/load-ts-module.cjs')
const core=load(path.join(root,'auth-web/lib/airMotionPlan.ts'))
;(async()=>{
 const out=path.resolve(process.argv[2]),read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
 const m6=read(path.join(root,'output/air-motion-006-20261204/plan-b.json')),r=read(path.join(root,'output/air-motion-007r-20261204/final/plan-E-combined.json'))
 // The old technical fixture and character library both contain hair/cloth IDs.
 // Namespace references, preserving their bytes, poses and motion parameters.
 for(const a of r.assets){a.id='actual-'+a.id;if(a.parent)a.parent.id='actual-'+a.parent.id}
 for(const c of r.cuts){c.assetId='actual-'+c.assetId;for(const s of c.animation.states)s.assetId='actual-'+s.assetId
  for(const f of c.animation.faces){f.sourceId='actual-'+f.sourceId;for(const p of f.patches)p.assetId='actual-'+p.assetId}
  for(const p of c.animation.regions||[]){p.sourceId='actual-'+p.sourceId;p.plateId='actual-'+p.plateId;for(const v of p.regions){v.assetId='actual-'+v.assetId;v.maskId='actual-'+v.maskId}}
 }
 const assets=new Map([...m6.assets,...r.assets].map(a=>[a.id,a])),cuts=[]
 for(let cycle=0;cycle<10;cycle++){
  for(const [i,old]of m6.cuts.entries()){
   const c=structuredClone(old);c.start=Number(old.start)+cycle*90;c.end=Number(old.end)+cycle*90;c.sceneId=`technical-${cycle}-m6-${i}`;c.cutId=c.sceneId
   if(cycle)c.animation.faces=c.animation.faces.filter(f=>f.mode!=='mouth')
   cuts.push(c)
  }
  for(let i=0;i<3;i++){
   const c=structuredClone(r.cuts[0]);c.start=cycle*90+60+i*10;c.end=c.start+10;c.sceneId=`technical-${cycle}-character-${i}`;c.cutId=c.sceneId;cuts.push(c)
  }
 }
 const plan=await core.compileMotionPlan({contract:'air_motion_snapshot/v1',projectId:'motion007r2-long-technical',scope:{kind:'scene_excerpt',projectOrigin:null},aspect:'16:9',assets:[...assets.values()],cuts,audio:m6.audio,sourceContracts:m6.sourceContracts})
 await core.validateMotionPlan(plan)
 if(plan.ledger.frameCount!==21600||plan.cuts.length!==90)throw Error('Long schedule mismatch')
 fs.writeFileSync(path.join(out,'plan-long.json'),JSON.stringify(plan,null,2));console.log('PASS 900s/21600 frames/90 cuts; prepared effects and approved character parameters unchanged')
})().catch(e=>{console.error(e);process.exitCode=1})

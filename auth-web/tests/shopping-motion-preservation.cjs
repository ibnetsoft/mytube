const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs'),{createHash}=require('node:crypto')
const {shoppingMotionPolicy,shoppingMotionManifest}=load('lib/shoppingMotionPreservation.ts')
test('source and action both bind apparel protected motion; longform receives no policy',()=>{
 const p={project_payload:{render_settings:{output_format:{version:1,mode:'shorts',aspect_ratio:'9:16'}},structure:{shopping_asset_plan:{contract:'shopping_asset_plan/v1'}}}},sha='a'.repeat(64)
 const image={metadata:{sha256:sha,shopping_motion_preservation:{contract:'shopping_protected_eyes/v1',source_sha256:sha,pixel_reviewed:true,moving_part:'eye_apertures',canvas:[720,1280],polygons:[[],[]],tracking_rois:[[],[]],instruction_sha256:createHash('sha256').update(JSON.stringify(['gaze','prompt'])).digest('hex')}}}
 assert(shoppingMotionPolicy(p));assert.equal(shoppingMotionPolicy({}),null)
 assert.equal(shoppingMotionPolicy({...p,project_payload:{...p.project_payload,render_settings:{output_format:{version:1,mode:'longform',aspect_ratio:'16:9'}}}}),null)
 assert.equal(shoppingMotionPolicy(p).prepare_from_current_source,true)
 assert.equal(shoppingMotionManifest(p,image,'gaze','prompt'),image.metadata.shopping_motion_preservation)
 assert.equal(shoppingMotionManifest(p,image,'move arms','prompt'),null)
 image.metadata.shopping_motion_preservation.source_sha256='b'.repeat(64)
 assert.throws(()=>shoppingMotionManifest(p,image,'gaze','prompt'))
 assert.equal(shoppingMotionManifest({},image,'gaze','prompt'),null)
 const ugc=structuredClone(p);ugc.project_payload.structure.shopping_video_plan={format:'ugc_review',ugc:{contract:'shopping_ugc_direction/v1'}}
 const policy=shoppingMotionPolicy(ugc)
 assert.equal(policy.preferred_motion,'stationary_presenter_gesture');assert.equal(policy.review_profile,'ugc_design_identity/v1')
 assert(policy.protect.includes('face_geometry'));assert(policy.protect.includes('shoulder_seams'));assert(!policy.protect.includes('fabric_folds'))
 assert(shoppingMotionPolicy(p).protect.includes('fabric_folds'))
})

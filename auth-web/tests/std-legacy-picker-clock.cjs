const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const load = require('./load-ts-module.cjs')
const {projectForAttachedPlate} = load(path.resolve(__dirname, '../lib/stdWuxiaClips.ts'))
const {wuxiaSceneFrame} = load(path.resolve(__dirname, '../lib/stdWuxiaPresentation.ts'))
const {freezeWuxiaScene,wuxiaStateSource} = load(path.resolve(__dirname, '../lib/stdWuxiaNative.ts'))

function legacy() {
    const row = n => ({ scene_number:n, cut_id:'C'+n, source_image_sha256:String(n).repeat(64),
        gcs_bucket:'test-fixture',gcs_path:'source-'+n+'.png',duration_seconds:2 })
    return {id:'test-fixture',project_payload:{structure:{image_style:'wuxia_webtoon',scenes:[row(1),row(2)]}}}
}

test('legacy picker motion uses the actual selected plate and identical right-player/AE samples, without altering neighboring scenes or original delivery',()=>{
    const p=legacy(),rows=p.project_payload.structure.scenes
    rows[1].metadata={picker_camera_selected:true,image_effect:'zoom_in',motion_speed:'1.5',transition_effect:'flash'}
    const source=wuxiaStateSource(p,2), adapted=projectForAttachedPlate(p,2,7,2)
    assert.equal(source.metadata.sha256,rows[1].source_image_sha256)
    const timeline=freezeWuxiaScene(p,2,[],7,9,24,source)
    assert.equal(timeline.contract,'wuxia_native_timeline/v5')
    for(const at of [0,15,47]) {
        const player=wuxiaSceneFrame(adapted,2,[],7+at/24,24)
        assert.equal(player.state.sha256,rows[1].source_image_sha256)
        assert.equal(timeline.samples[at].motion.scale,player.motion.scale)
        assert.equal(player.transition.kind,'none')
    }
    assert.ok(timeline.samples[47].motion.scale>timeline.samples[0].motion.scale)
    assert.equal(projectForAttachedPlate(p,1,0,2),p)
    assert.equal(projectForAttachedPlate(p,2,7,2,false),p)
    assert.equal(freezeWuxiaScene(p,2,[],7,9,24,{asset_type:'video',metadata:{}}),null)
    assert.equal(wuxiaStateSource(p,1),null)
    assert.equal(p.project_payload.structure.wuxia_ae_package,undefined)
    assert.throws(()=>freezeWuxiaScene(p,2,[],7,9,24,{...source,metadata:{...source.metadata,sha256:'0'.repeat(64)}}),/무결성/)
})

test('a picked dissolve references the preceding usable plate SHA, ignores historical pan, and preserves holds',()=>{
    const p=legacy(),rows=p.project_payload.structure.scenes
    rows[1].metadata={picker_transition_selected:true,transition_effect:'dissolve',image_effect:'pan_right'}
    const source=wuxiaStateSource(p,2), adapted=projectForAttachedPlate(p,2,4,2)
    const timeline=freezeWuxiaScene(p,2,[],4,6,24,source)
    assert.equal(timeline.contract,'wuxia_native_timeline/v4')
    assert.equal(timeline.transition_source.sha256,rows[0].source_image_sha256)
    for(const index of [0,3,7,47]){
        const player=wuxiaSceneFrame(adapted,2,[],4+index/24,24)
        assert.equal(player.motion.active,false)
        assert.equal(timeline.samples[index].transition.opacity,player.transition.opacity)
    }
    rows[0].anatomy_hold={decision:'uncertain'}
    assert.throws(()=>projectForAttachedPlate(p,2,4,2),/전환 배경/)
    delete rows[0].anatomy_hold
    rows[1].image_use_status='review_required'
    assert.throws(()=>projectForAttachedPlate(p,2,4,2),/원화/)
})

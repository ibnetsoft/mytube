const test = require('node:test'), assert = require('node:assert/strict')
const { mergeSceneDirectionState } = require('./load-ts-module.cjs')('lib/stdSceneDirectionSync.ts')
const { loadSceneDirectionState } = require('./load-ts-module.cjs')('lib/stdSceneDirectionSyncServer.ts')
const time = '2026-12-05T14:00:00Z'
function fixture() {
    const scene = { id: 's1', scene_number: 1, updated_at: '2026-12-05T13:00:00Z', image_url: 'image-old', video_url: 'video-old',
        metadata: { transition_effect: 'dissolve', camera_motion: 'fixed', video_asset_id: 'old' } }
    const project = { project: { id: 'p', project_payload: { structure: { scenes: [{ scene_number: 1, narration: 'approved words', metadata: { camera_motion: 'fixed' } }] } } },
        scenes: [scene, {id: 's2', scene_number: 2, metadata: { untouched: true }}], assets: [{ id: 'old', project_id: 'p', scene_number: 1, asset_type: 'video' }], localSubtitles: ['unsaved text'] }
    const state = { project_id: 'p', scenes: [{ id: 's1', scene_number: 1, updated_at: time, image_url: 'image-new', video_url: 'video-new',
        video_asset_id: 'new', director_visual_preview: {asset_id: 'new', sha256: 'a'.repeat(64)} }],
        assets: [{ id: 'new', project_id: 'p', scene_number: 1, asset_type: 'video', created_at: time }] }
    return { project, state }
}
test('chat delivery replaces the playing clip and structure pointers, preserving local edits and other scenes', () => {
    const { project, state } = fixture(), next = mergeSceneDirectionState(project, state)
    assert.equal(next.scenes[0].metadata.video_asset_id, 'new')
    assert.equal(next.project.project_payload.structure.scenes[0].video_url, 'video-new')
    assert.equal(next.project.project_payload.structure.scenes[0].narration, 'approved words')
    assert.equal(next.scenes[0].metadata.transition_effect, 'dissolve')
    assert.equal(next.scenes[0].metadata.camera_motion, 'fixed')
    assert.equal(next.scenes[1], project.scenes[1])
    assert.equal(next.localSubtitles, project.localSubtitles)
    assert.deepEqual(next.assets.map(a => a.id), ['old', 'new'])
    assert.equal(mergeSceneDirectionState(next, state), next)
})
test('late requests from another project or older scene versions cannot replace current media', () => {
    const { project, state } = fixture()
    assert.equal(mergeSceneDirectionState(project, {...state, project_id:'other'}), project)
    project.scenes[0].updated_at = '2026-12-05T15:00:00Z'
    assert.equal(mergeSceneDirectionState(project, state), project)
})
test('foreign or unbound assets are never adopted', () => {
    const { project, state } = fixture()
    state.assets.push({id:'foreign',project_id:'other',scene_number:1}, {id:'unbound',project_id:'p',scene_number:1})
    assert.deepEqual(mergeSceneDirectionState(project,state).assets.map(a=>a.id), ['old','new'])
})
test('loader scopes media to persisted scene pointers and paginates beyond REST row limits', async () => {
    const calls = []
    const db = { from(table) {
        const q = { select() {return q}, eq(k,v) {calls.push([table,k,v]);return q}, order(){return q},
            async range(offset) { return {data:offset===0?Array.from({length:500},(_,i)=>({id:'s'+i,scene_number:i+1,video_asset_id:'v'+i})):[{id:'last',scene_number:501,video_asset_id:'v500'}]} },
            in(k,v) {calls.push([table,k,v]);return q}, then(resolve){resolve({data:[]})} }
        return q
    } }
    const result = await loadSceneDirectionState(db,'p')
    assert.equal(result.scenes.length,501)
    assert.deepEqual(calls.filter(c=>c[1]==='id').map(c=>c[2].length),[200,200,101])
    assert(calls.filter(c=>c[1]==='project_id').every(c=>c[2]==='p'))
    calls.length = 0
    assert.equal(await loadSceneDirectionState(db,'p',result.revision),null)
    assert(!calls.some(c=>c[0]==='std_project_assets'))
})

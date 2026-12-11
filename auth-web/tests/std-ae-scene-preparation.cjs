const test = require('node:test'), assert = require('node:assert/strict')
const load = require('./load-ts.cjs')
const { aeSceneHash, aeScenePreparationInput, preparedAeScenes, hasAeSceneIntent, aeSceneSources } = load(require('node:path').join(__dirname, '../lib/stdAeScenePreparation.ts'))
function fixture() {
    const project = { id: 'p', project_payload: { structure: { scenes: [] }, subtitles: [] } }
    const scenes = [{ scene_number: 1, scene_text: '그는 문을 연다.' }, { scene_number: 2, scene_text: '바람이 분다.' }]
    const assets = [{ id: 'psd', status: 'assigned', asset_type: 'original', scene_number: 1, file_name: 'scene.psd', created_at: '2026-10-01', metadata: { gcs_bucket: 'b', gcs_path: 'source.psd' } },
        { id: 'video', status: 'assigned', asset_type: 'video', scene_number: 1, file_name: 'clip.mp4', metadata: { gcs_bucket: 'b', gcs_path: 'clip.mp4' } }]
    const input = aeScenePreparationInput(project, scenes, assets, 1, '카메라 접근, 머리카락만 움직임')
    const plan = { contract: 'ae_scene/v1', camera: [{ t: 0, scale: 1 }, { t: 1, scale: 1.08 }] }
    const files = ['source_psd', 'source_preview', 'layer', 'plan', 'review'].map(role => ({ role, gcs_bucket: 'b', gcs_path: role, sha256: 'a'.repeat(64) }))
    assets.push({ id: 'prep', scene_number: 1, asset_type: 'other', status: 'uploaded', created_at: '2026-10-02',
        metadata: { kind: 'ae_scene_preparation', enabled: true, state: 'prepared', fingerprint: aeSceneHash(input), input,
            result: { source_asset_id: 'psd', source_sha256: 'a'.repeat(64), plan, plan_sha256: aeSceneHash(plan), files,
                review: { passed: true, critical_issues: [], input_fingerprint: aeSceneHash(input), source_sha256: 'a'.repeat(64),
                    plan_sha256: aeSceneHash(plan), reviewer: 'local_codex_cli', evidence: ['Actual original and layers inspected'],
                    source_identity_preserved: true, background_complete: true, motion_supported: true, continuity_checked: true } } } })
    return { project, scenes, assets }
}

test('explicit portrait output reaches PSD preparation even with motion disabled and invalidates old-ratio preparation', () => {
    const f = fixture()
    assert.equal(f.assets[2].metadata.input.motion_output, undefined, 'legacy landscape fingerprint is unchanged')
    f.project.project_payload.render_settings = { output_format: { version: 1, mode: 'shorts', aspect_ratio: '9:16' } }
    const input = aeScenePreparationInput(f.project, f.scenes, f.assets, 1, '카메라 접근, 머리카락만 움직임')
    assert.deepEqual(input.motion_output, { width: 1080, height: 1920 })
    assert.equal(input.motion_scene, null)
    assert.throws(() => preparedAeScenes(f.project, f.scenes, f.assets), /바뀌었습니다/)
})
test('manual clip and PSD can be prepared before final TTS, then reused when only timing changes', () => {
    const f = fixture()
    assert.equal(preparedAeScenes(f.project, f.scenes, f.assets).get(1).id, 'prep')
    f.project.project_payload.subtitles = [{ text: '그는 문을 연다.', start: 0, end: 8 }]
    f.project.project_payload.tts_speed = 1.2
    assert.equal(preparedAeScenes(f.project, f.scenes, f.assets).size, 1)
})
test('unrelated geometry annotations and unrelated original files do not invalidate the art', () => {
    const f = fixture()
    f.assets[1].metadata.speaker_geometry = { reviewed: true }
    f.assets.push({ ...f.assets[0], id: 'notes', file_name: 'notes.txt', created_at: '2026-11-01' })
    assert.equal(aeSceneSources(f.assets).get(1).id, 'psd')
    assert.equal(preparedAeScenes(f.project, f.scenes, f.assets).size, 1)
})
test('replacing PSD or clip requires a new direction review', () => {
    for (const index of [0, 1]) {
        const f = fixture()
        f.assets.push({ ...f.assets[index], id: 'new', created_at: '2026-11-01' })
        assert.throws(() => preparedAeScenes(f.project, f.scenes, f.assets), /바뀌었습니다/)
    }
})
test('neighbor narrative changes invalidate continuity while pure TTS changes do not', () => {
    const f = fixture()
    f.scenes[1].scene_text = '문을 다시 닫는다.'
    assert.throws(() => preparedAeScenes(f.project, f.scenes, f.assets), /바뀌었습니다/)
})
test('pending and failed requested direction never silently uses the uploaded clip', () => {
    for (const state of ['queued', 'processing', 'failed']) {
        const f = fixture()
        f.assets[2].metadata.state = state
        assert.equal(hasAeSceneIntent(f.project, f.scenes, f.assets), true)
        assert.throws(() => preparedAeScenes(f.project, f.scenes, f.assets), /AE 연출/)
    }
})
test('latest explicit disable supersedes older prepared jobs', () => {
    const f = fixture()
    f.assets.push({ ...f.assets[2], id: 'disabled', created_at: '2026-11-01', metadata: { ...f.assets[2].metadata, enabled: false, state: 'disabled' } })
    assert.equal(hasAeSceneIntent(f.project, f.scenes, f.assets), false)
    assert.equal(preparedAeScenes(f.project, f.scenes, f.assets).size, 0)
})
test('plan tampering, missing source evidence and unreviewed layers block submission', () => {
    const changes = [r => { r.plan.camera[1].scale = 2 }, r => { r.files.shift() }, r => { r.review.passed = false }, r => { r.review.critical_issues = ['seam'] }, r => { r.files[2].sha256 = 'bad' }, r => { r.review.input_fingerprint = 'old' }, r => { r.review.motion_supported = false }]
    for (const change of changes) {
        const f = fixture(); change(f.assets[2].metadata.result)
        assert.throws(() => preparedAeScenes(f.project, f.scenes, f.assets), /검수|원본/)
    }
})

test('selected effects are frozen and a missing or substituted effect blocks submission', () => {
    const f = fixture(), meta = f.assets[2].metadata
    meta.input.requested_effects = ['focus_glow']
    meta.fingerprint = aeSceneHash(meta.input)
    const r = meta.result
    r.review.input_fingerprint = meta.fingerprint
    assert.throws(() => preparedAeScenes(f.project, f.scenes, f.assets), /선택한 효과/)
    r.plan.effects = [{ type: 'focus_glow', start: .2, end: .8, intensity: .3 }]
    r.plan_sha256 = r.review.plan_sha256 = aeSceneHash(r.plan)
    assert.equal(preparedAeScenes(f.project, f.scenes, f.assets).size, 1)
    r.plan.effects[0].type = 'impact_flash'
    r.plan_sha256 = r.review.plan_sha256 = aeSceneHash(r.plan)
    assert.throws(() => preparedAeScenes(f.project, f.scenes, f.assets), /선택한 효과/)
})

test('script depth finishing defaults are frozen while an explicit empty selection disables them',()=>{
 const f=fixture();f.project.project_payload.structure.scenes=[{scene_number:1,scene_direction_plan:{contract:'scene_direction_plan/v2',depth_effects:[{type:'depth_background_blur',reason:'Keep subject clear'}],execution_design:{}}}];
 const input=aeScenePreparationInput(f.project,f.scenes,f.assets,1,'Depth');
 assert.deepEqual(input.requested_effects,['depth_background_blur']);
 assert.deepEqual(aeScenePreparationInput(f.project,f.scenes,f.assets,1,'Depth',[]).requested_effects,[]);
});

test('acting binds canonical cast to source fingerprint and requires actual new-art review', () => {
    const f = fixture(), meta = f.assets[2].metadata
    f.project.project_payload.structure.scenes = [{scene_number:1, spoken_blocks:[{speaker:'지우',text:'정말?'}]}]
    const old = aeScenePreparationInput(f.project,f.scenes,f.assets,1,'반응')
    const input = aeScenePreparationInput(f.project,f.scenes,f.assets,1,'반응',undefined,{contract:'dialogue_acting/v1',enabled:true})
    assert.notEqual(aeSceneHash(old), aeSceneHash(input))
    meta.input = input; meta.fingerprint = aeSceneHash(input)
    meta.result.review.input_fingerprint = meta.fingerprint
    assert.throws(()=>preparedAeScenes(f.project,f.scenes,f.assets), /원화 검수/)
    meta.result.plan.dialogue_acting_plan = {contract:'dialogue_acting/v1',tracks:[]}
    meta.result.review.dialogue_acting_reviewed = true
    meta.result.plan_sha256 = meta.result.review.plan_sha256 = aeSceneHash(meta.result.plan)
    assert.equal(preparedAeScenes(f.project,f.scenes,f.assets).size, 1)
    f.project.project_payload.structure.scenes[0].spoken_blocks[0].speaker = '민준'
    assert.throws(()=>preparedAeScenes(f.project,f.scenes,f.assets), /바뀌었습니다/)
})

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const id = '775f0fb4-676b-494b-bf66-92bc8912ef33'
function editor() {
    const row = { id: 'scene', xmin: '1', metadata: { scene_effect_directions: [{ id: 'face' }] } }
    const calls = []
    const db = {
        rpc: async () => ({ data: { can_generate: true } }),
        from() {
            let changes
            return {
                select() { return this }, eq() { return this }, single: async () => ({ data: row }),
                update(value) { changes = value; return this },
                maybeSingle: async () => { Object.assign(row, changes); return { data: { id: row.id } } },
            }
        },
    }
    const modules = {
        'next/server': { NextResponse: Response },
        '@/lib/stdWeb': { requireStdUser: async () => ({ ok: true, requester: { email: 'owner' } }) },
        '@/lib/supabaseAdmin': { supabaseAdmin: db },
        '@/lib/stdSceneSfxGeneration': { SceneSfxError: Error, sceneSfxInput: input => ({ prompt: input.prompt, seconds: input.duration_seconds }),
            sceneSfxRequest: async (_scene, sound) => { calls.push(sound.prompt); return { status: 200, body: { result: { prompt: sound.prompt, requested_duration_seconds: sound.seconds } } } } },
        '@/lib/stdSceneAeQueue': { SceneAeError: Error, submitSceneAe: async (_id, _owner, edits) => {
            calls.push(edits); return { registered: [2] }
        } },
    }
    const route = {}
    const source = fs.readFileSync('app/api/std/projects/[projectId]/scene-work/route.ts', 'utf8')
    new Function('exports', 'require', ts.transpile(source, { module: 1, target: 9 }))(route, name => modules[name] || require(name))
    const request = (method, data) => route[method](new Request('https://fixture/scene-work?scene=2', { method, body: JSON.stringify(data) }), { params: { projectId: id } })
    return { row, calls, request }
}
test('saving individual sound settings survives reopening without dispatch and one request uses only saved input', async () => {
    const { row, calls, request } = editor()
    assert.equal((await request('PUT', { base: null, prompt: 'footsteps', duration_seconds: 1 })).status, 200)
    const { draft } = await (await request('GET')).json()
    assert.equal(draft.prompt, 'footsteps')
    assert.deepEqual(calls, [])
    assert.equal((await request('PUT', { base: null, prompt: 'stale', duration_seconds: 2 })).status, 409)
    assert.equal(row.metadata.scene_effect_directions[0].id, 'face')
    const result = await request('POST', { base: null, draft_revision: null, prompt: 'unsaved', direction: 'unsaved' })
    assert.equal(result.status, 200)
    assert.deepEqual(calls, ['footsteps', [{ scene: 2, base: null, draft_revision: null, request_render: true }]])
})
test('a sound-only request does not require an AE render, and a removed draft does not generate sound', async () => {
    const { row, calls, request } = editor()
    delete row.metadata.scene_effect_directions
    const { draft } = await (await request('PUT', { base: null, prompt: 'door', duration_seconds: 2 })).json()
    await request('POST', { base: null, draft_revision: null })
    assert.deepEqual(calls, ['door'])
    await request('PUT', { base: draft.revision, clear: true })
    await request('POST', { base: null, draft_revision: null })
    assert.equal(calls.length, 2)
    assert.ok(Array.isArray(calls[1]))
})

test('an explicit per-scene request dispatches only the awaiting work', async () => {
    const { calls, request } = editor()
    await request('PUT', { base: null, prompt: 'door', duration_seconds: 2 })
    const ae = await (await request('POST', { base: null, draft_revision: null, work: { ae: true, sound: false } })).json()
    assert.equal(ae.ae_accepted, true)
    assert.deepEqual(calls, [[{ scene: 2, base: null, draft_revision: null, request_render: true }]])
    const sound = await (await request('POST', { base: null, draft_revision: null, work: { ae: false, sound: true } })).json()
    assert.equal(sound.ae_accepted, false)
    assert.equal(calls.length, 2)
    assert.equal(calls[1], 'door')
})

test('AE request visibility follows saved differences and the latest submitted revision', () => {
    const { sceneHasSavedAeWork, sceneWorkOptions } = require('./load-ts-module.cjs')('lib/stdSceneWorkState.ts')
    const selected = { id: 'face_expression', label: '얼굴 표정', face_expressions: [{ id: 2, character: '도겸 부인' }] }
    const metadata = { scene_effect_directions: [selected], panel_composition_revision: 'panel-v2', image_effect: 'none' }
    const check = input => sceneHasSavedAeWork({ whipZoom: 1, ...input })
    assert.equal(check({}), false)
    assert.equal(check({ metadata }), true)
    assert.equal(check({ stored: { direction: '새 지시' } }), true)
    const submitted = { scene_effect_directions: [{ face_expressions: [{ character: '도겸 부인', id: 2 }], id: 'face_expression', label: 'Face' }],
        submitted_panel_revision: 'panel-v2', scene_options: sceneWorkOptions(metadata) }
    for (const state of ['queued', 'processing', 'ready'])
        assert.equal(check({ metadata, job: { ...submitted, state } }), false)
    assert.equal(check({ metadata, job: { ...submitted, state: 'failed' } }), true)
    assert.equal(check({ metadata: { ...metadata, scene_effect_directions: [] }, job: { ...submitted, state: 'ready' } }), true)
    assert.equal(check({ metadata: { ...metadata, image_effect: 'zoom_in' }, job: { ...submitted, state: 'ready' } }), true)
})

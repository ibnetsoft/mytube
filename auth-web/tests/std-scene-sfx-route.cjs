const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { createHash } = require('node:crypto')
const ts = require('typescript')

function load(file, imports) {
    const js = ts.transpileModule(readFileSync(join(__dirname, '..', file), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText
    const api = {}
    new Function('require', 'exports', js)(id => {
        if (!Object.hasOwn(imports, id)) throw Error('Unexpected import ' + id)
        return imports[id]
    }, api)
    return api
}

const project = '11111111-1234-4234-8234-000000000001'
const work = { id: '22222222-1234-4234-8234-000000000001', scene_id: '33333333-1234-4234-8234-000000000001', token: '44444444-1234-4234-8234-000000000001' }
const path = `std-projects/${project}/scene-sfx/${work.scene_id}/${work.id}.wav`
const prompt = '짧은 북소리'
const audio = Buffer.alloc(256)
const pending = { prompt, duration_seconds: 1.5, state: 'processing', error: null, retryable: false }
const processing = { scene: 2, can_generate: true, request: pending, asset: null }
const asset = { id: work.id, project_id: project, scene_id: work.scene_id, scene_number: 2, file_name: '씬 2 효과음.wav', asset_type: 'other',
    status: 'uploaded', mime_type: 'audio/wav', file_size: audio.length, created_at: '2026-11-30', metadata: {
        kind: 'generated_sfx', source: 'scene_sfx_editor', audio_role: 'sfx', gcs_bucket: 'fixture', gcs_path: path,
        prompt, requested_duration_seconds: 1.5, duration_seconds: 1.4 } }
const ready = { ...processing, request: null, asset }

class ProviderError extends Error {
    constructor(message, status, retryable, canRegenerate = false) { super(message); Object.assign(this, { status, retryable, canRegenerate }) }
}
function fixture(responses, options = {}) {
    const calls = [], providerCalls = [], uploads = []
    const storage = {
        isGcsConfiguredAsync: async () => true,
        gcsBucketName: () => 'fixture',
        createGcsSignedReadUrl: async ({ bucket, objectPath }) => {
            assert.equal(bucket, 'fixture'); assert.equal(objectPath, path); return 'https://signed.fixture/audio'
        },
        uploadGcsBuffer: async input => { uploads.push(input) },
        ...options.storage,
    }
    const server = load('lib/stdSceneSfxGeneration.ts', {
        'server-only': {}, 'node:crypto': require('node:crypto'), './gcsStorage': storage,
        './supabaseAdmin': { supabaseAdmin: { rpc: async (name, args) => {
            assert.equal(name, 'std_scene_sfx_request')
            assert.equal(args.p_owner, 'owner')
            assert.equal(args.p_project, project); assert.equal(args.p_scene, 2)
            const [action, response] = responses.shift() || []
            assert.equal(args.p_action, action); calls.push(args)
            return { data: typeof response === 'function' ? response(args) : response }
        } } },
        './stdSceneSfxProvider': { SceneSoundProviderError: ProviderError, sceneSoundDuration: () => 1.4,
            generateSceneSound: async (...args) => { providerCalls.push(args); if (options.failure) throw options.failure; return { audio } } },
    })
    const route = load('app/api/std/projects/[projectId]/scene-sfx/route.ts', {
        'next/server': { NextResponse: Response }, '@/lib/stdSceneSfxGeneration': server,
        '@/lib/stdWeb': { requireStdUser: async () => options.denied ? { ok: false, response: new Response(null, { status: 401 }) }
            : { ok: true, requester: { email: 'owner' } } },
    })
    async function request(data, number = '2', id = project) {
        const method = data === undefined ? 'GET' : 'POST'
        const body = typeof data === 'string' ? data : JSON.stringify(data)
        return route[method](new Request('https://fixture.local/scene-sfx?scene=' + encodeURIComponent(number), { method, body }), { params: { projectId: id } })
    }
    return { request, server, calls, providerCalls, uploads }
}

test('session, scene, project id, duration and normalized prompt are validated before any generation', async () => {
    assert.equal((await fixture([], { denied: true }).request({ prompt })).status, 401)
    const f = fixture([])
    for (const data of [null, {}, { prompt: ' ' }, { prompt: 'a'.repeat(2001) }, { prompt, duration_seconds: 0 },
        { prompt, duration_seconds: '1' }, { prompt, duration_seconds: 31 }, { prompt, retry_id: 'unknown' }, 'bad JSON']) {
        assert.equal((await f.request(data)).status, 400)
    }
    assert.equal((await f.request(undefined, '2147483648')).status, 400)
    assert.equal((await f.request(undefined, '2', '0')).status, 404)
    const input = f.server.sceneSfxInput({ prompt: ' ' + prompt.normalize('NFD') + ' ' })
    assert.equal(input.seconds, 3);assert.equal(input.prompt, prompt)
    assert.equal(input.fingerprint, createHash('sha256').update(JSON.stringify(['std_scene_sfx/v1', 'eleven_text_to_sound_v3', prompt, 3])).digest('hex'))
    assert.notEqual(input.fingerprint, f.server.sceneSfxInput({ prompt, duration_seconds: 1 }).fingerprint)
    assert.equal(f.calls.length, 0)
    assert.equal((await fixture([['read', { error:'not_found' }]]).request()).status, 404)
    assert.equal((await fixture([['claim', { error:'locked' }]]).request({ prompt })).status, 409)
})

test('one provider call writes a project WAV, registers measured duration and exposes only playback state', async () => {
    const f = fixture([['claim', { ...processing, work }], ['dispatch', { ...processing, operation: 'dispatched' }], ['finish', args => {
        assert.deepEqual(args.p_result, { bucket: 'fixture', path, size: 256, sha256: createHash('sha256').update(audio).digest('hex'), duration: 1.4 })
        return ready
    }]])
    const saved = await f.request({ prompt, duration_seconds: 1.5 })
    assert.equal(saved.status, 200); assert.match(saved.headers.get('cache-control'), /no-store/)
    const body = await saved.json()
    assert.equal(body.result.url, 'https://signed.fixture/audio'); assert.equal(body.result.asset.id, asset.id)
    assert.equal(body.result.requested_duration_seconds, 1.5); assert.equal(body.result.duration_seconds, 1.4)
    assert.equal(body.work, undefined);assert.equal(body.recover, undefined); assert(!JSON.stringify(body).includes(work.token))
    assert.deepEqual(f.providerCalls, [[prompt, 1.5]]);assert.equal(f.uploads.length, 1);assert.equal(f.uploads[0].objectPath, path)
    for (const [state, status] of [[{ ...processing, asset }, 202], [ready, 200]]) {
        const duplicate = fixture([['claim', state]])
        const res = await duplicate.request({ prompt, duration_seconds: 1.5 })
        assert.equal(res.status, status);assert.equal((await res.json()).result.asset.id, asset.id);assert.deepEqual(duplicate.providerCalls, [])
    }
})

test('ambiguous and definitely unusable provider outcomes keep previous audio with distinct explicit retry permissions', async () => {
    for (const [failure, canRegenerate] of [[new ProviderError('응답 없음', 504, false), false], [new ProviderError('응답 무음', 502, false, true), true]]) {
        const f = fixture([['claim', { ...processing, work }], ['dispatch', { ...processing, operation:'dispatched' }], ['fail', ({ p_result }) => {
            assert.equal(p_result.retryable, false);assert.equal(p_result.no_upload, true);assert.equal(p_result.can_regenerate, canRegenerate)
            return { ...processing, asset, request: { ...pending, state: 'failed', can_regenerate: canRegenerate, error: failure.message } }
        }]], { failure })
        const res = await f.request({prompt})
        assert.equal(res.status, failure.status)
        const body = await res.json()
        assert.equal(body.result.asset.id, asset.id); assert.equal(body.request.can_regenerate, canRegenerate)
        assert.deepEqual(f.uploads, []);assert.equal(f.providerCalls.length, 1)
    }
})

test('a persisted WAV finishes a previously interrupted request on refresh without another provider call', async () => {
    const f = fixture([['read', { ...processing, recover: { ...work, bucket: 'fixture', stale: true } }], ['finish', ready]], { storage: {
        getGcsObjectMetadata: async () => ({ size: audio.length, contentType: 'audio/wav' }), downloadGcsObject: async () => audio,
    } })
    const res = await f.request()
    assert.equal(res.status, 200);assert.equal((await res.json()).result.asset.id, asset.id);assert.deepEqual(f.providerCalls, [])
})

test('expired dispatched operation with missing audio is never replayed, while a missing storage configuration is safe to retry', async () => {
    const terminal = (message, retryable) => ({ ...processing, asset, request: { ...pending, state:'failed', retryable, error:message } })
    const missing = fixture([['read', { ...processing, recover: { ...work, bucket:'fixture', stale:true } }], ['fail', ({p_result}) => {
        assert.equal(p_result.retryable, false);return terminal(p_result.error, false)
    }]], { storage: { getGcsObjectMetadata: async () => { throw Object.assign(new Error(), {code:404}) } } })
    const res = await missing.request()
    assert.equal((await res.json()).request.retryable, false);assert.deepEqual(missing.providerCalls, [])
    const noConfig = fixture([['claim', { ...processing, work }], ['fail', ({p_result}) => {
        assert.equal(p_result.retryable, true);return terminal(p_result.error, true)
    }]], { storage: { isGcsConfiguredAsync:async()=>false } })
    assert.equal((await noConfig.request({prompt})).status, 503);assert.deepEqual(noConfig.providerCalls, [])
})

test('stale corrupt storage is settled separately from a transient storage read failure', async () => {
    const state = { ...processing, asset, recover: { ...work, bucket:'fixture', stale:true } }
    const corrupt = fixture([['read',state],['fail',({p_result}) => {
        assert.equal(p_result.can_regenerate,true);assert.equal(p_result.retryable,false)
        return { ...processing, asset, request:{...pending, state:'failed', can_regenerate:true, error:p_result.error} }
    }]], {storage:{getGcsObjectMetadata:async()=>({size:0,contentType:'audio/wav'})}})
    const result = await (await corrupt.request()).json()
    assert.equal(result.request.state,'failed');assert.equal(result.result.asset.id,asset.id)
    const transient = fixture([['read',state]], {storage:{getGcsObjectMetadata:async()=>{throw Object.assign(new Error(),{code:503})}}})
    const pendingResponse = await transient.request();assert.equal(pendingResponse.status,202)
    assert.equal((await pendingResponse.json()).result.asset.id,asset.id)
})

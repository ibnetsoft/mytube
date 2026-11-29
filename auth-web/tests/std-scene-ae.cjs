
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript')
const projectId = '3fdf20be-170f-4536-a329-fba1f5607b9d'
function load(path, resolver) {
    const exports = {}
    const js = ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: 1, target: 9 } }).outputText
    new Function('exports', 'require', js)(exports, resolver || require)
    return exports
}
function harness({ owned = true, authorized = true } = {}) {
    const jobs = [], scopes = []
    const scenes = [11, 12, 13, 14].map(scene_number => ({ scene_number }))
    const projected = item => ({ id: item.id, scene_number: item.scene_number, ...item.metadata })
    const db = { from(table) {
        const conditions = {}
        const q = {
            select() { return q }, in() { return q }, eq(key, value) { conditions[key] = value; return q },
            order() { return table === 'std_project_scenes' ? Promise.resolve({ data: scenes }) : q },
            range(start, end) { return Promise.resolve({ data: [...jobs].reverse().slice(start, end + 1).map(projected) }) },
            async maybeSingle() {
                if (table === 'std_projects') return { data: owned ? { id: projectId, status: 'completed' } : null }
                return { data: jobs.filter(row => conditions.id === row.id && row.metadata.state === conditions['metadata->>state']).map(projected)[0] }
            },
            async upsert(rows) { for (const row of rows) if (!jobs.some(item => item.id === row.id)) jobs.push(row); return {} },
        }
        return q
    } }
    const stub = {
        'next/server': { NextResponse: Response }, '@/lib/supabaseAdmin': { supabaseAdmin: db },
        '@/lib/stdWeb': { requireStdUser: async () => authorized ? { ok: true, requester: { email: 'owner@test', user: { id: 'owner' } } } : { response: Response.json({}, { status: 401 }) } },
        '@/lib/stdWuxiaPresentation': { isWuxiaMovingtoon: () => true },
        '@/lib/stdProjectAssets': { loadStdProjectAssets: async () => ({ data: [...jobs].reverse() }) },
        '@/lib/stdReviewedPayloadImages': { withReviewedPayloadImages: (project, assets) => assets },
        '@/lib/gcsStorage': { createGcsSignedReadUrl: async ({ objectPath }) => 'https://media.test/' + objectPath },
        '@/lib/stdSceneMedia': { storageSourceForAsset: () => ({ gcsBucket: 'recording', gcsPath: 'voice.wav' }) },
        '@/lib/stdWuxiaNative': { wuxiaStateSource: () => null },
        '@/lib/stdMotionJobStatus': load('lib/stdMotionJobStatus.ts'),
        '@/lib/stdMotionAutomation': { freezeMotionCuts: async (_project, all, _assets, scope) => {
            scopes.push([...scope])
            return { ordered: all.filter(s => scope.has(s.scene_number)).map(s => ({ number: s.scene_number })),
                audio: { id: 'saved-voice', metadata: { sha256: 'voice-hash' } }, motion: { aspect:'16:9', fps:24 }, subtitles: [] }
        } },
    }
    const route = load('app/api/std/projects/[projectId]/scene-ae/route.ts', name => stub[name] || require(name))
    const params = { projectId }
    const url = 'https://studio.test/api/std/projects/' + projectId + '/scene-ae'
    return { jobs, scopes,
        post: edits => route.POST(new Request(url, { method: 'POST', body: JSON.stringify({ edits }) }), { params }),
        get: (clip) => route.GET(new Request(url + (clip ? '?clip=' + clip : '')), { params }) }
}
test('the one-cut save registers 12 only, and the batch save registers only its changes', async () => {
    const h = harness()
    const torch = { scene: 12, direction: '횃불 불꽃만 약하게 흔들기', base: null }
    assert.deepEqual(await (await h.post([torch])).json(), { registered: [12] })
    assert.deepEqual(await (await h.post([torch])).json(), { registered: [] })
    const batch = [{ scene: 11, direction: '줌아웃', base: null }, { scene: 14, direction: '초록 기운 발광', base: null }]
    assert.deepEqual(await (await h.post(batch)).json(), { registered: [11, 14] })
    assert.deepEqual(h.jobs.map(row => row.scene_number), [12, 11, 14])
    assert.deepEqual(h.jobs.map(row => row.metadata.input.scenes.map(scene => scene.number)), [[12], [11], [14]])
    assert.deepEqual(h.scopes, [[12], [12], [11, 14]])
})
test('the latest edit shows its actual activity and the previous playable result until it succeeds', async () => {
    const h = harness()
    await h.post([{ scene: 12, direction: '횃불 흔들기', base: null }])
    h.jobs[0].metadata.state = 'ready'
    h.jobs[0].metadata.result = { gcs_bucket: 'bucket', gcs_path: 'clip12.mp4', effects: ['횃불'] }
    assert.equal((await(await h.get(h.jobs[0].id)).json()).url, 'https://media.test/clip12.mp4')
    await h.post([{ scene: 12, direction: '횃불 아주 약하게 흔들기', base: h.jobs[0].id }])
    h.jobs[1].metadata.state = 'processing'
    h.jobs[1].metadata.current_activity = { scene_number: 12, action: 'AE 컷 렌더', effects: ['불꽃 합성'] }
    const current = (await(await h.get()).json()).scenes[12]
    assert.equal(current.id, h.jobs[1].id)
    assert.equal(current.clip, h.jobs[0].id)
    assert.deepEqual(current.activity.effects, ['불꽃 합성'])
    assert.equal((await h.get(h.jobs[1].id)).status, 404)
    assert.equal((await h.post([{ scene: 12, direction: '오래된 편집', base: h.jobs[0].id }])).status, 409)
})
test('other users cannot edit directions or open clips', async () => {
    assert.equal((await harness({ authorized: false }).get()).status, 401)
    const h = harness({ owned: false })
    assert.equal((await h.post([{ scene: 12, direction: '횃불 흔들기', base: null }])).status, 404)
    assert.deepEqual(h.jobs, [])
})

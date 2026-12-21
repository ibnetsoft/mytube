const test = require('node:test'), assert = require('node:assert/strict')
const { deployOnce, deploymentDecision } = require('../scripts/vercel_production_once.cjs')
const sha = 'a'.repeat(40)
const row = (state, target = 'production') => ({ id: state, name: 'mytube', state, target, meta: { githubCommitSha: sha } })
function fixture(rows = []) {
    const calls = []; let held = false
    return { calls, run: overrides => deployOnce({ sha, branch: 'codex/prepared', apply: true, expectedProduction: 'current',
        project: async () => ({ id: 'prj_qOrtiqRQZdkcuOECm92LxtRQsMZo', accountId: 'team_0t8PZz0wazvv7ojLDxGHYKEw', rootDirectory: 'auth-web', link: { productionBranch: 'main' }, targets: { production: { id: 'current' } } }),
        list: async () => rows,
        create: async body => { calls.push(body); return { id: 'new' } },
        lock: () => { if (held) throw Error('locked'); held = true; return () => { held = false } }, ...overrides }) }
}
test('same SHA reuses ready production or waits for its running build, never builds another', async () => {
    for (const state of ['READY', 'QUEUED', 'INITIALIZING', 'BUILDING']) {
        const f = fixture([row(state)]), result = await f.run()
        assert.equal(result.action, state === 'READY' ? 'reuse' : 'wait'); assert.equal(f.calls.length, 0)
    }
    assert.equal(deploymentDecision([row('READY', null)], sha).action, 'create', 'Preview env must not silently replace production env')
})
test('dry run and main Git path never create; one codex apply creates one exact-SHA deployment', async () => {
    const f = fixture()
    assert.equal((await f.run({ apply: false })).action, 'would-create-once'); assert.equal(f.calls.length, 0)
    assert.equal((await f.run({ branch: 'main' })).action, 'wait-for-git'); assert.equal(f.calls.length, 0)
    assert.equal((await f.run()).action, 'created'); assert.equal(f.calls.length, 1)
    assert.equal(f.calls[0].gitSource.ref, sha); assert.equal(f.calls[0].target, 'production')
    assert.equal(f.calls[0].forceNew, undefined)
})
test('production drift and failed history reads prevent writes and release the lock', async () => {
    const f = fixture()
    await assert.rejects(f.run({ expectedProduction: 'old' }), /Production changed/)
    await assert.rejects(f.run({ list: async () => { throw Error('unavailable') } }), /unavailable/)
    assert.equal(f.calls.length, 0)
    assert.equal((await f.run()).action, 'created')
})
test('concurrent guarded operations cannot schedule two builds', async () => {
    const f = fixture(); let release
    const first = f.run({ list: () => new Promise(resolve => { release = resolve }) })
    await Promise.resolve(); await assert.rejects(f.run(), /locked/)
    release([]); await first; assert.equal(f.calls.length, 1)
})

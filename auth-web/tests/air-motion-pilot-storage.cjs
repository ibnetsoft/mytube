const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript')
const load = require('./load-ts-module.cjs')
function central(bucket) {
    process.env.AIR_MOTION_STORAGE_BUCKET = bucket
    const source = ts.transpileModule(fs.readFileSync('lib/stdAirMotionCentral.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
    const out = {}
    new Function('exports', 'require', source)(out, name => {
        if (name === 'node:crypto') return require(name)
        if (name === './airMotionStorage') return load('lib/airMotionStorage.ts')
        if (name === './stdAirMotionScene') return { SceneMotionError: class extends Error { constructor(message, status) { super(message); this.status = status } } }
        return {}
    })
    return out
}
const previous = process.env.AIR_MOTION_STORAGE_BUCKET
test.after(() => { if (previous === undefined) delete process.env.AIR_MOTION_STORAGE_BUCKET; else process.env.AIR_MOTION_STORAGE_BUCKET = previous })
test('the deployment uses the existing private project bucket without changing public legacy assets', async () => {
    const calls = [], c = central('std-project-assets')
    await c.requirePrivateMotionStorage({ storage: { getBucket: async name => { calls.push(name); return { data: { public: false } } } } })
    assert.deepEqual(calls, ['std-project-assets'])
    await assert.rejects(c.requirePrivateMotionStorage({ storage: { getBucket: async () => ({ data: { public: true } }) } }), error => error.status === 503)
})
test('unapproved bucket configuration fails before a storage request', () => {
    assert.throws(() => central('downloads'), /Unapproved Motion storage bucket/)
})
test('the private bucket rejects old Worker capability while retaining the old transport contract', () => {
    const w = load('lib/airMotionWorker.ts')
    const old = { air_motion: { ...w.airMotionCapability(), transports: ['supabase-scoped/v1'] } }
    process.env.AIR_MOTION_STORAGE_BUCKET = 'std-project-assets'
    assert.equal(w.supportsCentralMotion(old), false)
    assert.equal(w.supportsCentralMotion({ air_motion: { ...old.air_motion, transports: [...old.air_motion.transports, 'supabase-private-assets/v1'] } }), true)
    process.env.AIR_MOTION_STORAGE_BUCKET = 'content-assets'
    assert.equal(w.supportsCentralMotion(old), true)
})
test('scoped bundle validation accepts only known buckets and exact project/hash paths', () => {
    const w = load('lib/airMotionWorker.ts'), plan = 'a'.repeat(64), bundle = 'b'.repeat(64)
    const value = { contract: 'air_motion_job/v1', renderer: w.AIR_MOTION_RENDERER, qualification: 'reviewed_sources', project_id: 'project', plan_sha256: plan, bundle_sha256: bundle, bundle: { storage_bucket: 'std-project-assets', storage_path: `std-projects/project/air-motion/inputs/${plan}/${bundle}.zip` } }
    assert.equal(w.assertMotionJobInput(value), value)
    assert.throws(() => w.assertMotionJobInput({ ...value, bundle: { ...value.bundle, storage_bucket: 'downloads' } }))
    assert.throws(() => w.assertMotionJobInput({ ...value, project_id: 'foreign' }))
})

const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript')
const load = require('./load-ts-module.cjs')
const long = { version: 1, mode: 'longform', aspect_ratio: '16:9' }, vertical = { version: 1, mode: 'shorts', aspect_ratio: '9:16' }
function fixture() {
    const state = { logged: true, owner: true, conflict: false, writes: [] }
    const project = { id: 'fixture', status: 'in_progress', submitted_at: null, updated_at: '2026-12-06T00:00:00Z', project_payload: {
        script: 'approved words', subtitles: [{ text: 'unchanged', start: 0, end: 3 }], audio_url: 'approved.wav',
        render_settings: { bgm_volume: .2, subtitle_pos_y: 6, std_template_text_layers: [{ text: 'editable', y: 80 }], std_template_overlay_gcs: { bucket: 'test', path: 'old.png' } },
    } }
    const db = { from(table) {
        assert.equal(table, 'std_projects')
        let update, filters = []
        const chain = { select() { return chain }, update(value) { update = value; return chain },
            eq(key, value) { filters.push([key, value]); return chain }, is(key, value) { filters.push([key, value]); return chain },
            async maybeSingle() {
                assert(filters.some(([k, v]) => k === 'employee_email' && v === 'owner'))
                if (!update) return { data: state.owner ? structuredClone(project) : null }
                assert(filters.some(([k,v]) => k === 'updated_at' && v === project.updated_at))
                assert(filters.some(([k,v]) => k === 'submitted_at' && v === null))
                if (state.conflict) return { data: null }
                state.writes.push(update); Object.assign(project, update); return { data: { id: project.id, updated_at: project.updated_at } }
            } }
        return chain
    } }
    const deps = { 'next/server': { NextResponse: Response }, '@/lib/supabaseAdmin': { supabaseAdmin: db },
        '@/lib/stdWeb': { requireStdUser: async () => state.logged ? { ok: true, requester: { email: 'owner' } } : { response: Response.json({}, { status: 401 }) } } }
    const route = {}
    new Function('exports', 'require', ts.transpileModule(fs.readFileSync('app/api/std/projects/[projectId]/output-format/route.ts','utf8'), { compilerOptions: { module: 1, target: 9 } }).outputText)(route, key => deps[key] || load(key.replace('@/','') + '.ts'))
    return { state, project, put: (body = { output_format: vertical, base: long }) => route.PUT(new Request('https://fixture.invalid/output-format', { method: 'PUT', body: JSON.stringify(body) }), { params: { projectId: 'fixture' } }) }
}

test('owner saves only output settings, retaining speech/audio/authored layout and prior overlay', async () => {
    const f = fixture(), before = structuredClone(f.project.project_payload)
    const response = await f.put(), result = await response.json()
    assert.equal(response.status, 200); assert.deepEqual(result.output_format, vertical)
    for (const key of ['script', 'subtitles', 'audio_url']) assert.deepEqual(f.project.project_payload[key], before[key])
    const settings = f.project.project_payload.render_settings
    assert.equal(settings.bgm_volume, .2); assert.equal(settings.subtitle_pos_y, 6)
    assert.deepEqual(settings.std_template_text_layers, before.render_settings.std_template_text_layers)
    assert.equal(settings.std_template_overlay_gcs, null)
    assert.deepEqual(settings.output_format_history[0].template_overlay_gcs, before.render_settings.std_template_overlay_gcs)
    assert.equal(f.state.writes.length, 1)
    assert.equal((await f.put()).status, 409, 'stale editor cannot restore old output')
})

test('authentication, ownership, submission lock, validation, and write conflicts protect existing work', async () => {
    const f = fixture(); f.state.logged = false; assert.equal((await f.put()).status, 401)
    f.state.logged = true; f.state.owner = false; assert.equal((await f.put()).status, 404)
    f.state.owner = true; f.project.submitted_at = 'now'; assert.equal((await f.put()).status, 409)
    f.project.submitted_at = null; f.project.status = 'approved'; assert.equal((await f.put()).status, 409)
    f.project.status = 'in_progress'; assert.equal((await f.put({ output_format: { ...vertical, aspect_ratio: '16:9' }, base: long })).status, 400)
    assert.equal((await f.put({ output_format: vertical })).status, 400)
    f.state.conflict = true; assert.equal((await f.put()).status, 409); assert.equal(f.state.writes.length, 0)
})

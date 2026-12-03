const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript')
const load = require('./load-ts.cjs')
const deletion = load(path.resolve(__dirname, '../lib/stdSubtitleDeletion.ts'))
const rows = [1,2,3,4,5].map(index => ({ id: `line-${index}`, scene_number: 10, text: `대사 ${index}` }))

test('actual PATCH rejects legacy scene deletion and forged one-line authorization before any write', async () => {
  const routeExports = {}, reads = []
  const stubs = {
    '@/lib/stdWeb': { requireStdUser: async () => ({ ok: true, requester: { email: 'fixture@example.invalid' } }) },
    '@/lib/stdProjectEditPolicy': { canEditStdProject: () => true },
    '@/lib/stdSubtitleSaveContext': { readSubtitleSaveContext: read => read() },
    '@/lib/stdSubtitleDeletion': deletion,
    '@/lib/supabaseAdmin': { supabaseAdmin: {
      rpc: async name => {
        reads.push(name)
        assert.equal(name, 'std_subtitle_save_context')
        return { error: null, data: { id: 'fixture', employee_email: 'fixture@example.invalid', status: 'in_progress', project_payload: { subtitles: rows } } }
      },
      from: () => assert.fail('Rejected deletion must stop before further database reads or any writes'),
    } },
    'next/server': { NextResponse: { json: (body, options = {}) => ({ status: options.status || 200, json: async () => body }) } },
  }
  const file = path.resolve(__dirname, '../app/api/std/projects/[projectId]/route.ts')
  new Function('exports', 'require', ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText)(routeExports, name => stubs[name] || {})
  for (const keys of [undefined, [deletion.subtitleDeletionRowKey(rows[2])]]) {
    const body = { render_settings_scope: 'subtitle', project_payload: { subtitles: [] },
      deleted_subtitle_scene_numbers: [10], ...(keys ? { deleted_subtitle_row_keys: keys } : {}) }
    const request = new Request('https://fixture.invalid/api/std/projects/fixture', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    const response = await routeExports.PATCH(request, { params: { projectId: 'fixture' } })
    assert.equal(response.status, 409)
    assert.match((await response.json()).error, /차단했습니다/)
  }
  assert.equal(reads.length, 2)
})

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const crypto = require('node:crypto')
const projectId = '00000000-0000-4000-8000-000000000101'
const sourceId = '00000000-0000-4000-8000-000000000102'
const bytes = Buffer.from('fixture-image-bytes'), sha = crypto.createHash('sha256').update(bytes).digest('hex')

function fixture() {
    const project = { id: projectId, employee_email: 'owner@example.invalid', status: 'in_progress' }
    const scene = { id: 'scene', project_id: projectId, scene_number: 7, scene_title: 'fixture', scene_text: 'untouched speech', video_prompt: 'untouched prompt', updated_at: '2026-12-02T01:00:00Z', metadata: {} }
    const image = { id: sourceId, project_id: projectId, scene_number: 7, asset_type: 'image', status: 'assigned', metadata: { sha256: sha } }
    const state = { project, scene, image, runs: [], jobs: [], auth: true, email: project.employee_email, expected: true, revisionOnSecondRead: false, reads: 0 }
    function query(table) {
        let filters = [], mode = '', insert
        const result = () => {
            let rows = table === 'std_projects' ? [project] : table === 'std_project_scenes' ? [scene] : table==='std_ai_chat_production_runs'?state.runs:[image, ...state.jobs]
            rows = rows.filter(row => filters.every(([key, value, op]) => {
                const actual = key === 'metadata->>kind' ? row.metadata?.kind : row[key]
                return op === 'in' ? value.includes(actual) : actual === value
            }))
            if (table === 'std_project_scenes' && state.revisionOnSecondRead && ++state.reads >= 2) rows = rows.map(row => ({ ...row, updated_at: 'changed' }))
            if (mode === 'insert') {
                if (state.jobs.some(row => row.id === insert.id)) return { error: { code: '23505' }, data: null }
                const added = { ...insert, created_at: '2026-12-02T01:01:00Z', updated_at: '2026-12-02T01:01:00Z' }
                state.jobs.unshift(added)
                return { data: added }
            }
            return { data: rows }
        }
        return {
            select() { return this }, eq(key, value) { filters.push([key, value]); return this }, in(key, value) { filters.push([key, value, 'in']); return this },
            or() { return this }, order() { return this }, limit() { return this }, insert(value) { mode = 'insert'; insert = value; return this },
            maybeSingle: async () => { const r = result(); return r.error ? r : { data: r.data[0] || null } }, single: async () => result(),
            then(resolve, reject) { return Promise.resolve(result()).then(resolve, reject) },
        }
    }
    const modules = {
        './shoppingMotionPreservation':require('./load-ts-module.cjs')('lib/shoppingMotionPreservation.ts'),
        './stdFlowAllScenes': require('./load-ts-module.cjs')('lib/stdFlowAllScenes.ts'),
        '@/lib/stdSceneVideoSource': {sceneVideoSourceProject:p=>p,withSceneVideoSourceReviews:p=>p},
        'next/server': { NextResponse: Response },
        '@/lib/stdWeb': { requireStdUser: async () => state.auth ? { ok: true, requester: { email: state.email, user: { id: 'owner' } } } : { ok: false, response: Response.json({ error: 'auth' }, { status: 401 }) } },
        '@/lib/supabaseAdmin': { supabaseAdmin: { from: query, rpc: async (_name, args) => { assert.equal(args.p_owner, project.employee_email); assert.deepEqual(args.p_numbers, [7]); return { data: project } } } },
        '@/lib/stdScenePanelSource': { scenePanelSource: () => state.expected ? { image, fingerprint: 'fixture-source' } : null },
        '@/lib/stdSceneMedia': { storageSourceForAsset: () => ({ gcsBucket: 'fixture', gcsPath: 'source.png' }) },
        '@/lib/gcsStorage': { getGcsObjectMetadata: async () => ({ size: bytes.length, contentType: 'image/png' }), downloadGcsObjectViaSignedUrl: async () => ({ buffer: bytes }) },
        '@/lib/stdContentIdentity': {assetContentIdentity:()=>({project_id:projectId,script_sha256:'fixture'})},
        '@/lib/stdWuxiaClips': {canEditWuxiaClip:status=>status==='in_progress',wuxiaClipStates:()=>[]},
        '@/lib/stdWuxiaPresentation': {isWuxiaMovingtoon:()=>false},
    }
    const route = {}
    const source = fs.readFileSync('lib/stdSceneVideoRequests.ts', 'utf8')
    new Function('exports', 'require', ts.transpile(source, { module: 1, target: 9 }))(route, name => modules[name] || require(name))
    route.GET=route.readPromptRequest;route.POST=route.submitPromptRequest
    const body = { scene_number: 7, image_url: `/api/std/projects/${projectId}/assets/file?assetId=${sourceId}`, instructions: 'Cross arms and blink', existing_prompt: 'preserve user draft', duration: 5, aspect: '16:9', camera: 'fixed' }
    const request = (method, data = body) => route[method](new Request(`https://fixture/api/std/projects/${projectId}/video-prompt?scene=7`, { method, ...(method === 'GET' ? {} : { body: JSON.stringify(data) }) }), { params: { projectId } })
    const generate=()=>route.submitPromptRequest(new Request(`https://fixture/api/std/projects/${projectId}/scene-video`,{method:'POST',body:JSON.stringify(body)}),{params:{projectId}},true)
    return { state, body, request,generate, route }
}

test('prompt request is authenticated, owner scoped and idempotent without changing script/media', async () => {
    const { state, request } = fixture()
    const before = JSON.stringify(state.scene)
    state.auth = false
    assert.equal((await request('POST')).status, 401)
    state.auth = true; state.email = 'other@example.invalid'
    assert.equal((await request('POST')).status, 404)
    state.email = state.project.employee_email
    assert.equal((await request('POST')).status, 202)
    assert.equal((await request('POST')).status, 200)
    assert.equal(state.jobs.length, 1)
    assert.equal(state.jobs[0].metadata.input.source.sha256, sha)
    assert.equal(state.jobs[0].metadata.kind, 'scene_video_prompt')
    assert.equal(JSON.stringify(state.scene), before)
    assert.equal((await (await request('GET')).json()).job.state, 'queued')
})
test('rejects unsupported source, stale scene, invalid controls, spoofed image and bad bytes', async () => {
    for (const change of [f => { f.state.expected = false }, f => { f.state.revisionOnSecondRead = true },
        f => { f.body.camera = 'invented' }, f => { f.body.image_url = 'https://attacker.invalid/source.png' },
        f => { f.body.image_url = `https://attacker.invalid/api/std/projects/${projectId}/assets/file?assetId=${sourceId}` },
        f => { f.state.image.metadata.sha256 = '0'.repeat(64) }]) {
        const f = fixture(); change(f)
        assert((await f.request('POST')).status >= 400)
        assert.equal(f.state.jobs.length, 0)
    }
})
test('results stay candidates and changed scene versions hide stale text', async () => {
    const { state, request } = fixture()
    await request('POST')
    Object.assign(state.jobs[0].metadata, { state: 'ready', result: { prompt: 'candidate only' } })
    assert.equal((await (await request('GET')).json()).job.result.prompt, 'candidate only')
    state.scene.updated_at = 'changed'
    const result = (await (await request('GET')).json()).job
    assert.equal(result.state, 'stale')
    assert.equal(result.result, null)
    assert.equal(state.scene.video_prompt, 'untouched prompt')
    assert.equal(state.scene.scene_text, 'untouched speech')
})

test('source limitations reach the UI only for the current failed request', async () => {
    const {state,request}=fixture()
    await request('POST')
    Object.assign(state.jobs[0].metadata,{state:'failed',validation:{source_observation:'Source pixels',limitations:['Visible arm needs review']}})
    assert.deepEqual((await (await request('GET')).json()).job.validation.limitations,['Visible arm needs review'])
    assert.equal((await (await request('GET')).json()).job.result,null)
    state.scene.updated_at='changed'
    assert.equal((await (await request('GET')).json()).job.validation,null)
})

test('one generation request freezes prompt instructions and source without publishing a mock clip',async()=>{
    const {state,generate}=fixture()
    assert.equal((await generate()).status,202)
    const meta=state.jobs[0].metadata
    assert.equal(meta.kind,'scene_video_generation')
    assert.equal(state.jobs[0].mime_type,'application/vnd.air.scene-video-generation-flow+json')
    assert.equal(meta.input.provider,'flow')
    assert.equal(meta.input.quality_policy,'anatomy_identity_required_quality_notes_allowed/v1')
    assert.equal(meta.input.source.sha256,sha)
    assert.equal(meta.input.instructions,'Cross arms and blink')
    assert.equal(meta.clip_id,undefined)
    assert.equal((await generate()).status,200)
    assert.equal(state.jobs.length,1)
    assert.equal(state.scene.video_prompt,'untouched prompt')
})

test('Flow refuses unsupported length and unowned, duplicate, or excessive references before enqueue',async()=>{
 for(const change of [b=>b.duration=10,b=>b.reference_asset_ids=['00000000-0000-4000-8000-000000000099'],b=>b.reference_asset_ids=['bad'],b=>b.reference_asset_ids=Array(3).fill('00000000-0000-4000-8000-000000000099')]){
  const f=fixture();change(f.body);assert((await f.generate()).status>=400);assert.equal(f.state.jobs.length,0)
 }
})

test('fresh apparel Shorts requests prepare eyes without source masks in both prompt and generation paths',async()=>{
 for(const generate of [false,true]) {
  const f=fixture()
  f.state.project.project_payload={render_settings:{output_format:{version:1,mode:'shorts',aspect_ratio:'9:16'}},structure:{shopping_asset_plan:{contract:'shopping_asset_plan/v1',garment_kind:'tops'}}}
  f.body.aspect='9:16';f.body.instructions='Only a small eye gaze return; keep the model and garment fixed.'
  assert.equal((await (generate?f.generate():f.request('POST'))).status,202)
  const input=f.state.jobs[0].metadata.input
  assert.equal(input.shopping_motion_preservation,null)
  assert.equal(input.shopping_motion_policy.prepare_from_current_source,true)
  assert.equal(input.source.sha256,sha)
  assert.equal(f.state.image.metadata.shopping_motion_preservation,undefined)
 }
 const f=fixture();await f.generate()
 assert.equal(Object.hasOwn(f.state.jobs[0].metadata.input,'shopping_motion_policy'),false)
})


test('internal full production enqueues only under its current owned lease and stops cancellation',async()=>{
 const f=fixture(),run={id:'run',owner_email:f.state.project.employee_email,project_id:projectId,lease_token:'lease',state:'running',stage:'postproduction',cancel_requested:false,plan:{settings:{script:{production_mode:'flow_all_scenes'}}}};f.state.runs.push(run);f.state.auth=false
 const send=()=>f.route.submitPromptRequest(new Request('https://fixture/api/std/projects/'+projectId+'/scene-video',{method:'POST',body:JSON.stringify(f.body)}),{params:{projectId}},true,{context:{},project:f.state.project,assets:[f.state.image],batchId:run.id,productionRun:{...run}})
 let response=await send();assert.equal(response.status,202);assert.equal(f.state.jobs[0].metadata.production_run_id,run.id)
 assert.equal(f.state.jobs[0].metadata.input.execution_contract,'flow_chrome_python/v1')
 f.state.jobs=[];run.cancel_requested=true;response=await send();assert.equal(response.status,409);assert.equal(f.state.jobs.length,0)
 run.cancel_requested=false;run.owner_email='another-owner';response=await send();assert.equal(response.status,409);assert.equal(f.state.jobs.length,0)
})

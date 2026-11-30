
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript')
const projectId = '3fdf20be-170f-4536-a329-fba1f5607b9d'
function load(path, resolver) {
    const exports = {}
    const js = ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: 1, target: 9, esModuleInterop: true } }).outputText
    new Function('exports', 'require', js)(exports, resolver || require)
    return exports
}
const effectText = () => load('lib/stdEffectText.ts', name =>
    name === './stdEffectTextStyles' ? load('lib/stdEffectTextStyles.ts') : require(name))
function harness({ owned = true, authorized = true, selected = [] } = {}) {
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
        '@/lib/stdSceneEffectChoice': require('./load-ts-module.cjs')('lib/stdSceneEffectChoice.ts'),
        '@/lib/stdEffectText': effectText(),
        '@/lib/stdSceneWhip': load('lib/stdSceneWhip.ts'),
        '@/lib/stdBrushGlyphsServer': load('lib/stdBrushGlyphsServer.ts', name =>
            name === './stdBrushGlyphs' ? load('lib/stdBrushGlyphs.ts') : require(name)),
        '@/lib/stdEditorBubbles': load('lib/stdEditorBubbles.ts', name => name === './stdWuxiaGraphic'
            ? { wuxiaTextLines: text => [text] } : require('../lib/wuxiaBubblePresets.json')),
        '@/lib/stdMotionAutomation': { freezeMotionCuts: async (_project, all, _assets, scope) => {
            scopes.push([...scope])
            return { ordered: all.filter(s => scope.has(s.scene_number)).map(s => ({ number: s.scene_number, start: 1, end: 3, editor_effect_directions: selected, source_kind: s.scene_number === 13 ? 'video' : 'image' })),
                audio: { id: 'saved-voice', metadata: { sha256: 'voice-hash' } }, motion: { aspect:'16:9', fps:24 }, subtitles: [
                    { scene_number: 12, editor_row: 4, text: '뭐지?', dialogue_kind: 'dialogue', dialogue_speaker: '서진', start: 1.2, end: 1.5 },
                    { scene_number: 12, editor_row: 5, text: '뭐지?', dialogue_kind: 'dialogue', dialogue_speaker: '도겸', start: 2, end: 2.5 },
                ] }
        } },
    }
    const route = load('app/api/std/projects/[projectId]/scene-ae/route.ts', name => stub[name] || require(name))
    const params = { projectId }
    const url = 'https://studio.test/api/std/projects/' + projectId + '/scene-ae'
    return { jobs, scopes,
        post: edits => route.POST(new Request(url, { method: 'POST', body: JSON.stringify({ edits }) }), { params }),
        get: (clip) => route.GET(new Request(url + (clip ? '?clip=' + clip : '')), { params }) }
}
test('a saved picker direction reaches AE separately from the editable narration and a change can render alone', async () => {
    const selected=[{kind:'direction',id:'glow',label:'글로우',x:.26,y:.52,at:.47,note:'불씨만'}]
    const h=harness({selected})
    await h.post([{scene:12,direction:'기존 지시',base:null}])
    assert.equal(h.jobs[0].metadata.direction,'기존 지시')
    assert.match(h.jobs[0].metadata.input.editor_direction,/기존 지시\n글로우.*47%.*26%, 52%.*불씨만/)
    assert.deepEqual((await (await h.get()).json()).scenes[12].scene_effect_directions,selected)
    selected.splice(0)
    assert.deepEqual(await (await h.post([{scene:12,base:h.jobs[0].id,retry:true}])).json(),{registered:[12]})
    assert.equal(h.jobs[1].metadata.input.editor_direction,'기존 지시')
})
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

test('bubble styles remain bound to the selected utterance and survive later text-only saves', async () => {
    const h = harness()
    const choices = [{ row: 4, style: 'thought_radial', text: '뭐지?', center: [.33, .27] },
        { row: 5, style: 'whisper', text: '뭐지?', center: [.6, .34], tail: [.77, .48] }]
    assert.deepEqual(await (await h.post([{ scene: 12, base: null, bubble_choices: choices }])).json(), { registered: [12] })
    const first = h.jobs[0]
    const frozen = first.metadata.input.editor_bubbles
    assert.equal(first.metadata.input.editor_direction, '')
    assert.deepEqual(frozen.bubbles.map(c => [c.style,c.speaker,Math.round(c.start_seconds*10)]),
        [['thought_radial','서진',2],['whisper','도겸',10]])
    assert.equal(frozen.bubbles[0].geometry.rays.length,110)
    assert.deepEqual(frozen.bubbles[1].geometry.dash,[12,8])
    assert.deepEqual((await (await h.get()).json()).scenes[12].bubble_choices, choices)
    await h.post([{ scene: 12, direction: '줌아웃', base: first.id }])
    assert.deepEqual(h.jobs[1].metadata.input.editor_bubbles, frozen)
    const mismatched = await h.post([{ scene: 11, base: null, bubble_choices: [choices[0]] }])
    assert.equal(mismatched.status, 400)
    const cleared = await h.post([{ scene: 12, base: h.jobs[1].id, bubble_choices: [] }])
    assert.equal(cleared.status, 200)
    assert.equal(h.jobs[2].metadata.input.editor_bubbles, undefined)
})

test('effect typography freezes editable brush paths, timing and motion for only the changed scenes', async () => {
    const h = harness()
    const {NEW_EFFECT_TEXT} = effectText()
    const typed = {...NEW_EFFECT_TEXT, start: 1.60, duration:.65, motion:'down', angle:22, size:.25}
    const plain = {...typed, start:0, text:'콰앙', preset:'ink'}
    const wrong = await h.post([{scene: 11, base:null, effect_texts:[{...typed,start:2}]}])
    assert.equal(wrong.status,400)
    assert.deepEqual(await (await h.post([{scene: 11, base:null, effect_texts:[typed]},
        {scene: 14, base:null, effect_texts:[plain]}])).json(),{registered:[11,14]})
    const spec=h.jobs[0].metadata.input.editor_typography
    assert.equal(spec.items[0].vector,true)
    assert.equal(spec.items[0].paths.length,9)
    assert.deepEqual(spec.items[0].offset,[0,-72])
    assert.ok(Math.abs(spec.items[0].duration-.4)<.00001)
    assert.equal(h.jobs[1].metadata.input.editor_typography.items[0].vector,false)
    assert.deepEqual((await (await h.get()).json()).scenes[11].effect_texts,[typed])
    await h.post([{scene:11, base:h.jobs[0].id, direction:'줌인'}])
    assert.deepEqual(h.jobs[2].metadata.input.editor_typography,spec)
    await h.post([{scene:11, base:h.jobs[2].id, effect_texts:[]}])
    assert.equal(h.jobs[3].metadata.input.editor_typography,undefined)
})

test('new Korean sounds in the brush preset freeze real contours instead of the bold text layer', async () => {
    const h = harness()
    const {NEW_EFFECT_TEXT} = effectText()
    const targets=['휙','콰앙','챙','힣']
    assert.deepEqual(await (await h.post([{scene: 11, base:null,
        effect_texts:targets.map(text=>({...NEW_EFFECT_TEXT,text}))}])).json(),{registered:[11]})
    const frozen=h.jobs[0].metadata.input.editor_typography.items
    assert.deepEqual(frozen.map(entry=>entry.text),targets)
    assert(frozen.every(entry=>entry.vector && entry.paths.length > 0))
    assert.notDeepEqual(frozen[0].paths,frozen[1].paths)
    assert.equal((await (await h.get()).json()).scenes[11].effect_text_outline_version,1)
})

test('each lettering preset freezes its own geometry and paint in AE job input', async () => {
    const h = harness()
    const {NEW_EFFECT_TEXT}=effectText()
    const {EFFECT_TEXT_STYLES}=load('lib/stdEffectTextStyles.ts')
    const result=await h.post([{scene: 11, base:null, effect_texts:EFFECT_TEXT_STYLES.map(style=>({
        ...NEW_EFFECT_TEXT,text:'콰앙',preset:style.id,color:style.color,
    }))}])
    assert.equal(result.status,200)
    const frozen=h.jobs[0].metadata.input.editor_typography.items
    assert.deepEqual(frozen.map(i=>i.preset),['brush_glow','ink','speed','impact','metal','aura','echo'])
    assert(frozen.slice(2).every(i=>i.vector && i.paint.length>2))
    assert.notDeepEqual(frozen[2].paths,frozen[3].paths)
    assert(frozen[4].paint.some(p=>p.paths?.length && /^#[0-9a-f]{6}$/.test(p.fill)))
    assert(frozen[6].paint.some(p=>p.offset))
    assert.deepEqual((await (await h.get()).json()).scenes[11].effect_texts.map(i=>i.preset),frozen.map(i=>i.preset))
})

test('fast pan freezes the four-frame move and preserves saved selection until explicitly cleared', async () => {
    const h=harness()
    const effects=[{scene:11,base:null,whip_pan:{direction:'left_right',start:.33,seconds:.16}},
        {scene:12,base:null,whip_pan:{direction:'down_up',start:.5,seconds:.22}}]
    const wrong=await h.post([{scene:13,base:null,whip_pan:effects[0].whip_pan}])
    assert.equal(wrong.status,400)
    assert.deepEqual(await (await h.post(effects)).json(),{registered:[11,12]})
    const spec=h.jobs[0].metadata.input.editor_whip_pan
    assert.deepEqual(spec,{version:1,direction:'left_right',fps:24,start_frame:8,move_frames:4})
    assert.deepEqual((await(await h.get()).json()).scenes[12].whip_pan,effects[1].whip_pan)
    await h.post([{scene:11,base:h.jobs[0].id,direction:'빛 추가'}])
    assert.deepEqual(h.jobs[2].metadata.input.editor_whip_pan,spec)
    await h.post([{scene:11,base:h.jobs[2].id,whip_pan:null}])
    assert.equal(h.jobs[3].metadata.input.editor_whip_pan,undefined)
    const late=await h.post([{scene:14,base:null,whip_pan:{...effects[0].whip_pan,start:1.98}}])
    assert.equal(late.status,400)
})

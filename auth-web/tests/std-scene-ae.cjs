
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript')
const projectId = '3fdf20be-170f-4536-a329-fba1f5607b9d'
function load(path, resolver) {
    const exports = {}
    const js = ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: 1, target: 9, esModuleInterop: true } }).outputText
    new Function('exports', 'require', js)(exports, resolver || require)
    return exports
}
const effectText = () => require('./load-ts-module.cjs')('lib/stdEffectText.ts')
const faceExpression = () => require('./load-ts-module.cjs')('lib/stdFaceExpression.ts')
function harness({ owned = true, authorized = true, selected = [], assets = [], aspect = '16:9', wuxia = true, optedIn = false, entryEffect, faceArt, faceVideo = false, motionByScene = {}, dbJson = value=>JSON.parse(JSON.stringify(value)) } = {}) {
    const jobs = [], scopes = [], drafts = new Map()
    const scenes = [11, 12, 13, 14].map(scene_number => ({ scene_number, metadata: {
        ...(entryEffect && scene_number === 12 ? { transition_effect:entryEffect } : {}), ...motionByScene[scene_number],
    } }))
    const project = {id:projectId,status:'review_requested',updated_at:'version',scene_ae_editing:optedIn,
        project_payload:{image_style:wuxia ? 'wuxia_webtoon' : 'korean_webtoon'}}
    const projected = item => ({ id: item.id, scene_number: item.scene_number, ...item.metadata,
        whip_zoom_end: item.metadata.input?.editor_whip_pan?.zoom_end,
        expression_input:item.metadata.input?.editor_face_expression, face_motion_input:item.metadata.input?.editor_face_motion })
    const db = { async rpc(name, params) {
        if (name === 'std_scene_ae_project') return {data: owned ? project : null}
        if (name === 'std_scene_ae_history') return {data:{motion:[], latest:[...jobs].reverse().filter((r,i,all)=>all.findIndex(v=>v.scene_number===r.scene_number)===i)}}
        assert.equal(name,'std_commit_scene_ae_requests')
        const registered=[], saved={}
        if (!owned) return {data:{error:'not_found'}}
        for (const item of params.p_batch) {
            const base=[...jobs].reverse().find(row=>row.scene_number===item.scene)?.id || null
            if (base!==item.base || (drafts.get(item.scene)?.revision||null)!==item.draft_revision) return {data:{error:'stale'}}
        }
        for (const item of params.p_batch) {
            if (params.p_mode==='draft') {
                const next={...drafts.get(item.scene),...dbJson(item.fields),revision:require('crypto').randomUUID()}
                drafts.set(item.scene,next); saved[item.scene]=next
            } else {
                if (item.job) {jobs.push(dbJson(item.job));registered.push(item.scene)}
                drafts.delete(item.scene)
            }
        }
        return {data:{success:true,registered,drafts:saved}}
    }, from(table) {
        const conditions = {}
        const q = {
            select() { return q }, in() { return q }, eq(key, value) { conditions[key] = value; return q },
            order() { return table === 'std_project_scenes' ? Promise.resolve({ data: scenes.map(scene=>({...scene,metadata:{...scene.metadata,scene_ae_draft:drafts.get(scene.scene_number)}})) }) : q },
            not() {return Promise.resolve({data:[...drafts].map(([scene_number,draft])=>({scene_number,draft}))})},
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
        './stdSceneRecording': { needsSceneRecording: () => false },
        './stdFaceExpression': faceExpression(),
        '@/lib/stdFaceExpression': faceExpression(),
        './stdScenePanelSource': { scenePanelSource: () => faceArt },
        './stdFaceMotionFreeze': require('./load-ts-module.cjs')('lib/stdFaceMotionFreeze.ts'),
        '@/lib/stdFaceMotionFreeze': require('./load-ts-module.cjs')('lib/stdFaceMotionFreeze.ts'),
        './stdSceneWorkState': require('./load-ts-module.cjs')('lib/stdSceneWorkState.ts'),
        '@/lib/stdSceneSoundWork': { loadSceneSoundWork: async () => ({}) },
        '@/lib/stdSceneDirectionSyncServer': { loadSceneDirectionState: async () => ({ project_id:projectId, scenes:[], assets:[] }) },
        './stdSceneAeDeliveryAudio': require('./load-ts-module.cjs')('lib/stdSceneAeDeliveryAudio.ts'),
        'next/server': { NextResponse: Response }, '@/lib/supabaseAdmin': { supabaseAdmin: db },
        '@/lib/stdWeb': { requireStdUser: async () => authorized ? { ok: true, requester: { email: 'owner@test', user: { id: 'owner' } } } : { response: Response.json({}, { status: 401 }) } },
        '@/lib/stdWuxiaPresentation': require('./load-ts-module.cjs')('lib/stdWuxiaPresentation.ts'),
        '@/lib/stdSceneAeEditing': require('./load-ts-module.cjs')('lib/stdSceneAeEditing.ts'),
        '@/lib/stdSceneAeRevisions': require('./load-ts-module.cjs')('lib/stdSceneAeRevisions.ts'),
        '@/lib/stdProjectAssets': { loadStdProjectAssets: async () => ({ data: [...assets,...jobs].reverse() }) },
        '@/lib/stdReviewedPayloadImages': { withReviewedPayloadImages: (project, assets) => assets },
        '@/lib/gcsStorage': { createGcsSignedReadUrl: async ({ objectPath }) => 'https://media.test/' + objectPath },
        '@/lib/stdSceneMedia': { storageSourceForAsset: () => ({ gcsBucket: 'recording', gcsPath: 'voice.wav' }) },
        '@/lib/stdWuxiaNative': { wuxiaStateSource: () => null, timedBoundarySource: require('./load-ts-module.cjs')('lib/stdWuxiaNative.ts').timedBoundarySource },
        '@/lib/stdMotionJobStatus': load('lib/stdMotionJobStatus.ts'),
        '@/lib/stdSceneEffectChoice': require('./load-ts-module.cjs')('lib/stdSceneEffectChoice.ts'),
        '@/lib/stdEffectDuration': require('./load-ts-module.cjs')('lib/stdEffectDuration.ts'),
        '@/lib/stdPanelRenderReceipt': require('./load-ts-module.cjs')('lib/stdPanelRenderReceipt.ts'),
        '@/lib/stdEffectText': effectText(),
        '@/lib/stdSceneWhip': require('./load-ts-module.cjs')('lib/stdSceneWhip.ts'),
        '@/lib/stdBrushGlyphsServer': require('./load-ts-module.cjs')('lib/stdBrushGlyphsServer.ts'),
        '@/lib/stdEditorBubbles': load('lib/stdEditorBubbles.ts', name => name === './stdWuxiaGraphic'
            ? { wuxiaTextLines: text => [text] } : require('../lib/wuxiaBubblePresets.json')),
        '@/lib/stdMotionAutomation': { freezeMotionCuts: async (_project, all, _assets, scope) => {
            scopes.push([...scope])
            return { ordered: all.filter(s => scope.has(s.scene_number)).map(s => ({ number: s.scene_number, start: 1, end: 3, editor_effect_directions: selected, source_kind: faceVideo || s.scene_number === 13 ? 'video' : 'image',source:{id:'asset-'+s.scene_number},prepared_direction:{fit:'contain'} })),
                audio: { id: 'saved-voice', metadata: { sha256: 'voice-hash' } }, motion: { aspect, fps:24 }, subtitles: [
                    { scene_number: 12, editor_row: 4, text: '뭐지?', dialogue_kind: 'dialogue', dialogue_speaker: '서진', start: 1.2, end: 1.5 },
                    { scene_number: 12, editor_row: 5, text: '뭐지?', dialogue_kind: 'dialogue', dialogue_speaker: '도겸', start: 2, end: 2.5 },
                ] }
        } },
    }
    stub['@/lib/stdSceneAeQueue']=load('lib/stdSceneAeQueue.ts',name=>stub[name]||require(name))
    const route = load('app/api/std/projects/[projectId]/scene-ae/route.ts', name => stub[name] || require(name))
    const params = { projectId }
    const url = 'https://studio.test/api/std/projects/' + projectId + '/scene-ae'
    return { jobs, scopes, scenes,
        put: edits => route.PUT(new Request(url,{method:'PUT',body:JSON.stringify({edits})}),{params}),
        post: edits => route.POST(new Request(url, { method: 'POST', body: JSON.stringify({ edits }) }), { params }),
        get: (clip) => route.GET(new Request(url + (clip ? '?clip=' + clip : '')), { params }) }
}
test('blue save only persists the draft; explicit AE requests use the checked order and latest draft and deduplicate retries',async()=>{
    const h=harness(), choice={scene:12,base:null,draft_revision:null,direction:'약한 충격'}
    const draft=await (await h.put([choice])).json()
    assert.deepEqual(h.jobs,[]); assert.equal(draft.drafts[12].direction,'약한 충격')
    const loaded=await (await h.get()).json(); assert.deepEqual(loaded.drafts,draft.drafts)
    const submit=[{scene:14,base:null,draft_revision:null,request_render:true},{scene:12,base:null,draft_revision:draft.drafts[12].revision,request_render:true}]
    assert.deepEqual(await (await h.post(submit)).json(),{registered:[14,12]})
    assert.deepEqual(h.jobs.map(j=>j.scene_number),[14,12]); assert.equal(h.jobs[1].metadata.direction,'약한 충격')
    assert.deepEqual((await(await h.get()).json()).drafts,{})
    assert.deepEqual(await (await h.post(submit)).json(),{registered:[]})
    assert.deepEqual(await (await h.post(h.jobs.map(j=>({scene:j.scene_number,base:j.id,draft_revision:null,request_render:true})))).json(),{registered:[]})
})

test('structured mouth and eye controls freeze separate frame ranges and require matching render evidence', async () => {
    const sha = 'a'.repeat(64)
    const common = { kind: 'direction', note: '', x: .5, y: .5, at: 0 }
    const faceArt = { fingerprint: sha, image: { metadata: { sha256: sha } } }
    const selected = [
        { ...common, id: 'editor_mouth_motion', label: '입모양 움직임', face_motion: [
            { character: '서진', source_fingerprint: sha, mouth: [.45, .52, .55, .61], dialogue: [{ row: 4, text: '뭐지?' }] },
        ] },
        { ...common, id: 'editor_eye_blink', label: '눈 깜빡임', face_motion: [
            { character: '서진', source_fingerprint: sha, left: [.38, .3, .46, .39], right: [.53, .3, .6, .39], start: .25, duration: .2 },
        ] },
    ]
    const h = harness({ selected, faceArt })
    const request = { scene: 12, base: null, request_render: true }
    const response = await h.post([request])
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
    const input = h.jobs[0].metadata.input.editor_face_motion
    assert.equal(h.jobs[0].metadata.input.editor_direction, '')
    assert.deepEqual(input.cues.map(cue => cue.ranges), [
        [{ start_frame: 5, end_frame: 12 }], [{ start_frame: 6, end_frame: 11 }],
    ])
    h.jobs[0].metadata.state = 'ready'
    h.jobs[0].metadata.result = { gcs_path: 'test.mp4', gcs_bucket: 'media' }
    assert.equal((await (await h.get()).json()).scenes[12].state, 'failed')
    h.jobs[0].metadata.result.editor_face_motion = { version: 1, cues: input.cues.map(cue => ({
        ...cue, source_sha256: sha, patches: Array(cue.speech ? 3 : 2).fill(sha),
        render_review: { passed: true, reason: 'visual evidence', frame_sha256: sha },
    })) }
    const status = (await (await h.get()).json()).scenes[12]
    assert.equal(status.state, 'ready')
    assert.equal(status.revision_counts.presets.editor_mouth_motion, 1)
    assert.equal(status.revision_counts.presets.editor_eye_blink, 1)
    selected[0].face_motion[0].dialogue = [{ row: 5, text: '뭐지?' }]
    const stale = harness({ selected, faceArt })
    assert.match((await (await stale.post([request])).json()).error, /대사가 변경되었습니다/)
})

test('existing video and still-art mouth coordinates return HTTP 409 without registering a job', async () => {
    const sha='a'.repeat(64), selected=[{kind:'direction',id:'editor_mouth_motion',label:'입모양 움직임',note:'',x:.5,y:.5,at:0,
        face_motion:[{character:'서진',source_fingerprint:sha,mouth:[.45,.52,.55,.61],dialogue:[{row:4,text:'뭐지?'}]}]}]
    for (const wuxia of [false,true]) {
        const h=harness({selected,faceArt:{fingerprint:sha,image:{metadata:{sha256:sha}}},faceVideo:true,wuxia,optedIn:true})
        const response=await h.post([{scene:12,base:null,request_render:true}])
        assert.equal(response.status,409); assert.match((await response.json()).error,/기존 영상/)
        assert.deepEqual(h.jobs,[])
    }
})

test('opted-in fantasy scene queues only the requested cut with its actual incoming source', async () => {
    const h=harness({wuxia:false,optedIn:true,entryEffect:'wipe_up'})
    assert.deepEqual(await (await h.post([{scene:12,base:null,request_render:true}])).json(),{registered:[12]})
    const input=h.jobs[0].metadata.input
    assert.equal(input.ae_playbook,'scene_editor_ae/v1')
    assert.deepEqual(input.incoming_transition,{effect:'wipe_up',previous:11,asset:{id:'asset-11'},kind:'image',duration:2,fit:'contain'})
    assert.deepEqual(input.scenes.map(s=>s.number),[12])
    assert.equal((await harness({wuxia:false}).post([{scene:12,base:null,request_render:true}])).status,400)
})

test('freezes the exact source and face clock and hides a purported result without matching AE evidence', async () => {
    const fingerprint='b'.repeat(64), sha='c'.repeat(64)
    const face = {id:3,character:'한서아',center:[.67,.29],source_fingerprint:fingerprint,window:{start:.75,duration:.5}}
    const selected = [{kind:'direction',id:'face_expression',label:'얼굴 표정',note:'',x:.67,y:.29,at:0,face_expression:face}]
    const art = {fingerprint,image:{id:'asset-12',metadata:{sha256:sha}}}
    const h = harness({selected,faceArt:art})
    const request = {scene:12,base:null,request_render:true}
    assert.equal((await harness({selected,faceArt:{...art,fingerprint:'d'.repeat(64)}}).post([request])).status,400)
    assert.deepEqual(await (await h.post([request])).json(),{registered:[12]})
    const job = h.jobs[0]
    const input = {version:1,id:3,character:'한서아',center:[.67,.29],start_frame:18,end_frame:30,state_id:null,source_sha256:sha}
    assert.deepEqual(job.metadata.input.editor_face_expression,input)
    assert.equal(job.metadata.input.editor_direction,'')
    job.metadata.state = 'ready'
    job.metadata.result = {gcs_path:'face.mp4',gcs_bucket:'clips'}
    assert.equal((await (await h.get()).json()).scenes[12].state,'failed')
    assert.equal((await h.get(job.id)).status,404)
    job.metadata.result.editor_face_expression={...input,reviewed:true,patch_sha256:'e'.repeat(64)}
    assert.equal((await (await h.get()).json()).scenes[12].state,'ready')
    assert.equal((await h.get(job.id)).status,200)
})

test('one request freezes all expression changes and requires a receipt for every target and frame window', async () => {
    const fingerprint='b'.repeat(64), sha='c'.repeat(64)
    const person={id:3,character:'강유진',center:[.35,.24],source_fingerprint:fingerprint,window:{start:.25,duration:.25}}
    const other={...person,id:5,character:'한서아',center:[.67,.29],window:{start:.75,duration:.75}}
    const again={...person,id:5,window:{start:1,duration:.75}}
    const selected = [{kind:'direction',id:'face_expression',label:'얼굴 표정',note:'',x:.35,y:.24,at:0,
        face_expressions:[again,person,other]}]
    const art = {fingerprint,image:{id:'asset-12',metadata:{sha256:sha}}}
    const h = harness({selected,faceArt:art})
    assert.deepEqual(await (await h.post([{scene:12,base:null,request_render:true}])).json(),{registered:[12]})
    const job = h.jobs[0]
    const input = job.metadata.input.editor_face_expression
    assert.equal(input.version,2)
    assert.deepEqual(input.cues.map(x=>[x.character,x.id,x.start_frame,x.end_frame]),
        [['강유진',3,6,12],['한서아',5,18,36],['강유진',5,24,42]])
    assert.deepEqual(h.jobs.map(x=>x.scene_number),[12])
    const receipts = input.cues.map(cue=>({...cue,reviewed:true,patch_sha256:'e'.repeat(64)}))
    const result = {gcs_path:'face.mp4',gcs_bucket:'clips',editor_face_expression:{version:2,cues:receipts.slice(0,2)}}
    Object.assign(job.metadata,{state:'ready',result})
    assert.equal((await h.get(job.id)).status,404)
    result.editor_face_expression.cues=[receipts[0],{...receipts[1],center:receipts[0].center},receipts[2]]
    assert.equal((await h.get(job.id)).status,404)
    result.editor_face_expression.cues=receipts
    assert.equal((await h.get(job.id)).status,200)
})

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
test('a duration-only change queues a new scene revision and a retry preserves its identity', async () => {
    const shake={kind:'direction',id:'impact_shake',label:'충격 흔들림',x:.5,y:.5,at:.29,note:'',duration_seconds:.6}
    const h=harness({selected:[shake]})
    const request=(base)=>h.post([{scene:12,base,request_render:true}])
    assert.deepEqual(await (await request(null)).json(),{registered:[12]})
    assert.equal(h.jobs[0].metadata.input.scenes[0].editor_effect_directions[0].duration_seconds,.6)
    assert.match(h.jobs[0].metadata.input.editor_direction,/지속시간 0\.6초/)
    shake.duration_seconds=.8
    assert.deepEqual(await (await request(h.jobs[0].id)).json(),{registered:[12]})
    assert.notEqual(h.jobs[1].metadata.fingerprint,h.jobs[0].metadata.fingerprint)
    assert.deepEqual(await (await request(h.jobs[1].id)).json(),{registered:[]})
})
test('a timed outgoing wipe freezes the actual next scene and requires that boundary to exist', async()=>{
    const selected=[{kind:'direction',id:'object_wipe',label:'오브젝트 와이프',x:.5,y:.5,at:.8,note:'',duration_seconds:.75}]
    const art={scene_number:13,asset_type:'image',id:'next-art',status:'assigned'}
    const h=harness({selected,assets:[art]})
    assert.deepEqual(await (await h.post([{scene:12,base:null,request_render:true}])).json(),{registered:[12]})
    assert.deepEqual(h.jobs[0].metadata.input.boundary,{scene:13,asset:art})
    assert.equal((await h.post([{scene:14,base:null,request_render:true}])).status,400)
    assert.equal(h.jobs.length,1)
})

test('outgoing duration uses the reviewed next artwork and respects held sources', ()=>{
    const {timedBoundarySource} = require('./load-ts-module.cjs')('lib/stdWuxiaNative.ts')
    const row = {scene_number:2,cut_id:'B',source_image_sha256:'b'.repeat(64),gcs_bucket:'art',gcs_path:'new.png'}
    const structure = {scenes:[row]}
    const project = {project_payload:{structure}}
    const previous = {id:'old-image',metadata:{gcs_path:'old.png'}}
    assert.equal(timedBoundarySource(project,2,previous).metadata.gcs_path,'new.png')
    structure.excluded_image_cut_ids=['B']
    assert.equal(timedBoundarySource(project,2,previous),null)
    const pkg = {scenes:[{scene_id:'S02',states:[{asset_id:'s1',sha256:row.source_image_sha256,
        gcs_bucket:'art',gcs_path:'held.png',anatomy_hold:{decision:'failed'}}]}]}
    structure.wuxia_ae_package=pkg
    assert.throws(()=>timedBoundarySource(project,2,previous),/해부학/)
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

test('custom lettering survives draft save and JSONB reordering, including a retry without a duplicate job', async()=>{
    const reorder=value=>Array.isArray(value)?value.map(reorder):value && typeof value==='object'
        ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,reorder(value[key])])):value
    const h=harness({dbJson:reorder}), {NEW_EFFECT_TEXT}=effectText()
    const items=[{...NEW_EFFECT_TEXT,text:'빛',preset:'ink',color:'#CC1133',outline:{color:'#FEC700',width:17,enabled:true},
        gradient:{direction:'diagonal',endColor:'#34BBDD'}}]
    const draft=await (await h.put([{scene:12,base:null,effect_texts:items}])).json()
    const expected={...items[0],color:'#cc1133',outline:{enabled:true,color:'#fec700',width:17},gradient:{direction:'diagonal',endColor:'#34bbdd'}}
    assert.deepEqual(draft.drafts[12].effect_texts,[expected])
    const replay={scene:12,base:null,draft_revision:draft.drafts[12].revision,request_render:true}
    assert.deepEqual(await (await h.post([replay])).json(),{registered:[12]})
    const frozen=h.jobs[0].metadata.input.editor_typography.items[0]
    assert.equal(frozen.vector,true)
    assert.equal(frozen.scale,expected.size*1920/600)
    assert.ok(frozen.paths.length>1)
    const [outline,fill]=frozen.paint
    assert.deepEqual(outline,{role:'glyph-outline',stroke:'#fec700',width:17})
    assert.equal(fill.fill,'#cc1133');assert.equal(fill.gradient.endColor,'#34bbdd')
    const points=frozen.paths.flat()
    assert.deepEqual(fill.gradient.start,[Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1]))])
    assert.deepEqual(fill.gradient.end,[Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))])
    assert.deepEqual((await(await h.get()).json()).scenes[12].effect_texts,[expected])
    assert.deepEqual(await(await h.post([replay])).json(),{registered:[]})
    assert.deepEqual(await(await h.post([{scene:12,base:null,effect_texts:[expected]}])).json(),{registered:[]})
    const changed={...expected,outline:{...expected.outline,enabled:false},gradient:{...expected.gradient,direction:'horizontal'}}
    assert.deepEqual(await(await h.post([{scene:12,base:h.jobs[0].id,effect_texts:[changed]}])).json(),{registered:[12]})
    assert.notEqual(h.jobs[1].metadata.fingerprint,h.jobs[0].metadata.fingerprint)
    assert.equal(h.jobs[1].metadata.input.editor_typography.items[0].paint.some(p=>p.role==='glyph-outline'),false)
})

test('checks lettering appearance fields before writing',async()=>{
    const h=harness(),{NEW_EFFECT_TEXT}=effectText()
    for(const [change,error] of [
        [{color:'red'},'채움 색상'],[{fillMode:'custom'},'채움 방식'],[{outline:null},'외곽선'],
        [{outline:{enabled:true,color:'#ffffff',width:40.1}},'외곽선'],
        [{outline:{enabled:'no',color:'red',width:0}},'외곽선'],
        [{gradient:null},'그라데이션'],[{gradient:{direction:'up',endColor:'#aabbcc'}},'그라데이션'],
        [{gradient:{direction:'vertical',endColor:'#abc'}},'그라데이션'],
    ]){
        const res=await h.put([{scene:12,base:null,effect_texts:[{...NEW_EFFECT_TEXT,...change}]}])
        assert.equal(res.status,400);assert.match((await res.json()).error,new RegExp(error))
    }
    assert.deepEqual(await(await h.get()).json().then(r=>r.drafts),{})
})

test('point captions persist in mixed effect lists, use the actual aspect and do not change narration or duplicate a replay', async () => {
    const { NEW_POINT_CAPTION, NEW_EFFECT_TEXT, effectTextPose } = effectText()
    const reorder = v => Array.isArray(v) ? v.map(reorder) : v && typeof v === 'object'
        ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,reorder(v[k])])) : v
    for (const aspect of ['16:9', '9:16']) {
        const h = harness({ aspect, dbJson:reorder })
        const text = '처음 보는 장면\n두 번째 기회'
        const caption = { ...NEW_POINT_CAPTION, text:text.normalize('NFD').replace('\n','\r\n'), animation:'pop',
            start:1.25, duration:3.2, color:'#FFEE11', x:0, y:1, size:.18 }
        const settings = [NEW_EFFECT_TEXT, caption]
        const saved = await (await h.put([{scene:12,base:null,effect_texts:settings}])).json()
        assert.equal(saved.drafts[12].effect_texts[1].text, text)
        assert.equal(h.jobs.length,0)
        const submit = {scene:12,base:null,draft_revision:saved.drafts[12].revision,request_render:true}
        assert.deepEqual(await (await h.post([submit])).json(),{registered:[12]})
        const input = h.jobs[0].metadata.input
        assert.deepEqual(input.subtitles.map(s => s.text), ['뭐지?', '뭐지?'])
        const [legacy, item] = input.editor_typography.items
        assert.equal(legacy.kind,undefined);assert.equal(legacy.caption,undefined);assert.equal(legacy.paths.length,9)
        assert.equal(item.kind,'point_caption');assert.deepEqual(item.caption.lines.map(l=>l.text),text.split('\n'))
        assert.equal(item.caption.width,aspect==='9:16'?1080:1920)
        assert.equal(item.caption.height,aspect==='9:16'?1920:1080)
        assert.equal(item.duration,.75);assert.equal(item.caption.keys.at(-1).t,.75);assert.equal(item.caption.keys.at(-1).opacity,0)
        assert.equal(item.scale,1);assert.equal(item.paint.find(p=>p.role==='glyph-fill').fill,'#ffee11')
        assert.equal(item.paint.find(p=>p.role==='glyph-outline').stroke,'#141722')
        assert(item.caption.lines[0].bounds[3] < item.caption.lines[1].bounds[1]);assert(item.paths.length>10)
        const peak = item.caption.keys.find(k=>k.scale>1)
        assert(peak);assert.ok(Math.abs(effectTextPose(item,item.start+peak.t).scale-peak.scale)<1e-8)
        assert.equal(effectTextPose(item,0).opacity,0);assert.equal(effectTextPose(item,2.1).opacity,0)
        const edge = item.caption.lines.flatMap(l=>[l.bounds[0],l.bounds[2]])
        const width = item.caption.width, border = item.outline.width/2
        assert(item.x*width+(Math.min(...edge)-border)*peak.scale >= width*.05 - .02)
        assert(item.x*width+(Math.max(...edge)+border)*peak.scale <= width*.95 + .02)
        assert.deepEqual(await (await h.post([submit])).json(),{registered:[]})
        const reloaded = (await (await h.get()).json()).scenes[12].effect_texts
        assert.equal(reloaded[1].text,text);assert.equal(reloaded[1].duration,3.2)
        const changed = {...reloaded[1],animation:'slide_up'}
        assert.deepEqual(await (await h.post([{scene:12,base:h.jobs[0].id,effect_texts:[NEW_EFFECT_TEXT,changed]}])).json(),{registered:[12]})
        assert(h.jobs[1].metadata.input.editor_typography.items[1].caption.keys[0].dy>0)
    }
})

test('point caption validation and automatic wrapping use the bundled font for Korean and Latin', async () => {
    const { NEW_POINT_CAPTION, NEW_EFFECT_TEXT }=effectText(), h = harness({aspect:'9:16'})
    const base = {...NEW_POINT_CAPTION,text:'직접 입력한 자막'}
    for(const change of [{text:''},{text:'가'.repeat(49)},{text:'첫 줄\n\n끝 줄'},{text:'첫 줄\n둘째 줄\n셋째 줄'},
        {animation:'drift'},{preset:'speed'},{size:.25},{duration:12.01},{motion:'down'}]) {
        const res=await h.put([{scene:12,base:null,effect_texts:[{...base,...change}]}])
        assert.equal(res.status,400);assert.match((await res.json()).error,/포인트 자막/)
    }
    assert.equal((await h.put([{scene:12,base:null,effect_texts:[{...NEW_EFFECT_TEXT,text:'전통 효과글자\n두 번째 줄'}]}])).status,400)
    assert.equal((await h.post([{scene:12,base:null,effect_texts:[{...base,start:1.92}]}])).status,400)
    assert.equal((await h.post([{scene:12,base:null,effect_texts:[{...base,text:'지원되지 않는 🦊'}]}])).status,400)
    const text='가나다라마 바다를 건넌다고 해도 길을 잃지 않을 거야'
    const latin='ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMNOPQRSTUVWXYZ'.slice(0,48)
    const items=[{...base,text,animation:'fade'},{...base,text:latin,animation:'slide_up'}]
    assert.deepEqual(await (await h.post([{scene:12,base:null,effect_texts:items}])).json(),{registered:[12]})
    const [words,letters]=h.jobs[0].metadata.input.editor_typography.items
    for(const [item,expected] of [[words,text],[letters,latin]]) {
        assert.equal(item.caption.lines.length,2)
        assert.equal(item.caption.lines.map(l=>l.text).join('').replace(/ /g,''), expected.replace(/ /g,''))
        assert(item.paths.flat().every(([x,y])=>Number.isFinite(x)&&Number.isFinite(y)))
        assert(item.caption.lines.every(l=>l.bounds[2]-l.bounds[0]<1080*.9))
    }
    assert.equal(words.caption.keys[0].dy,0);assert.equal(words.caption.keys[0].scale,1)
})

test('custom face paint is independent of decoration and outline-only edits retain preset fills',async()=>{
    const h=harness(), {NEW_EFFECT_TEXT}=effectText()
    const {EFFECT_TEXT_STYLES}=load('lib/stdEffectTextStyles.ts')
    const items=EFFECT_TEXT_STYLES.map(s=>({...NEW_EFFECT_TEXT,text:'쿵',preset:s.id,color:'#ac09f3'}))
    assert.deepEqual(await(await h.post([{scene:12,base:null,effect_texts:items}])).json(),{registered:[12]})
    const old=h.jobs[0].metadata.input.editor_typography.items
    assert.ok(old.every(i=>!('outline' in i)&&!('gradient' in i)&&!('fillMode' in i)&&!(i.paint||[]).some(p=>p.role)))
    assert.equal(old[1].vector,false)
    const outlined=items.map(i=>({...i,outline:{enabled:true,color:'#341256',width:30}}))
    await h.post([{scene:12,base:h.jobs[0].id,effect_texts:outlined}])
    const mid=h.jobs[1].metadata.input.editor_typography.items
    assert.equal(mid[4].paint.filter(p=>p.paths).length,old[4].paint.filter(p=>p.paths).length)
    assert.equal(mid[5].paint.find(p=>p.role==='glyph-fill').fill,old[5].paint.at(-1).fill)
    assert.equal(mid[6].paint.find(p=>p.role==='glyph-fill').opacity,old[6].paint.at(-1).opacity)
    const custom=items.map(i=>({...i,fillMode:'solid',outline:{enabled:false,color:'#aaaaaa',width:1},
        gradient:{direction:'vertical',endColor:'#505050'}}))
    await h.post([{scene:12,base:h.jobs[1].id,effect_texts:custom}])
    for(const i of h.jobs[2].metadata.input.editor_typography.items){
        const faces=i.paint.filter(p=>p.role==='glyph-fill'), face=faces[0]
        assert.equal(faces.length,1);assert.equal(face.fill,'#ac09f3');assert.equal(face.gradient.endColor,'#505050')
        assert.equal(face.gradient.start[0],face.gradient.end[0]);assert.ok(face.gradient.end[1]>face.gradient.start[1])
        assert.ok(!i.paint.some(p=>p.role==='glyph-outline'||p.role!=='glyph-fill'&&p.gradient))
    }
    const metal=h.jobs[2].metadata.input.editor_typography.items[4]
    assert.equal(metal.paint.filter(p=>p.paths).length,1) // sparkles remain; old palette bands would mask the gradient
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
    assert.deepEqual(spec,{version:2,direction:'left_right',fps:24,start_frame:8,move_frames:4})
    assert.deepEqual((await(await h.get()).json()).scenes[12].whip_pan,effects[1].whip_pan)
    await h.post([{scene:11,base:h.jobs[0].id,direction:'빛 추가'}])
    assert.deepEqual(h.jobs[2].metadata.input.editor_whip_pan,spec)
    await h.post([{scene:11,base:h.jobs[2].id,whip_pan:null}])
    assert.equal(h.jobs[3].metadata.input.editor_whip_pan,undefined)
    const late=await h.post([{scene:14,base:null,whip_pan:{...effects[0].whip_pan,start:1.98}}])
    assert.equal(late.status,400)
    const slow = {direction:'left_right',start:.33,seconds:1}
    assert.equal((await h.post([{scene:14,base:null,whip_pan:slow}])).status,200)
    assert.deepEqual(h.jobs[4].metadata.input.editor_whip_pan,{...spec,move_frames:24})
    assert.deepEqual((await(await h.get()).json()).scenes[14].whip_pan,slow)
})

test('left-side zoom changes a saved pan on re-render and matches the preview framing', async () => {
    const motionByScene = { 11: {image_effect:'zoom_in', motion_speed:1.5} }
    const h = harness({ wuxia:false, optedIn:true, motionByScene })
    const whip_pan = {direction:'left_right',start:.33,seconds:1}
    assert.equal((await h.post([{scene:11,base:null,whip_pan}])).status,200)
    const zoomPan = h.jobs[0]
    assert.deepEqual(zoomPan.metadata.input.editor_whip_pan,
        {version:3,direction:'left_right',fps:24,start_frame:8,move_frames:24,zoom_end:1.06})
    assert.equal((await(await h.get()).json()).scenes[11].whip_zoom_end,1.06)

    const { sceneWhipZoom, whipFraming } = require('./load-ts-module.cjs')('lib/stdSceneWhip.ts')
    const zoomEnd = sceneWhipZoom({metadata:motionByScene[11]},false)
    const frames = [0,.5,1].map(at=>whipFraming(1672,941,1920,1080,whip_pan.direction,at,zoomEnd))
    assert.deepEqual(frames[0],whipFraming(1672,941,1920,1080,whip_pan.direction,0))
    assert.ok(frames[2].left < frames[1].left && frames[1].left < frames[0].left)
    assert.ok(Math.abs(frames[1].width/frames[0].width-1.03) < 1e-9)
    assert.ok(Math.abs(frames[2].height/frames[0].height-1.06) < 1e-9)

    h.scenes[0].metadata.image_effect = 'none'
    assert.deepEqual(await(await h.post([{scene:11,base:zoomPan.id,request_render:true}])).json(),{registered:[11]})
    assert.equal(h.jobs[1].metadata.input.editor_whip_pan.version,2)
    assert.deepEqual(h.jobs[1].metadata.whip_pan,whip_pan)
})

test('delivered cut audio requires the master, recording, unchanged source chain and matching cut window',()=>{
    const {bindDeliveredSceneAudio}=require('./load-ts-module.cjs')('lib/stdSceneAeDeliveryAudio.ts')
    const sha='a'.repeat(64), voice='b'.repeat(64), source='c'.repeat(64), prevSha='d'.repeat(64)
    const master={id:'master',file_name:'final.mp4',metadata:{sha256:sha,audio_asset_id:'voice',gcs_bucket:'archive',gcs_path:'master.mp4',job_id:'job',
        scene_revision:{contract:'operator_ae_scene_revision/v1',output_sha256:sha,previous_final_asset_id:'prior',previous_final_sha256:prevSha,scene_updates:[]},
        review:{render_sha256:sha,final_voice_sha256:voice}}}
    const versions=new Map([['prior',{id:'prior',metadata:{sha256:prevSha,job_id:'job'}}]])
    const receipt={master:{asset_id:'master',sha256:sha,render_version:14},scenes:[{number:1,start_ms:0,end_ms:2604}]}
    const audio={id:'voice',metadata:{sha256:voice}},cut={number:1,start:0,end:2.586,source:{metadata:{sha256:source}}}
    const result={number:1,source_execution_sha256:source,sha256:source,review:{render_sha256:source}}
    const bind=(scene=cut,recording=audio,provenance=result)=>bindDeliveredSceneAudio(master,versions,receipt,recording,scene,provenance,24)
    assert.equal(bind().voice_sha256,voice);assert.equal(bind().master.metadata.sha256,sha);assert.equal(bind().end_ms,2604)
    assert.equal(bind({...cut,end:2.69}),null);assert.equal(bind({...cut,end:2.63}),null);assert.equal(bind({...cut,start:.1}),null)
    assert.equal(bind(cut,{...audio,id:'stale'}),null);assert.equal(bind(cut,{...audio,metadata:{sha256:prevSha}}),null)
    assert.equal(bind(cut,audio,{...result,source_execution_sha256:prevSha}),null)
    assert.equal(bind({...cut,wuxia_timeline:{states:[{clip:{}}]}}),null)
    master.metadata.scene_revision.scene_updates=[{scene_number:1}];assert.equal(bind(),null)
    master.metadata.scene_revision.scene_updates=[];versions.clear();assert.equal(bind(),null)
})


test('toolbar caption styles survive the real draft parser and freeze the selected font and background', async () => {
    const { NEW_POINT_CAPTION } = effectText(), h = harness()
    const style = require('./load-ts-module.cjs')('lib/stdPointCaptionStyle.ts')
    const caption = { ...NEW_POINT_CAPTION, text:'상단에서 편집한 문구', ...style.pointCaptionToolbarPatch(NEW_POINT_CAPTION, {
        subFontFamily:'BinggraeMelona-Bold', subFontWeight:'700', subFontSize:'6.2', subBgStrip:true,
        subBgColor:'#112233', subBgOpacity:'.35', subTextColor:'#00ffaa', subStrokeWidth:'9' }) }
    const saved = await (await h.put([{scene:12,base:null,effect_texts:[caption]}])).json()
    assert.equal(saved.drafts[12].effect_texts[0].captionStyle.fontFamily,'BinggraeMelona-Bold')
    const result = await h.post([{scene:12,base:null,draft_revision:saved.drafts[12].revision,request_render:true}])
    assert.equal(result.status,200)
    const frozen=h.jobs[0].metadata.input.editor_typography.items[0]
    assert.equal(frozen.captionStyle.fontFamily,'BinggraeMelona-Bold')
    assert.equal(frozen.paint[0].role,'caption-background')
    assert.equal(frozen.paint[0].opacity,.35)
    assert(frozen.paths.length > 0)
    assert.equal(frozen.paint.find(p=>p.role==='glyph-outline').width,9)
    assert.deepEqual(h.jobs[0].metadata.input.subtitles.map(row=>row.text),['뭐지?','뭐지?'])
})

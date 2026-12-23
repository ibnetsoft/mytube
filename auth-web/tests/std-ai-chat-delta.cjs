const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript')
function load(file, dependencies = {}) {
    const exported = {}
    new Function('exports', 'require', ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: 1, target: 9 } }).outputText)(exported,
        name => name in dependencies ? dependencies[name] : require(name))
    return exported
}
const snapshot = load('lib/stdAiChatSnapshot.ts'), delta = load('lib/stdAiChatDeltaServer.ts')
const requestId = '11111111-1111-4111-8111-111111111111', actionId = '22222222-2222-4222-8222-222222222222'
const blank = () => ({ messages: [], tasks: {}, actions: [], state: 'idle' })
function fixture(count = 60) {
    const queries = [], now = '2026-12-21T00:00:00Z', row = { id: requestId, owner_email: 'owner@test', mode: 'script_generate', state: 'completed', attempt: 1,
        context: { project_title: 'Project', direction: 'protected direction' }, receipt: { settings: { confirmed: true } },
        progress: { result: { script: '대본'.repeat(30000), sha256: 'a'.repeat(64) }, timeline: [{ detail: 'verified' }] }, created_at: now, updated_at: now, poll_revision:'revision-one' }
    const tables = {
        std_ai_chat_messages: Array.from({ length: count }, (_, i) => ({ seq: i + 1, role: 'assistant', text: '대화'.repeat(200), request_id: requestId, owner_email: 'owner@test', created_at: now })),
        std_ai_chat_requests: [row, { ...row, id: '33333333-3333-4333-8333-333333333333', owner_email: 'other@test' }],
        std_ai_chat_worker_owners: [], std_ai_chat_project_links: [], std_ai_chat_image_links: [],
    }
    const db = { from(table) {
        const filters = [], record = { table }; let order, limit
        const query = { select: columns => {record.columns=columns;return query}, eq: (key, value) => { filters.push(x => x[key] === value); return query },
            in: (key, values) => { filters.push(x => values.includes(x[key])); return query },
            not: (key, _, values) => { const omitted = values.slice(1, -1).split(','); filters.push(x => !omitted.includes(x[key])); return query },
            lt: (key, value) => { record.lt = value; filters.push(x => x[key] < Number(value)); return query },
            gt: (key, value) => { record.gt = value; filters.push(x => x[key] > Number(value)); return query },
            gte: (key, value) => { filters.push(x => x[key] >= Number(value)); return query },
            lte: (key, value) => { filters.push(x => x[key] <= Number(value)); return query },
            order: (key, options) => { order = [key, options.ascending]; record.ascending = options.ascending; return query },
            limit: value => { limit = value; return query },
            then: (resolve, reject) => Promise.resolve().then(() => {
                queries.push(record); let rows = (tables[table] || []).filter(row => filters.every(filter => filter(row)))
                if (order) rows = [...rows].sort((a, b) => (a[order[0]] < b[order[0]] ? -1 : a[order[0]] > b[order[0]] ? 1 : 0) * (order[1] ? 1 : -1))
                rows=limit?rows.slice(0,limit):rows
                rows=rows.map(row=>Object.fromEntries(record.columns.split(',').map(k=>[k,row[k]])))
                record.bytes=Buffer.byteLength(JSON.stringify(rows))
                return { data: structuredClone(rows), error: null }
            }).then(resolve, reject),
        }; return query
    } }
    const rpcs=[]
    db.rpc=async(name,p)=>{
        rpcs.push(name)
        if(name==='std_ai_chat_read_links')return {data:{projects:tables.std_ai_chat_project_links.filter(r=>r.owner_email===p.p_owner&&p.p_sources.includes(r.source_request_id)),images:tables.std_ai_chat_image_links.filter(r=>r.owner_email===p.p_owner&&p.p_requests.includes(r.request_id))},error:null}
        assert.equal(name,'std_ai_chat_read_head')
        let query=db.from('std_ai_chat_messages').select('seq,role,text,request_id,attempt,created_at').eq('owner_email',p.p_owner).order('seq',{ascending:p.p_after!==null}).limit(60)
        if(p.p_before!==null)query=query.lt('seq',p.p_before)
        if(p.p_after!==null)query=query.gt('seq',p.p_after)
        const messages=(await query).data,ids=[...new Set([...messages.map(m=>m.request_id),...p.p_include])]
        const history=(await db.from('std_ai_chat_requests').select('id,poll_revision').eq('owner_email',p.p_owner).in('id',ids)).data
        const active=(await db.from('std_ai_chat_requests').select('id,poll_revision').eq('owner_email',p.p_owner).not('state','in','(completed,failed,interrupted,result_failed,cancelled)').limit(1)).data
        const actions=(await db.from('std_ai_chat_requests').select('id,poll_revision').eq('owner_email',p.p_owner).eq('mode','version').in('parent_request_id',ids).order('created_at',{ascending:false}).limit(60)).data
        return {data:{messages,ids,history,active,actions,pairing:[],workers:[]},error:null}
    }
    class DeliveryError extends Error {}
    const server = load('lib/stdAiChatServer.ts', Object.fromEntries([
        ['./supabaseAdmin', { supabaseAdmin: db }], ['./stdWeb', { requireStdUser: async () => ({ ok: true, requester: { email: 'owner@test' } }) }],
        ['./stdAiChatSnapshot', snapshot], ['./stdAiChatDeltaServer', delta],
        ['./stdAiChatRowCache', {...load('lib/stdAiChatRowCache.ts'),chatRowCache:load('lib/stdAiChatRowCache.ts').createChatRowCache()}],
        ['./stdExecutionServer', { pairExecutionServer: async () => {}, executionConnection: () => ({ worker_online: true }) }],
        ...['./stdAiChatProduction', './stdAiChatProductionRuns', './stdAiChatVoiceFinish'].map(name => [name, {}]),
        ['./stdAiChatDelivery', { ChatDeliveryError: DeliveryError }], ['./stdAiChatProductionPlans', { ProductionPlanError: DeliveryError }],
    ]))
    const get = (cursor, before) => server.chatState('owner@test', before, [requestId], cursor)
    return { server, tables, row, queries, get, rpcs }
}
test('unchanged snapshots omit heavy history and results; changed delivery still sends the complete task', async () => {
    const f = fixture(), full = await f.get(), ids = [requestId]
    const state = snapshot.mergeChatSnapshot(blank(), full), cursor = snapshot.readChatCursor(snapshot.chatCursorHeader(state, ids), ids)
    const idle = await f.get(cursor)
    assert.deepEqual(f.rpcs.slice(-2),['std_ai_chat_read_head','std_ai_chat_read_links'])
    assert.equal(f.queries.filter(q=>q.table==='std_ai_chat_requests'&&q.columns.includes('context')).length,1,'Warm polling only reads revision heads')
    assert(f.queries.filter(q=>q.table==='std_ai_chat_requests'&&q.columns==='id,poll_revision').every(q=>q.bytes<1000))
    assert.deepEqual(idle.messages, []); assert.deepEqual(idle.tasks, {}); assert.deepEqual(idle.actions, [])
    assert(Buffer.byteLength(JSON.stringify(idle)) < Buffer.byteLength(JSON.stringify(full)) / 100)
    console.log('chat_delta_fixture_bytes', JSON.stringify({ full: Buffer.byteLength(JSON.stringify(full)), idle_delta: Buffer.byteLength(JSON.stringify(idle)) }))
    const api = await f.server.chatApi(new Request('https://test/api?requests=' + requestId, { headers: { 'x-std-chat-cursor': snapshot.chatCursorHeader(state, ids) } }))
    const wire = await api.json(); assert.equal(wire.delta, true); assert.deepEqual(wire.tasks, {}); assert.deepEqual(wire.messages, [])
    assert.equal(f.queries.filter(x => x.table === 'std_ai_chat_messages').at(-1).gt, '60')
    f.tables.std_ai_chat_project_links.push({ owner_email: 'owner@test', source_request_id: requestId, project_id: 'project' })
    const changed = await f.get(cursor)
    assert.equal(changed.tasks[requestId].delivery.registered, true)
    assert.equal(changed.tasks[requestId].result.script, f.row.progress.result.script)
    assert.deepEqual(changed.tasks[requestId].receipt, f.row.receipt)
    assert.equal(Object.keys(full.tasks).length, 1, 'Other owners never enter the snapshot')
})
test('more than one page of new messages is read oldest-first without gaps, keeping loaded history', async () => {
    const f = fixture(120), ids = [requestId]; let state = snapshot.mergeChatSnapshot(blank(), await f.get())
    assert.equal(state.older_cursor, '61')
    f.tables.std_ai_chat_messages.push(...Array.from({ length: 125 }, (_, i) => ({ ...f.tables.std_ai_chat_messages[0], seq: i + 121 })))
    for (const [last, more] of [[180, true], [240, true], [245, false]]) {
        const cursor = snapshot.readChatCursor(snapshot.chatCursorHeader(state, ids), ids), next = await f.get(cursor)
        assert.equal(next.messages.at(-1).seq, last); assert.equal(next.has_more, more)
        assert.equal(f.queries.filter(x => x.table === 'std_ai_chat_messages').at(-1).ascending, true)
        state = snapshot.mergeChatSnapshot(state, next); assert.equal(state.older_cursor, '61')
    }
    state = snapshot.mergeChatSnapshot(state, await f.get(null, '61'), true)
    assert.equal(state.messages.length, 245); assert.deepEqual(state.messages.map(x => x.seq), Array.from({ length: 245 }, (_, i) => i + 1))
})
test('history API ignores delta cursors, malformed cursors fall back, and version changes are not hidden', async () => {
    const f = fixture(120), state = await f.get(), ids = [requestId], header = snapshot.chatCursorHeader(state, ids)
    const response = await f.server.chatApi(new Request('https://test/api?before=61', { headers: { 'x-std-chat-cursor': header } }))
    const page = await response.json(); assert.equal(page.delta, false); assert.equal(page.messages[0].seq, 1)
    for (const raw of ['broken', 'x'.repeat(6001), JSON.stringify({ v: 1, after: '99999999999999999999', tasks: [], actions: [] })]) assert.equal(snapshot.readChatCursor(raw, ids), null)
    const cursor = snapshot.readChatCursor(header, ids)
    f.tables.std_ai_chat_requests.push({ ...f.row, id: actionId, mode: 'version', parent_request_id: requestId })
    const next = await f.get(cursor); assert.equal(next.actions.length, 1)
    const merged = snapshot.mergeChatSnapshot(state, next), again = snapshot.readChatCursor(snapshot.chatCursorHeader(merged, ids), ids)
    assert.equal((await f.get(again)).actions.length, 0)
    f.tables.std_ai_chat_requests.at(-1).state = 'failed'
    f.tables.std_ai_chat_requests.at(-1).poll_revision = 'revision-action-two'
    assert.equal((await f.get(again)).actions[0].state, 'failed')
    assert.equal(snapshot.chatCursorHeader(blank(), ids), undefined, 'A reset account starts with a full snapshot')
})

test('worker UPSERT replies refresh at their existing seq without dropping older history', async () => {
    const f = fixture(), ids = [requestId], state = await f.get()
    const cursor = snapshot.readChatCursor(snapshot.chatCursorHeader(state, ids), ids)
    f.row.updated_at = '2026-12-21T00:00:00.000001Z'
    f.row.poll_revision = 'revision-two'
    f.tables.std_ai_chat_messages[19].text = '수정된 실제 작업 응답'
    const next = await f.get(cursor), merged = snapshot.mergeChatSnapshot(state, next)
    assert.equal(merged.messages.find(message => message.seq === 20).text, '수정된 실제 작업 응답')
    assert.equal(merged.messages.length, 60)
    assert.equal(next.tasks[requestId].source_revision, f.row.updated_at, 'Sub-millisecond worker revisions must still invalidate the snapshot')
})

test('the full supported task/action cursor is bounded and action list insertion resends safely', () => {
    const ids = Array.from({ length: 100 }, (_, i) => `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`)
    const state = delta.chatSnapshotResponse({ messages: [{ seq: 1 }], tasks: Object.fromEntries(ids.map(id => [id, { id, state: 'completed' }])),
        actions: ids.slice(0, 60).map(id => ({ id, state: 'completed', created_at: 1 })) })
    const header = snapshot.chatCursorHeader(state, ids); assert(header.length < 6000)
    const cursor = snapshot.readChatCursor(header, ids)
    assert.equal(Object.keys(delta.chatSnapshotResponse(state, cursor).tasks).length, 0)
    assert.equal(delta.chatSnapshotResponse(state, cursor).actions.length, 0)
    const inserted = { ...state, actions: [{ id: actionId, state: 'queued', created_at: 2 }, ...state.actions].slice(0, 60) }
    assert.equal(delta.chatSnapshotResponse(inserted, cursor).actions.length, 1)
})

test('loading many old pages cannot evict current conversation and pending version targets from tracking', () => {
    const id = i => `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`
    const state = { messages: Array.from({ length: 60 }, (_, i) => ({ request_id: id(i), seq: i + 1 })),
        tasks: Object.fromEntries(Array.from({ length: 160 }, (_, i) => [id(i), { id: id(i), state: i === 159 ? 'working' : 'completed', updated_at: 160 - i }])),
        actions: [{ state: 'queued', parent_request_id: id(158) }] }
    const ids = snapshot.trackedChatRequests(state)
    assert.equal(ids.length, 100); assert(ids.includes(id(159))); assert(ids.includes(id(158)))
    for (let i = 0; i < 60; i++) assert(ids.includes(id(i)))
})

const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript')
const compile = file => ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: 1, target: 9 } }).outputText
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }
function harness(hidden = false) {
    const timers = new Map(), listeners = new Map(), refs = [], requests = [], accepted = []
    let serial = 0, refIndex = 0, cleanup, previous, now = 0
    const document = { hidden, addEventListener: (k, v) => listeners.set(k, v), removeEventListener: k => listeners.delete(k) }
    const timer = (fn, ms) => { timers.set(++serial, { fn, ms }); return serial }, clear = key => timers.delete(key)
    const polling = {}, queue = {}, hook = {}
    new Function('exports', 'document', 'setTimeout', 'clearTimeout', compile('lib/stdVisiblePolling.ts'))(polling, document, timer, clear)
    new Function('exports', 'Date', compile('lib/stdTitleTranslationQueue.ts'))(queue, { now: () => now })
    const react = {
        useRef: initial => { const index = refIndex++; return refs[index] ||= { current: initial } },
        useEffect: (effect, deps) => {
            if (previous && deps.every((item, i) => Object.is(item, previous[i]))) return
            cleanup?.(); previous = deps; cleanup = effect()
        },
    }
    new Function('exports', 'require', 'fetch', compile('components/useStdTitleTranslations.ts'))(hook, name => ({ react,
        '@/lib/stdVisiblePolling': polling, '@/lib/stdTitleTranslationQueue': queue })[name], (url, options) => new Promise(resolve => {
        requests.push({ url, ...options, body: JSON.parse(options.body), resolve: (translations,status=200) => resolve({ ok: status===200,status, json: async () => ({ success: true, translations }) }) }) }))
    const headers = { Authorization: 'Bearer owner' }, candidates = [{ id: 'a', source: 'First' }, { id: 'b', source: 'Second' }]
    return { requests, accepted, timers,
        render: overrides => { refIndex = 0; hook.useStdTitleTranslations({ enabled: true, scope: 'owner', locale: 'ko', candidates, headers,
            url: '/api/std/projects/title-translations', onTranslations: rows => accepted.push(rows), ...overrides }) },
        visibility: hidden => { document.hidden = hidden; listeners.get('visibilitychange')?.() },
        tick: ms => { const found = [...timers].find(([, t]) => t.ms === ms); assert(found, `Missing ${ms} timer`); timers.delete(found[0]); now += ms; found[1].fn() },
        stop: () => cleanup?.(),remount:()=>{cleanup?.();refs.length=0;previous=undefined},
    }
}
test('actual title hook pauses hidden tabs, tolerates rerenders, and retries only the missing partial result', async () => {
    const h = harness(true); h.render(); assert.equal(h.requests.length, 0)
    h.visibility(false); assert.equal(h.requests.length, 1)
    assert([...h.timers.values()].some(t => t.ms === 70000), 'Title timeout must permit the 60s server generation')
    h.render({ candidates: [{ id: 'b', source: 'Second' }, { id: 'a', source: 'First' }] })
    assert.equal(h.requests.length, 1); assert.equal(h.requests[0].signal.aborted, false)
    h.requests[0].resolve([{ id: 'a', source: 'First', title: 'First' }]); await flush()
    assert.equal(h.accepted.length, 1)
    h.tick(30000); assert.deepEqual(h.requests[1].body.ids, ['b'])
    h.requests[1].resolve([{ id: 'b', source: 'Second', title: '두 번째' }]); await flush()
    h.tick(30000); await flush(); assert.equal(h.requests.length, 2)
    h.stop()
})

test('denied auth stays stopped across remounts; placeholder tokens never fetch; a new session can resume',async()=>{
 const h=harness();h.render();h.requests[0].resolve([],401);await flush();assert.equal(h.timers.size,0)
 h.remount();h.render();assert.equal(h.requests.length,1)
 h.render({headers:{Authorization:'Bearer std_impersonate_123'}});assert.equal(h.requests.length,1)
 h.render({headers:{Authorization:'Bearer renewed'}});assert.equal(h.requests.length,2);h.stop()
})

test('token renewal does not translate settled titles again, and late old 403 cannot poison new auth',async()=>{
 const h=harness();h.render();h.requests[0].resolve([{id:'a',source:'First',title:'하나'},{id:'b',source:'Second',title:'둘'}]);await flush()
 h.render({headers:{Authorization:'Bearer renewed'}});await flush();assert.equal(h.requests.length,1);h.stop()
 const late=harness();late.render();late.render({headers:{Authorization:'Bearer fresh'}});late.requests[0].resolve([],403);await flush();late.tick(30000);await flush()
 late.requests[1].resolve([{id:'a',source:'First',title:'하나'},{id:'b',source:'Second',title:'둘'}]);await flush();late.tick(30000);await flush();assert.equal(late.requests.length,2);late.stop()
})
test('switching owner/language aborts the old observation and discards its late result', async () => {
    const h = harness(); h.render()
    h.render({ scope: 'other-owner', locale: 'th', headers: { Authorization: 'Bearer other' } })
    assert.equal(h.requests[0].signal.aborted, true); assert.equal(h.requests.length, 2)
    h.requests[0].resolve([{ id: 'a', source: 'First', title: '이전 계정' }]); await flush(); assert.equal(h.accepted.length, 0)
    h.requests[1].resolve([{ id: 'a', source: 'First', title: 'ใหม่' }]); await flush()
    assert.equal(h.accepted.length, 1); assert.equal(h.accepted[0][0].title, 'ใหม่')
    h.stop()
})

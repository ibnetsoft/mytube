const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript')
const compile = file => ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: 1, target: 9 } }).outputText
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }
function harness(hidden = false) {
    const timers = new Map(), listeners = new Map(), busy = [], notices = [], requests = []; let serial = 0, effect, cleanup, complete = 0
    const document = { hidden, addEventListener: (k, v) => listeners.set(k, v), removeEventListener: k => listeners.delete(k) }
    const timer = (fn, ms) => { timers.set(++serial, { fn, ms }); return serial }, clear = id => timers.delete(id)
    const polling = {}
    new Function('exports', 'document', 'setTimeout', 'clearTimeout', compile('lib/stdVisiblePolling.ts'))(polling, document, timer, clear)
    let read = async () => ({ status: 'queued', id: 'job', ready: 0, total: 2 })
    const deps = {
        react: { useRef: value => ({ current: value }), useEffect: fn => { effect = fn } },
        './StdTtsNotice': { ttsNoticeCopy: () => ({ progress: () => 'progress', saved: 'saved', counts: () => 'counts' }) },
        '@/lib/stdTtsNoticeAcknowledgement': { ttsNoticeAcknowledged: () => false },
        '@/lib/stdTtsErrorMessage': { formatTtsErrorMessage: x => x },
        '@/lib/stdActionFeedback': { localizeStdActionError: x => x },
        '@/lib/stdVisiblePolling': polling,
    }
    const component = {}
    new Function('exports', 'require', 'fetch', 'window', compile('components/StdBackgroundTts.tsx'))(component,
        name => { assert(name in deps, name); return deps[name] },
        async (url, options) => { requests.push({ url, ...options }); const job = await read(); return { ok: true, json: async () => ({ success: true, job }) } },
        { localStorage: {} })
    component.default({ projectId: 'p', projectTitle: 'Title', headers: {Authorization:'Bearer valid'}, locale: 'ko', refreshKey: 0,
        onBusy: x => busy.push(x), onNotice: x => notices.push(x), onComplete: () => complete++ })
    cleanup = effect()
    return { requests, busy, notices, timers, listeners, complete: () => complete,
        read: fn => { read = fn }, stop: () => cleanup(),
        visibility: hidden => { document.hidden = hidden; listeners.get('visibilitychange')?.() },
        tick: ms => { const found = [...timers].find(([, t]) => t.ms === ms); assert(found, `Missing ${ms} timer`); timers.delete(found[0]); found[1].fn() },
    }
}
test('TTS hidden tabs pause, active jobs stay responsive, completed jobs slow down and notify once', async () => {
    const h = harness(true); assert.equal(h.requests.length, 0)
    h.visibility(false); await flush(); assert.deepEqual(h.busy, [true])
    h.read(async () => ({ id: 'job', status: 'completed', ready: 2, total: 2, reused: 1, generated: 1 }))
    h.tick(10000); await flush(); assert.equal(h.complete(), 1); assert.equal(h.notices.at(-1).phase, 'success')
    h.tick(300000); await flush(); assert.equal(h.complete(), 1)
    h.visibility(true); assert.equal(h.timers.size, 0)
    h.visibility(false); await flush(); assert.equal(h.requests.length, 4)
    h.stop(); assert.equal(h.listeners.size, 0)
})
test('failed reads back off; cleanup aborts observation without publishing a stale completion', async () => {
    const h = harness(true); let finish
    h.read(async () => { throw Error('offline') }); h.visibility(false); await flush()
    h.tick(20000); await flush(); h.tick(40000); await flush()
    h.read(() => new Promise(resolve => { finish = resolve }))
    h.tick(80000); const request = h.requests.at(-1); h.stop(); assert.equal(request.signal.aborted, true)
    finish({ id: 'job', status: 'completed' }); await flush()
    assert.equal(h.complete(), 0); assert.equal(h.notices.length, 0); assert.equal(h.timers.size, 0)
})

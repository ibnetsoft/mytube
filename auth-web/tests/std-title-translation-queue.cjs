const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript')
const exported = {}
new Function('exports', ts.transpileModule(fs.readFileSync('lib/stdTitleTranslationQueue.ts', 'utf8'), { compilerOptions: { module: 1, target: 9 } }).outputText)(exported)
const { createTitleTranslationQueue } = exported
const a = { id: 'a', source: '원문' }, b = { id: 'b', source: 'Second' }

test('overlapping and reordered batches share per-title locks; partial results defer only missing items', () => {
    const q = createTitleTranslationQueue(), first = q.claim('owner', 'ko', [a, b], 100, 0)
    assert.equal(q.claim('owner', 'ko', [b, a], 100, 0).length, 0)
    assert.deepEqual(q.settle(first, [{ ...a, title: a.source }], 100), [{ ...a, title: a.source }])
    assert.equal(q.claim('owner', 'ko', [a, b], 100, 200).length, 0)
    const retry = q.claim('owner', 'ko', [a, b], 100, 30100)
    assert.deepEqual(retry.map(x => x.candidate), [b])
    q.settle(retry, [{ ...b, title: '두 번째' }], 30200)
    assert.equal(q.claim('owner', 'ko', [a, b], 100, 9999999).length, 0)
})

test('invalid sources and unknown ids never poison the cache; retries back off across effect restarts', () => {
    const q = createTitleTranslationQueue(); let now = 0
    let claim = q.claim('owner', 'ko', [a], 100, now)
    assert.deepEqual(q.settle(claim, [{ ...a, source: 'stale', title: 'wrong' }, { id: 'other', source: a.source, title: 'wrong' }], now), [])
    assert.equal(q.claim('owner', 'ko', [a], 100, 29999).length, 0)
    now = 30000
    for (let attempt = 0; attempt < 8; attempt++) {
        claim = q.claim('owner', 'ko', [a], 100, now); assert.equal(claim.length, 1)
        q.fail(claim, now)
        const delay = Math.min(900000, 30000 * 2 ** Math.min(attempt + 1, 5))
        assert.equal(q.claim('owner', 'ko', [a], 100, now + delay - 1).length, 0)
        now += delay
    }
    assert.equal(q.claim('owner', 'ko', [a], 100, now).length, 1)
})

test('owner, impersonation/session, language and renamed source have independent requests', () => {
    const q = createTitleTranslationQueue()
    q.settle(q.claim('owner/session1', 'ko', [a], 1), [{ ...a, title: a.source }])
    assert.equal(q.claim('owner/session1', 'ko', [a], 1).length, 0)
    assert.equal(q.claim('other/session1', 'ko', [a], 1).length, 1)
    assert.equal(q.claim('owner/session2', 'ko', [a], 1).length, 1)
    assert.equal(q.claim('owner/session1', 'th', [a], 1).length, 1)
    assert.equal(q.claim('owner/session1', 'ko', [{ ...a, source: '수정한 원문' }], 1).length, 1)
})

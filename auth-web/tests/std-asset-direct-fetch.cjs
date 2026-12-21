const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript')
function load(fetcher) {
    const exported = {}
    new Function('exports', 'fetch', ts.transpileModule(fs.readFileSync('lib/stdAssetFileFetch.ts', 'utf8'), { compilerOptions: { module: 1, target: 9 } }).outputText)(exported, fetcher)
    return exported.fetchStdAssetFile
}
const input = '/api/std/projects/p/assets/file?assetId=a', options = { origin: 'https://app.test', headers: { Authorization: 'Bearer owner', 'x-impersonate-email': 'viewed@test' } }
test('owned media downloads storage bytes without application credentials or referrer', async () => {
    const calls = [], get = load(async (url, init) => {
        calls.push({ url, init })
        if (calls.length === 1) return Response.json({ url: 'https://storage.googleapis.com/private/a?signature=fixture' })
        return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'audio/mpeg' } })
    })
    const response = await get(input, options)
    assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [1, 2, 3])
    assert.equal(new URL(calls[0].url).searchParams.get('delivery'), 'url')
    assert.equal(calls[0].init.headers.Authorization, 'Bearer owner')
    assert.equal(calls[1].init.headers, undefined); assert.equal(calls[1].init.credentials, 'omit')
    assert.equal(calls[1].init.referrerPolicy, 'no-referrer'); assert.equal(calls.length, 2)
})
test('CORS failures fall back to the owner-checked proxy and avoid doubling later lookups', async () => {
    const calls = [], get = load(async (url, init) => {
        calls.push({ url, init })
        if (new URL(url).hostname === 'storage.test') throw new TypeError('CORS unavailable')
        if (new URL(url).searchParams.has('delivery')) return Response.json({ url: 'https://storage.test/a' })
        return new Response('original bytes')
    })
    assert.equal(await (await get(input, options)).text(), 'original bytes')
    assert.equal(await (await get(input.replace('assetId=a', 'assetId=b'), options)).text(), 'original bytes')
    assert.equal(calls.length, 4); assert.equal(new URL(calls[3].url).searchParams.has('delivery'), false)
    assert.equal(calls[3].init.headers.Authorization, 'Bearer owner')
    await get(input, { ...options, headers: { Authorization: 'Bearer other' } })
    assert.equal(calls.length, 7, 'Fallback state is isolated by session/owner')
})
test('authorization denial never downloads or retries, and raw Native bytes pass through', async () => {
    let calls = 0
    const denied = load(async () => { calls++; return new Response(null, { status: 404 }) })
    assert.equal((await denied(input, options)).status, 404); assert.equal(calls, 1)
    const native = new Response('native verified bytes', { headers: { 'content-type': 'video/mp4' } })
    assert.equal(await load(async () => native)(input, options), native)
})
test('aborting storage observation does not retry a proxy request', async () => {
    const controller = new AbortController(); let calls = 0
    const get = load(async () => {
        calls++
        if (calls === 1) return Response.json({ url: 'https://storage.test/a' })
        controller.abort(new Error('cancelled')); throw controller.signal.reason
    })
    await assert.rejects(get(input, { ...options, signal: controller.signal }), /cancelled/); assert.equal(calls, 2)
})
test('non-asset previews keep their path and external URLs never receive app headers', async () => {
    const calls = [], get = load(async (url, init) => { calls.push({ url, init }); return new Response('bytes') })
    await get('/api/std/assets/gcs-file?path=a&preview=960', options)
    assert.equal(calls[0].url, '/api/std/assets/gcs-file?path=a&preview=960')
    await get('https://storage.test/already-signed', options)
    assert.equal(calls[1].init.headers, undefined); assert.equal(calls[1].init.credentials, 'omit')
})

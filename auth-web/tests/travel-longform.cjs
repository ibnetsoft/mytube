const assert = require('node:assert/strict')
const test = require('node:test')
const load = require('./load-ts-module.cjs')
const { TripQueue } = load('lib/travelLongform.ts')
const { defaultVideoCategories, workflow, parseVideoCategory } = load('lib/videoCategories.ts')
const { parseTravelPage } = load('lib/travelSource.ts')
const url = 'https://www.yeogi.com/domestic-accommodations/46558'
const body = { id: crypto.randomUUID(), url: url + '?checkin=2027-01-01', rights: true }
function fake() {
  const rows = new Map()
  const store = {
    async insert(key, data) {
      if (rows.has(key)) return null
      const r = { key, data, updated_at: new Date().toISOString() }
      rows.set(key, r)
      return r
    },
    async get(k) {
      return rows.get(k)
    },
    unpack(r) {
      return r.data
    },
    async cas(r, data) {
      if (rows.get(r.key) !== r) return null
      const newRow = { ...r, data }
      rows.set(r.key, newRow)
      return newRow
    },
    async remove(r) {
      if (rows.get(r.key) === r) rows.delete(r.key)
    },
  }
  const q = new TripQueue(store)
  q.rows = async (prefix) => Array.from(rows.values()).filter((r) => r.key.startsWith(prefix))
  return q
}
test('longform is a distinct executable menu and extracts geo from matching lodging only', () => {
  const c = defaultVideoCategories.find((c) => c.name === '여행롱폼')
  assert.equal(workflow(parseVideoCategory(c)), 'travel_longform')
  assert.equal(workflow(defaultVideoCategories.find((c) => c.name === '여행상품 쇼츠')), 'travel')
  const product = {
    '@type': 'Hotel',
    name: 'sample',
    url,
    geo: { latitude: '33.48', longitude: 126.48 },
    address: { streetAddress: '제주' },
  }
  const h = parseTravelPage(
    Buffer.from('<script type="application/ld+json">' + JSON.stringify(product) + '</script>'),
    url,
  )
  assert.deepEqual(h.geo, { lat: 33.48, lon: 126.48 })
  assert.equal(h.place, '제주')
})
test('no tour, no forged job, no wrong owner or duplicate active job', async () => {
  const q = fake()
  for (const patch of [
    { rights: false },
    { id: 'x' },
    { url: 'https://experiences.myrealtrip.com/products/6316335' },
    { url: 'https://evil.example/hotel/123' },
  ])
    await assert.rejects(q.start('a', { ...body, ...patch }))
  await q.start('a', body)
  await q.start('a', body)
  await assert.rejects(q.start('a', { ...body, id: crypto.randomUUID() }))
  assert.deepEqual(await q.list('b'), [])
  assert.equal((await q.list('a'))[0].url, url)
  const job = await q.claim()
  assert.equal(await q.claim(), undefined)
  await assert.rejects(q.update({ ...job, token: crypto.randomUUID() }))
  await assert.rejects(q.cancel('b', job.id))
  await q.cancel('a', job.id)
  await assert.rejects(q.finish(job))
  await assert.rejects(q.link('a', job.id, 'travel.mp4'))
  assert.equal((await q.list('a'))[0].error, '제작을 취소했습니다.')
})
test('final state and idempotency never expose owner or lease', async () => {
  const q = fake()
  await q.start('a', { ...body, url: 'https://accommodation.myrealtrip.com/union/products/1283367' })
  const job = await q.claim()
  await q.finish(job)
  await q.start('a', body)
  const [card] = await q.list('a')
  assert.ok(card.complete && !card.token && !card.owner)
  assert.equal(await q.claim(), undefined)
  await assert.rejects(q.link('b', job.id, 'travel.mp4'))
  await assert.rejects(q.link('a', job.id, '../log'))
})

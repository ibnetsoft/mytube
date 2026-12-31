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

test('travel public delivery is owner-only and cannot be smuggled in with other fields', async () => {
  const q = fake()
  await assert.rejects(q.start('guest', { ...body, autoPublish: true }, 'guest'))
  await q.start('guest', { ...body, delivery: { status: 'public' }, channel: 'fake' })
  const job = await q.claim()
  assert.equal(job.autoPublish, false)
  await q.finish(job)
  assert.equal((await q.list('guest'))[0].delivery, undefined)
})
test('only fresh opted-in finals reach Studio once, with pinned owner, channel and receipt', async (t) => {
  const fs = require('node:fs'),
    path = require('node:path')
  const { travelChannel, travelOwner, pendingTravel, finishedTravel } = load('lib/travelLongform.ts')
  const hashes = load('lib/socialPublishingStore.ts')
  const hash = hashes.socialHash
  t.mock.method(hashes, 'socialHash', (s) =>
    s === 'owner'
      ? travelOwner
      : s === 'verified'
        ? '34951f346b5375445ec4d108e099205825ceeb8aac7aee4dabead7a94a80fe0c'
        : hash(s),
  )
  const { TravelPublisher } = require('../../scripts/travel_longform_publish.cjs')
  const q = fake(),
    pub = new TravelPublisher(q.store, q, 'memory')
  await assert.rejects(q.start('owner', { ...body, autoPublish: true }, 'bad'))
  const fixture = {
    'final.json': {
      title: '어디로 갈까요?',
      route: ['계곡', '바다'],
      scenes: ['계곡', '계곡', '계곡', '계곡', '바다', '숙소'].map((place) => ({
        place,
        parts: ['오늘은 어디로?'],
      })),
    },
    'timeline.json': { frames: 6000, lines: [0, 10, 20, 30, 50, 90].map((s) => ({ start: s * 48000 })) },
    'hotel.json': { name: '숨겨야 할 숙소' },
    'cuts.json': [
      [0, 'a'],
      [30, 'b'],
      [45, 'room'],
      [100, null],
    ],
    'available.json': {
      rooms: ['room'],
      stops: [
        {
          assets: ['a', 'b'].map((file) => ({
            file,
            title: file,
            license: 'CC BY 4.0',
            author: '작가',
            url: 'https://commons.wikimedia.org/wiki/' + file,
          })),
        },
      ],
    },
  }
  const read = fs.readFileSync
  t.mock.method(fs, 'readFileSync', (f, ...args) =>
    typeof f === 'string' && f.startsWith('memory')
      ? f.endsWith('travel.mp4')
        ? Buffer.from('video')
        : JSON.stringify(fixture[path.basename(f)])
      : read(f, ...args),
  )
  async function complete(autoPublish, sha = hash('video'), err) {
    const id = crypto.randomUUID()
    await q.start('owner', { ...body, id, autoPublish }, 'verified')
    const j = await q.claim()
    await q.finish({ ...j, delivery: { sha } }, err)
    return id
  }
  await complete(false)
  await complete(undefined)
  await complete(true, hash('failed'), 'cancelled')
  assert.equal((await pub.run()).action, 'idle')
  const id = await complete(true)
  const data = await pub.run()
  assert.equal(data.id, id)
  assert.match(data.description, /0:30 계곡/)
  assert.match(data.description, /creativecommons/)
  assert.doesNotMatch(data.description, /숨겨야/)
  await assert.rejects(pub.run('begin', id, 'wrong'))
  const claims = await Promise.allSettled([
    pub.run('begin', id, travelChannel),
    pub.run('begin', id, travelChannel),
  ])
  assert.equal(claims.filter((r) => r.value?.action === 'upload-once').length, 1)
  const vid = 'example0001'
  await assert.rejects(pub.run('published', id, travelChannel, vid, 'public'))
  await pub.run('record', id, travelChannel, vid)
  await assert.rejects(pub.run('published', id, travelChannel, vid, 'private'))
  await assert.rejects(pub.run('published', id, travelChannel, 'example0002', 'public'))
  await pub.run('hold', id, travelChannel)
  await assert.rejects(pub.run('begin', id, travelChannel))
  await pub.run('published', id, travelChannel, vid, 'public')
  assert.equal(await q.store.get(pendingTravel + id), undefined)
  const same = await complete(true)
  assert.equal((await pub.run()).action, 'idle')
  assert.equal((await q.store.get(finishedTravel + same)).data.delivery.videoId, vid)
  const changed = await complete(true, hash('changed'))
  await assert.rejects(pub.run('begin', changed, travelChannel))
  assert.equal((await q.store.get(finishedTravel + changed)).data.delivery.status, 'blocked')
  const pilot = await complete(true, '635b61dd66498c4511528b55e827c86b20e11e7b5e9e44290a78abb344ddfa90')
  await assert.rejects(pub.run('begin', pilot, travelChannel))
  assert.equal((await pub.run()).action, 'idle')
  assert.equal((await q.store.get(finishedTravel + pilot)).data.delivery.videoId, 'rwbhOkGBMfk')
  const { travelBlogId: bid, travelBlogOrigin: origin } = load('lib/travelLongform.ts')
  await assert.rejects(q.connectBlog('guest', 'verified', true, ''))
  await assert.rejects(q.connectBlog('owner', 'bad', true, ''))
  assert.equal(await q.connectBlog('owner', 'verified', true, ''), bid)
  await assert.rejects(q.connectBlog('owner', 'verified', false, ''))
  await assert.rejects(q.start('owner', { ...body, autoPublish: false, blogId: bid }, 'verified'))
  await assert.rejects(q.start('owner', { ...body, autoPublish: true, blogId: 'wrong' }, 'verified'))
  const blogJob = crypto.randomUUID()
  await q.start('owner', { ...body, id: blogJob, autoPublish: true, blogId: bid }, 'verified')
  const bj = await q.claim()
  await q.finish({ ...bj, delivery: { sha: hash('second') } })
  const blogVideo = 'second00001',
    post = '123456789',
    link = origin + '/2026/12/blog-post.html'
  const call = (action, b = bid, p = post, u = link) =>
    pub.run('blog-' + action, blogJob, travelChannel, blogVideo, b, p, u)
  await assert.rejects(call('begin'))
  const r = await q.store.get(finishedTravel + blogJob)
  await q.store.cas(r, { ...r.data, delivery: { ...r.data.delivery, status: 'public', videoId: blogVideo } })
  t.mock.method(require('../../scripts/travel_longform_article.cjs'), 'article', async (dir, videoId) => ({
    title: '새 코스',
    html: '<p>테스트</p>',
    videoId,
  }))
  assert.equal((await pub.run()).action, 'check-blog')
  await assert.rejects(call('begin', 'wrong'))
  await assert.rejects(pub.run('blog-begin', blogJob, travelChannel, vid, bid))
  const attempts = await Promise.allSettled([call('begin'), call('begin')])
  assert.equal(attempts.filter((x) => x.value?.action === 'write-once').length, 1)
  await call('record')
  await assert.rejects(call('record', bid, '99999999'))
  await assert.rejects(call('published', bid, post, 'https://evil.example/2026/12/test.html'))
  let html = 'wrong'
  t.mock.method(global, 'fetch', async () => new Response(html))
  await assert.rejects(call('published'))
  await call('hold')
  await assert.rejects(call('begin'))
  html =
    'blogger.com/feeds/' +
    bid +
    '/posts/default post-body-' +
    post +
    ' <iframe src="https://www.youtube.com/embed/' +
    blogVideo +
    '"></iframe>'
  assert.equal((await call('published')).url, link)
  const got = (await q.list('owner')).find((x) => x.id === blogJob)
  assert.equal(got.blog.url, link)
  assert.ok(!got.blog.draft && !got.blog.postId)
  assert.equal((await pub.run()).action, 'idle')
  await assert.rejects(call('begin'))
  assert.equal(await q.connectBlog('owner', 'verified', false, bid), '')
  const card = (await q.list('owner')).find((x) => x.id === id)
  assert.equal(card.delivery.videoId, vid)
  assert.ok(!card.delivery.sha && !card.token && !card.owner)
})

test('Blogger article binds the public ID, timed chapters and room cautions and excludes unsafe copy', () => {
  const { renderArticle } = require('../../scripts/travel_longform_article.cjs')
  const source = {
    route: ['계곡', '바다'],
    visits: [
      { name: '계곡', sec: 21 },
      { name: '바다', sec: 83 },
      { name: '숙소', sec: 146 },
    ],
    omit: '호텔위드제주',
    concerns: ['주차'],
  }
  const copy = {
    headline: '어느 장면을 고를까요?',
    intro: '바다와 계곡 중 한 장만 남긴다면? '.repeat(4),
    sections: source.visits.map(() => ({
      heading: '사진 한 컷',
      body: '계곡과 바다가 이어집니다. '.repeat(7),
      tip: '사진을 세로로 찍고 가로 사진과 비교해 보세요.',
    })),
    closing: '여러분은 하루의 마지막에 어떤 사진을 남기고 싶으세요?',
  }
  const draft = renderArticle(source, copy, 'abcdefghijk')
  assert.match(draft.html, /embed\/abcdefghijk/)
  assert.match(draft.html, /1:23 영상에서/)
  assert.match(draft.html, /주차/)
  for (const headline of [
    '예약은 여기어때',
    '호텔 위드 제주',
    '<script>alert(1)</script>',
    'https://evil.example',
  ])
    assert.throws(() => renderArticle(source, { ...copy, headline }, 'abcdefghijk'))
  assert.throws(() => renderArticle(source, copy, 'wrong'))
})

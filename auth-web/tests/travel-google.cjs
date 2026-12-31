const test = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path')
const load = require('./load-ts-module.cjs')
const hashes = load('lib/socialPublishingStore.ts')
const {
  TripQueue,
  travelChannel: cid,
  travelOwner: ownerHash,
  travelBlogId: bid,
  travelBlogOrigin: origin,
  finishedTravel,
  pendingTravel,
} = load('lib/travelLongform.ts')
const { TravelGoogle } = load('lib/travelGoogle.ts')
const hash = hashes.socialHash
// Each test runs with in-memory rows and mocked network boundaries.
function fixture(t) {
  t.mock.method(hashes, 'socialHash', (v) =>
    v === 'owner'
      ? ownerHash
      : v === 'profile'
        ? '34951f346b5375445ec4d108e099205825ceeb8aac7aee4dabead7a94a80fe0c'
        : hash(v),
  )
  const rows = new Map()
  let revision = 0
  const write = (key, data) => {
    const r = { key, data, updated_at: new Date(Date.now() + revision++).toISOString() }
    rows.set(key, r)
    return r
  }
  const store = {
    get: async (k) => rows.get(k),
    insert: async (k, d) => (rows.has(k) ? null : write(k, d)),
    unpack: (r) => r.data,
    cas: async (r, d) => (rows.get(r.key) === r ? write(r.key, d) : null),
    remove: async (r) => rows.get(r.key) === r && rows.delete(r.key),
  }
  const queue = new TripQueue(store)
  queue.rows = async (p) => [...rows.values()].filter((r) => r.key.startsWith(p))
  const io = { channel: cid, role: 'AUTHOR', created: 0, uploads: 0, privacy: 'public' }
  const vid = 'demo1234567',
    pid = '12345678901',
    url = origin + '/2026/12/travel.html'
  const json = (data) => Response.json(data)
  let post
  const fetcher = async (u, init = {}) => {
    if (u.includes('oauth2.googleapis.com/token'))
      return json({
        access_token: 'test-access',
        refresh_token: 'test-refresh',
        scope:
          'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/blogger',
      })
    assert.equal(init.headers.Authorization, 'Bearer test-access')
    if (u.includes('/channels?')) return json({ items: [{ id: io.channel }] })
    if (u.includes('/users/self/blogs/'))
      return json({ blog: { id: bid, url: origin + '/' }, blog_user_info: { role: io.role, blogId: bid } })
    if (u.includes('/upload/youtube') && init.method === 'POST') {
      io.uploads++
      io.video = JSON.parse(init.body)
      return new Response(null, {
        headers: { location: 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=example' },
      })
    }
    if (init.method === 'PUT') {
      if (init.headers['Content-Range'].startsWith('bytes */')) return new Response(null, { status: 308 })
      assert.equal(Buffer.from(init.body).toString(), 'media')
      return json({ id: vid })
    }
    if (u.includes('/youtube/v3/videos?'))
      return json({
        items: [
          {
            id: vid,
            snippet: { channelId: cid },
            status: { uploadStatus: 'processed', privacyStatus: io.privacy },
          },
        ],
      })
    if (u.includes('/posts?isDraft=false')) {
      io.created++
      const b = JSON.parse(init.body)
      post = { id: pid, blog: b.blog, title: b.title, url, content: b.content, status: 'LIVE' }
      if (io.drop) throw Error('post response lost')
      return json(post)
    }
    if (u.endsWith('/posts/' + pid + '?view=READER')) return json(post)
    if (u.includes('/posts?view=AUTHOR')) return json({ items: post ? [post] : [] })
    throw Error('Unexpected URL')
  }
  const google = new TravelGoogle(store, fetcher, async () => ({ client_id: 'test', client_secret: 'mock' }))
  const request = new Request('https://studio.airing.work/api/std/travel-longform')
  async function grant(p) {
    const r = await google.begin(request, p, 'owner', 'profile')
    const link = new URL((await r.json()).url)
    assert.equal(link.searchParams.get('code_challenge_method'), 'S256')
    assert.equal(link.searchParams.get('access_type'), 'offline')
    assert.ok(!link.href.includes('mock'))
    const target = new URL(link.searchParams.get('redirect_uri'))
    target.searchParams.set('state', link.searchParams.get('state'))
    target.searchParams.set('code', 'sample')
    const callback = new Request(target, { headers: { cookie: r.headers.get('set-cookie').split(';')[0] } })
    const status = async (req) =>
      new URL((await google.finish(req)).headers.get('location')).searchParams.get('travel_oauth')
    assert.equal(await status(new Request(target)), 'expired')
    const result = await status(callback)
    assert.equal(await status(callback), 'expired')
    return result
  }
  return { io, queue, store, google, grant, rows, fetcher, vid, pid, url, request }
}
test('separate single-use grants reject other owner, wrong channel and read-only blog', async (t) => {
  const { google, grant, io, request } = fixture(t)
  await assert.rejects(google.begin(request, 'youtube', 'guest', 'profile'))
  io.channel = 'wrong'
  assert.equal(await grant('youtube'), 'wrong_channel')
  io.role = 'READER'
  assert.equal(await grant('blogger'), 'wrong_blog')
  assert.deepEqual(await google.status(), { youtube: false, blogger: false })
  io.channel = cid
  assert.equal(await grant('youtube'), 'connected')
  await google.clear('youtube')
  await assert.rejects(google.access('youtube'))
})
for (const mode of ['normal', 'lost-response', 'private'])
  test('travel API queue ' + mode, async (t) => {
    const { google, queue: q, store, io, grant, rows, fetcher, url, vid, pid } = fixture(t)
    const { TravelApi } = require('../../scripts/travel_longform_api.cjs')
    const { TravelPublisher } = require('../../scripts/travel_longform_publish.cjs')
    const fixtureData = {
      'hotel.json': { name: '호텔' },
      'final.json': {
        title: '어떤 사진?',
        route: ['계곡', '바다'],
        scenes: ['계곡', '계곡', '계곡', '계곡', '바다', '숙소'].map((place) => ({
          place,
          parts: ['한 장만 남긴다면?'],
        })),
      },
      'timeline.json': { frames: 5000, lines: [0, 10, 20, 30, 50, 90].map((start) => ({ start: start * 48000 })) },
      'cuts.json': [
        [0, 'a'],
        [1, 'b'],
        [20, 'room'],
        [50, null],
      ],
      'available.json': {
        rooms: ['room'],
        stops: [
          {
            assets: ['a', 'b'].map((file) => ({
              file,
              author: '기관',
              title: '제목',
              license: 'CC BY 4.0',
              url: 'https://commons.wikimedia.org/wiki/' + file,
            })),
          },
        ],
      },
    }
    const read = fs.readFileSync
    t.mock.method(fs, 'readFileSync', (f, ...args) =>
      typeof f === 'string' && f.startsWith('memory')
        ? f.endsWith('.mp4')
          ? Buffer.from('media')
          : JSON.stringify(fixtureData[path.basename(f)])
        : read(f, ...args),
    )
    const html = '<iframe src="https://www.youtube.com/embed/' + vid + '"></iframe>'
    t.mock.method(require('../../scripts/travel_longform_article.cjs'), 'article', async () => ({
      html,
      title: '여행',
      labels: ['제주'],
      videoId: vid,
    }))
    t.mock.method(global, 'fetch', async (u) => {
      assert.equal(u, url)
      return new Response('blogger.com/feeds/' + bid + '/posts/default post-body-' + pid + html)
    })
    const pub = new TravelPublisher(store, q, 'memory')
    const tick = async () => new TravelApi(pub, google, fetcher).tick()
    const id = crypto.randomUUID()
    const run = async () => {
      for (const r of rows.values()) if (r.key.startsWith('air_trip_v1:transfer:')) r.data.next = 0
      await tick()
    }
    await q.connectBlog('owner', 'profile', true, '')
    await q.start(
      'owner',
      {
        id,
        url: 'https://www.yeogi.com/domestic-accommodations/46558',
        autoPublish: true,
        rights: true,
        blogId: bid,
      },
      'profile',
    )
    const j = await q.claim()
    await q.finish({ ...j, delivery: { sha: hash('media') } })
    const card = () => rows.get(finishedTravel + id).data
    await tick()
    assert.equal(io.uploads, 0)
    assert.equal(await grant('youtube'), 'connected')
    io.privacy = mode === 'private' ? 'private' : 'public'
    io.drop = mode === 'lost-response'
    await run()
    assert.equal(io.uploads, 1)
    assert.equal(io.video.status.privacyStatus, 'public')
    assert.equal(io.video.status.containsSyntheticMedia, true)
    assert.equal(io.video.snippet.categoryId, '19')
    assert.equal(card().delivery.videoId, vid)
    assert.equal(io.created, 0)
    await run()
    if (mode === 'private') {
      assert.equal(card().delivery.status, 'review')
      assert.equal(io.created, 0)
      return
    }
    assert.equal(card().delivery.status, 'public')
    assert.equal(io.created, 0)
    assert.equal(await grant('blogger'), 'connected')
    await run()
    await run()
    assert.equal(io.created, 1)
    assert.equal(io.uploads, 1)
    assert.equal(card().blog.url, url)
    assert.equal(card().blog.status, 'public')
    assert.equal(rows.has(pendingTravel + id), false)
    assert.doesNotMatch(JSON.stringify(await q.list('owner')), /test-refresh|upload_id|test-access|iframe/)
  })

test('manual public keys stay server-side, validated before replacement and separate from grants', async (t) => {
  const { store } = fixture(t)
  const key = 'AIza' + 'A'.repeat(35)
  const seen = []
  const google = new TravelGoogle(
    store,
    async (url, options) => {
      seen.push(url)
      assert.ok(!url.includes(key))
      assert.equal(options.redirect, 'error')
      if (options.headers['X-Goog-Api-Key'] !== key)
        return Response.json({ error: { code: 403 } }, { status: 403 })
      return Response.json(url.includes('/channels?') ? { items: [{ id: cid }] } : { id: bid, url: origin + '/' })
    },
    async () => null,
  )
  const update = (provider, revision, apiKey) => google.configure({ provider, revision, apiKey, mode: 'save' })
  await assert.rejects(update('youtube', '', 'bad'))
  assert.equal(seen.length, 0)
  const state = await update('youtube', '', key)
  assert.equal(state.youtube, 'manual')
  assert.equal(JSON.stringify(state).includes(key), false)
  await assert.rejects(update('blogger', '', key), /설정이 변경/)
  await assert.rejects(update('youtube', state.revision, key.replace('A'.repeat(35), 'B'.repeat(35))), /거부/)
  const both = await update('blogger', state.revision, key)
  assert.equal(both.blogger, 'manual')
  assert.equal(both.app, 'none')
  await google.verify('youtube', 'public')
  await google.verify('blogger', 'public')
  await assert.rejects(google.verify('youtube', 'publish'))
  assert.deepEqual(both.connections, { youtube: false, blogger: false })
  const reset = await google.configure({ provider: 'youtube', mode: 'reset', revision: both.revision })
  assert.notEqual(reset.youtube, 'manual')
  assert.equal(reset.blogger, 'manual')
})
test('manual OAuth credentials take effect during consent and refresh, cannot override connected app', async (t) => {
  const { google, request, grant } = fixture(t)
  const args = {
    mode: 'save',
    provider: 'app',
    revision: '',
    clientId: '123456-testapp.apps.googleusercontent.com',
    clientSecret: 'secret-mock-app-only',
  }
  await assert.rejects(google.configure({ ...args, clientSecret: '' }))
  const settings = await google.configure(args)
  assert.equal(settings.app, 'manual')
  assert.equal(settings.project, '123456')
  assert.ok(!JSON.stringify(settings).includes(args.clientSecret))
  const begin = await google.begin(request, 'youtube', 'owner', 'profile')
  assert.equal(new URL((await begin.json()).url).searchParams.get('client_id'), args.clientId)
  assert.equal(await grant('youtube'), 'connected')
  assert.deepEqual(await google.verify('youtube', 'publish'), { ok: true })
  await assert.rejects(google.configure({ ...args, mode: 'reset', revision: settings.revision }), /연결/)
  await google.clear('youtube')
  assert.equal((await google.configure({ ...args, mode: 'reset', revision: settings.revision })).app, 'server')
})

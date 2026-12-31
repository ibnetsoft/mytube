'use strict'
// Runs inside the render worker. Only the encrypted journal contains provider sessions.
const fs = require('node:fs'),
  path = require('node:path')
const { lib } = require('./travel_longform_content.cjs')
const { brief, TravelPublisher } = require('./travel_longform_publish.cjs')
const { TravelGoogle } = lib('travelGoogle')
const { SocialTransport } = lib('socialPublishingTransport')
const { socialRequest, SocialRemoteError } = lib('socialPublishingOAuth')
const { socialHash } = lib('socialPublishingStore')
const { travelOwner, travelChannel, travelBlogId, travelBlogSetting, pendingTravel, deliveredTravel } =
  lib('travelLongform')
const posts = 'https://www.googleapis.com/blogger/v3/blogs/' + travelBlogId + '/posts'
const journalPrefix = 'air_trip_v1:transfer:' + travelOwner + ':'
const guard = (ok) => {
  if (!ok) throw Error('Travel transfer changed')
}
class TravelApi {
  constructor(pub = new TravelPublisher(), google = new TravelGoogle(pub.store), fetcher = fetch) {
    this.pub = pub
    this.google = google
    this.fetcher = fetcher
    this.transport = new SocialTransport(fetcher)
  }
  async tick() {
    const { pub } = this
    for (const marker of await pub.queue.rows(pendingTravel, true)) {
      try {
        const { id } = pub.store.unpack(marker)
        guard(marker.key === pendingTravel + id)
        await this.process(id)
      } catch (e) {
        console.error('Travel API queue', e.name)
      }
    }
  }
  async process(id) {
    const { pub, google } = this,
      store = pub.store
    let { j } = await pub.load(id)
    const key = journalPrefix + id
    let row = await store.get(key)
    let state = row ? store.unpack(row) : { sha: j.delivery.sha, remote: {} }
    guard(state.sha === j.delivery.sha)
    if (state.until > Date.now() || state.next > Date.now()) return
    const save = async (patch) => {
      const next = { ...state, until: Date.now() + 12 * 60000, ...patch }
      const saved = row ? await store.cas(row, next) : await store.insert(key, next)
      guard(saved)
      row = saved
      state = next
    }
    const read = async () => (await pub.load(id)).j
    const finish = async () => {
      const m = await store.get(pendingTravel + id)
      if (m) await store.remove(m)
    }
    const cmd = (action, videoId, visibility, postId, url) =>
      pub.run(action, id, travelChannel, videoId, visibility, postId, url)
    const pause = async (ms = 20000) => save({ next: Date.now() + ms, until: 0 })
    const pending = await store.get(pendingTravel + id)
    if (!pending) return
    await save({ next: 0 })
    let phase = j.delivery.status === 'public' ? 'blogger' : 'youtube'
    const checkGrant = async (auth) => {
      if (!(await google.current(phase, auth.revision))) throw new SocialRemoteError('travel_auth')
      guard(await store.get(pendingTravel + id))
    }
    try {
      if (['review', 'blocked'].includes(j.delivery.status)) return await finish()
      if (phase === 'youtube') {
        const auth = await google.access('youtube')
        guard(auth.id === travelChannel)
        if (j.delivery.status === 'queued') {
          const first = await pub.run('next', id)
          if (first.action !== 'check-channel') return await pause(0)
          guard(first.id === id)
          await save({ apiVideo: true })
          await cmd('begin')
          j = await read()
        }
        guard(
          j.delivery.status === 'sending' &&
            state.apiVideo &&
            store.unpack(await store.get(deliveredTravel + state.sha)).id === id,
        )
        const dir = path.join(pub.base, travelOwner, id, j.token)
        let data, meta
        if (!state.remote.post_id) {
          data = fs.readFileSync(path.join(dir, 'travel.mp4'))
          guard(socialHash(data) === state.sha)
          meta = brief(dir)
          guard(meta.title === j.delivery.title)
        }
        // An interrupted chunk always probes the saved session. Never create a second upload on ambiguous completion.
        const until = Date.now() + 120000
        do {
          const post = {
            channel: 'youtube',
            koreanTravel: true,
            settings: { privacy: 'public', made_for_kids: false, synthetic_media: true },
            source: { size: data?.length || state.size },
            content: { title: meta?.title, body: meta?.description },
            remote: state.remote,
          }
          await this.transport.step(
            post,
            auth,
            {},
            '',
            async (remote, status) => {
              if (remote.intent) await checkGrant(auth)
              const progress =
                remote.post_id ||
                remote.offset > state.remote.offset ||
                (!state.remote.session_url && remote.session_url)
              await save({ remote, status, size: post.source.size, attempts: progress ? 0 : state.attempts })
            },
            async (start, end) => data.subarray(start, end + 1),
          )
          if (state.remote.post_id) {
            const v = state.remote
            guard(/^[\w-]{11}$/.test(v.post_id))
            if (!j.delivery.videoId) {
              await cmd('record', v.post_id)
              j = await read()
            }
            guard(j.delivery.videoId === v.post_id)
            if (state.status !== 'completed') return await pause()
            guard(v.verified_channel_id === travelChannel && v.verified_privacy === 'public' && v.verified_at)
            await cmd('published', v.post_id, 'public')
            j = await read()
            break
          }
        } while (Date.now() < until)
        if (j.delivery.status !== 'public') return await pause(0)
      }
      phase = 'blogger'
      if (!j.blog || ['public', 'review', 'blocked'].includes(j.blog.status)) {
        await finish()
        return
      }
      guard(j.blog.blogId === travelBlogId && j.delivery.status === 'public')
      const video = j.delivery.videoId
      const blog = (a, postId, url) => cmd('blog-' + a, video, travelBlogId, postId, url)
      const connected = async () => {
        const r = await store.get(travelBlogSetting)
        return r && store.unpack(r).blogId === travelBlogId
      }
      if (!(await connected()) && j.blog.status !== 'sending') {
        await blog('next')
        return await pause()
      }
      const auth = await google.access('blogger')
      guard(auth.id === travelBlogId)
      const api = (suffix, body) =>
        socialRequest(
          posts + suffix,
          {
            headers: {
              Authorization: 'Bearer ' + auth.access_token,
              ...(body ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
            },
            ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
          },
          this.fetcher,
        )
      if (j.blog.status !== 'sending') {
        const info = await blog('next')
        if (info.action !== 'check-blog') return await pause()
        await save({ apiBlog: true })
        await blog('begin')
        j = await read()
      }
      guard(state.apiBlog && j.blog.status === 'sending' && j.blog.draft?.videoId === video)
      let postId = j.blog.postId || state.postId
      const matches = (p) =>
        p?.blog?.id === travelBlogId &&
        typeof p.content === 'string' &&
        p.content.includes('youtube.com/embed/' + video)
      if (!postId) {
        const recent = await api(
          '?view=AUTHOR&maxResults=40&fetchBodies=true&fields=items(id,blog/id,title,content,status,url)',
        )
        const found = (recent.items || []).filter(matches)
        if (found.length === 1) postId = found[0].id
        else if (
          state.blogIntent ||
          found.length ||
          (recent.items || []).some((p) => p.title === j.blog.draft.title)
        ) {
          await blog('hold')
          await finish()
          return
        } else {
          const { title, html, labels } = j.blog.draft
          await checkGrant(auth)
          guard(await connected())
          await save({ blogIntent: true })
          const created = await api('?isDraft=false', {
            kind: 'blogger#post',
            blog: { id: travelBlogId },
            title,
            content: html,
            labels,
          })
          guard(created.blog?.id === travelBlogId)
          postId = created.id
        }
        guard(/^[1-9]\d{4,20}$/.test(postId))
        await save({ postId })
      }
      if (!j.blog.postId) await blog('record', postId)
      const live = await api('/' + postId + '?view=READER')
      guard(live.id === postId && matches(live) && (!live.status || live.status === 'LIVE') && live.url)
      const link = new URL(live.url)
      if (link.protocol === 'http:') link.protocol = 'https:'
      await blog('published', postId, link.href)
    } catch (e) {
      if (e.code === 'travel_auth') return await pause(30000)
      const attempts = (state.attempts || 0) + 1
      const permanent = [
        'youtube_privacy_mismatch',
        'youtube_channel_changed',
        'youtube_processing_failed',
        'youtube_session_result_uncertain',
        'youtube_session_invalid',
      ].includes(e.code)
      await save({ attempts })
      if (!permanent && attempts < 6) return await pause(Math.min(300000, 10000 * 2 ** attempts))
      const cur = await read()
      if (phase === 'youtube') {
        if (cur.delivery.status === 'sending') await cmd('hold')
        else if (cur.delivery.status === 'queued') await cmd('blocked')
      } else if (['ready', 'sending'].includes(cur.blog?.status)) await cmd('blog-hold')
      else if (cur.blog && !['blocked', 'review', 'public'].includes(cur.blog.status)) {
        const fresh = await pub.load(id)
        guard(await store.cas(fresh.row, { ...fresh.j, blog: { ...fresh.j.blog, status: 'blocked' } }))
      }
      await finish()
      console.error('Travel API check required', id, phase)
    }
  }
}
module.exports = { TravelApi }

if (require.main === module && process.argv[2] === 'status') {
  const api = new TravelApi()
  Promise.all([
    api.google.status(),
    api.pub.queue.rows(pendingTravel, true),
    api.pub.queue.rows('air_trip_v1:active:', true),
  ])
    .then(([connections, pending, active]) =>
      console.log(JSON.stringify({ connections, pending: pending.length, active: active.length })),
    )
    .catch(() => {
      console.error('Travel API status unavailable')
      process.exitCode = 1
    })
}

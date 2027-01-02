'use strict'
const path = require('node:path')
const { lib } = require('./travel_longform_content.cjs')
const { travelBlogSetting, travelBlogId, travelBlogOrigin, travelOwner, travelChannel, pendingTravel } =
  lib('travelLongform')
const articles = require('./travel_longform_article.cjs')
const postPattern = /^[1-9]\d{4,20}$/
const pilot = {
  videoId: 'rwbhOkGBMfk',
  postId: '4835789348225842054',
  url: travelBlogOrigin + '/2026/12/blog-post.html',
}
function verify(ok) {
  if (!ok) throw Error('Blog publication check failed')
}
async function verifyPage(url, postId, videoId) {
  verify(postPattern.test(postId) && /^[\w-]{11}$/.test(videoId))
  const page = new URL(url)
  verify(
    page.origin === travelBlogOrigin &&
      url === travelBlogOrigin + page.pathname &&
      /^\/20\d\d\/(?:0[1-9]|1[0-2])\/[\w%-]+\.html$/.test(page.pathname),
  )
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20000) })
  verify(res.ok)
  const html = await res.text()
  verify(
    html.includes('blogger.com/feeds/' + travelBlogId + '/posts/default') &&
      html.includes('post-body-' + postId) &&
      html
        .match(/<iframe\b[^>]+>/gi)
        ?.some(
          (s) =>
            s.includes('src="https://www.youtube.com/embed/' + videoId + '"') ||
            s.includes("src='https://www.youtube.com/embed/" + videoId + "'"),
        ),
  )
}
async function blogger(pub, job, action = 'blog-next', observedId, observedVideo, postId, url) {
  const { store } = pub
  let { row, j } = job
  const videoId = j.delivery.videoId
  verify(
    j.delivery.status === 'public' &&
      j.delivery.channel === travelChannel &&
      /^[\w-]{11}$/.test(videoId) &&
      j.blog?.blogId === travelBlogId,
  )
  const common = { id: j.id, blogId: travelBlogId, origin: travelBlogOrigin, videoId, channel: travelChannel }
  const receipt = 'air_trip_v1:blog-post:' + travelBlogId + ':' + videoId
  const save = async (patch) => {
    const next = { ...j, blog: { ...j.blog, ...patch } }
    const written = await store.cas(row, next)
    verify(written)
    row = written
    j = next
  }
  const connected = async () => {
    const r = await store.get(travelBlogSetting)
    return r && store.unpack(r).blogId === travelBlogId
  }
  const close = async () => {
    const marker = await store.get(pendingTravel + j.id)
    if (marker) await store.remove(marker)
  }
  const finish = async (postId, url) => {
    await save({ status: 'public', postId, url, draft: undefined })
    await close()
    return { ...common, status: 'public', url }
  }
  if (action === 'blog-next') {
    if (['public', 'review', 'blocked'].includes(j.blog.status)) {
      await close()
      return
    }
    if (videoId === pilot.videoId) {
      await finish(pilot.postId, pilot.url)
      return
    }
    if (j.blog.status === 'sending') {
      if (Date.now() - Date.parse(row.updated_at) < 30 * 60000) return
      return {
        ...common,
        action: 'blog-verify-only',
        title: j.blog.draft.title,
        postId: j.blog.postId,
        admin: 'https://www.blogger.com/blog/posts/' + travelBlogId,
      }
    }
    if (!(await connected())) {
      await save({ status: 'blocked' })
      return { ...common, action: 'blog-blocked', reason: '연결이 해제된 블로그입니다.' }
    }
    const existing = await store.get(receipt)
    if (existing) {
      const prior = store.unpack(existing)
      const other = (await pub.load(prior.id)).j
      if (
        other.delivery.videoId === videoId &&
        other.blog?.blogId === travelBlogId &&
        other.blog.status === 'public'
      ) {
        await finish(other.blog.postId, other.blog.url)
        return
      }
      await save({ status: 'review' })
      return { ...common, action: 'blog-blocked', reason: '이미 게시를 시도한 영상입니다.' }
    }
    if (j.blog.status === 'writing' && Date.now() - Date.parse(row.updated_at) < 10 * 60000) return
    if (['waiting', 'writing'].includes(j.blog.status)) {
      await save({ status: 'writing' })
      let draft
      try {
        draft = await articles.article(path.join(pub.base, travelOwner, j.id, j.token), videoId)
      } catch {
        await save({ status: 'blocked' })
        return { ...common, action: 'blog-blocked', reason: '여행 글 생성 또는 내용 검증 실패' }
      }
      await save({ status: 'ready', draft })
    }
    verify(j.blog.status === 'ready' && j.blog.draft?.videoId === videoId)
    return {
      ...common,
      action: 'check-blog',
      title: j.blog.draft.title,
      admin: 'https://www.blogger.com/blog/posts/' + travelBlogId,
    }
  }
  verify(observedId === travelBlogId && observedVideo === videoId && videoId !== pilot.videoId)
  if (action === 'blog-hold' && ['ready', 'sending'].includes(j.blog.status)) {
    await save({ status: 'review' })
    return { status: 'review' }
  }
  verify(j.blog.draft?.videoId === videoId)
  if (action === 'blog-begin') {
    verify(j.blog.status === 'ready' && (await connected()) && (await store.get(pendingTravel + j.id)))
    // The immutable claim prevents parallel workers creating two posts.
    verify(await store.insert(receipt, { id: j.id }))
    await save({ status: 'sending', browser: true })
    return { ...common, action: 'write-once', ...j.blog.draft }
  }
  verify(
    ['sending', 'review'].includes(j.blog.status) &&
      postPattern.test(postId) &&
      store.unpack(await store.get(receipt)).id === j.id,
  )
  if (action === 'blog-confirm') {
    // A single publish click, only for the recorded draft, while the owner still opts in.
    verify(
      j.blog.status === 'sending' &&
        j.blog.browser &&
        !j.blog.confirmed &&
        j.blog.postId === postId &&
        (await connected()) &&
        (await store.get(pendingTravel + j.id)),
    )
    await save({ confirmed: true })
    return { ...common, postId, action: 'publish-once' }
  }
  if (action === 'blog-record') {
    verify(!j.blog.postId || j.blog.postId === postId)
    await save({ postId })
    verify(await connected())
    return { ...common, postId, status: j.blog.status }
  }
  verify(action === 'blog-published' && j.blog.postId === postId)
  await verifyPage(url, postId, videoId)
  return finish(postId, url)
}
module.exports = { blogger, verifyPage, pilot }

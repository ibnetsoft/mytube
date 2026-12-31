'use strict'
// Local YouTube Studio bridge. The web cannot submit files, channel IDs or receipts.
const fs = require('node:fs')
const path = require('node:path')
const { blogger } = require('./travel_longform_blogger.cjs')
const { lib } = require('./travel_longform_content.cjs')
const { TripQueue, TripStore, travelOwner, travelChannel, finishedTravel, pendingTravel, deliveredTravel } =
  lib('travelLongform')
const { socialHash } = lib('socialPublishingStore')
const home = process.env.TRAVEL_HOME || 'G:/AIRStudio/WorkData/Productions/TravelLongform'
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
// Existing public 제주 pilot, uploaded before the queue was introduced.
const pilot = '635b61dd66498c4511528b55e827c86b20e11e7b5e9e44290a78abb344ddfa90'
const video = /^[\w-]{11}$/
function check(ok) {
  if (!ok) throw Error('Invalid travel publication')
}
function brief(dir) {
  const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name + '.json'), 'utf8'))
  const { scenes, route, title: hook } = read('final'),
    { lines, frames } = read('timeline')
  const { rooms, stops } = read('available'),
    hotel = read('hotel')
  check(lines.length === scenes.length && frames > 0 && route.length >= 2 && route.length <= 3)
  const title = hook + ' | ' + route.join('·') + ' 하루 코스'
  const chapters = ['0:00 ' + scenes[0].parts.join(' ')]
  let prev = 0
  for (const place of [...route, '숙소']) {
    const i = scenes.findIndex((s, k) => k >= 3 && s.place === place)
    check(i >= 3)
    const sec = Math.floor(lines[i].start / 48000)
    check(sec - prev >= 10 && frames / 24 - sec >= 10)
    chapters.push(
      Math.floor(sec / 60) +
        ':' +
        String(sec % 60).padStart(2, '0') +
        ' ' +
        (place === '숙소' ? '숙소 안을 둘러보며 고른 한 장' : place),
    )
    prev = sec
  }
  const credits = []
  const assets = stops.flatMap((s) => s.assets)
  for (const file of new Set(read('cuts').map((c) => c[1]))) {
    if (file === null || rooms.includes(file)) continue
    const a = assets.find((v) => v.file === file)
    check(
      a &&
        a.author &&
        a.title &&
        a.license &&
        /^https:\/\/(?:(?:www\.)?kogl\.or\.kr|commons\.wikimedia\.org)\//i.test(a.url),
    )
    const license = a.license.match(/^CC BY ([234]\.0)$/)
    credits.push(
      [a.author, a.year, a.title, a.license].filter(Boolean).join(' · ') +
        '\n' +
        a.url +
        (license ? '\nhttps://creativecommons.org/licenses/by/' + license[1] + '/' : ''),
    )
  }
  check(credits.length >= route.length)
  const description = [
    route.join(' → ') + ' 순서로 돌아보는 하루 여행입니다. 여러분은 어느 곳에서 찍은 사진을 남기고 싶으세요?',
    chapters.join('\n'),
    '공개 자료와 사용 허가를 받은 숙소 사진으로 구성한 가상 일정입니다. 실제 투숙 후기가 아닙니다. 동선은 직선거리 기준이며 개방 여부와 교통편은 방문 전에 확인해 주세요.',
    'AI 내레이션 ElevenLabs Yooni · 음악과 효과음 OpenAI Sound',
    '여행지 영상·사진 출처 (발췌, 크기·속도 조정, 자막 및 음성 추가)\n' + credits.join('\n'),
    credits.some((c) => c.includes('공공누리'))
      ? '공공누리 제1유형 https://www.kogl.or.kr/info/licenseType1.do'
      : '',
  ]
    .filter(Boolean)
    .join('\n\n')
  const text = title + '\n' + description
  check(
    title.length <= 100 &&
      description.length <= 5000 &&
      !/[<>]|여기어때|마이리얼트립|yeogi\.com|myrealtrip\.com/i.test(text),
  )
  check(hotel.name && !text.replace(/\s/g, '').toLowerCase().includes(hotel.name.replace(/\s/g, '').toLowerCase()))
  return { title, description }
}
class TravelPublisher {
  constructor(store = new TripStore(), queue = new TripQueue(store), base = home) {
    this.store = store
    this.queue = queue
    this.base = base
  }
  async load(id) {
    check(uuid.test(id))
    const row = await this.store.get(finishedTravel + id)
    const j = row && this.store.unpack(row)
    check(
      j?.id === id &&
        uuid.test(j.token) &&
        j.complete &&
        !j.error &&
        j.autoPublish === true &&
        socialHash(j.owner) === travelOwner &&
        j.delivery?.channel === travelChannel &&
        /^[a-f0-9]{64}$/.test(j.delivery.sha),
    )
    return { row, j }
  }
  async run(action = 'next', id, channel, videoId, visibility, postId, url) {
    const store = this.store
    if (action === 'next') {
      for (const marker of await this.queue.rows(pendingTravel, true)) {
        const { id } = store.unpack(marker)
        check(marker.key === pendingTravel + id)
        const { row, j } = await this.load(id)
        const d = j.delivery
        if (d.status === 'public' && j.blog) {
          const result = await blogger(this, { row, j })
          if (result) return result
          continue
        }
        if (['public', 'review', 'blocked'].includes(d.status)) {
          await store.remove(marker)
          continue
        }
        if (d.status === 'sending' && Date.now() - Date.parse(row.updated_at) < 30 * 60000) continue
        const summary = { id, channel: d.channel, duration: j.duration, status: d.status, videoId: d.videoId }
        if (d.status === 'sending') return { ...summary, action: 'verify-only', title: d.title }
        check(d.status === 'queued')
        const dir = path.join(this.base, travelOwner, id, j.token)
        try {
          if (d.sha === pilot) {
            await store.cas(row, { ...j, delivery: { ...d, status: 'public', videoId: 'rwbhOkGBMfk' } })
            continue
          }
          const meta = brief(dir)
          const prior = await store.get(deliveredTravel + d.sha)
          if (!prior) return { ...summary, action: 'check-channel', ...meta }
          const original = store.unpack(prior)
          const previous = (await this.load(original.id)).j.delivery
          check(previous.sha === d.sha)
          if (previous.status === 'public' && video.test(previous.videoId)) {
            await store.cas(row, { ...j, delivery: previous })
            continue
          }
          throw Error('Pending receipt')
        } catch {
          check(await store.cas(row, { ...j, delivery: { ...d, status: 'blocked' } }))
          return { ...summary, action: 'blocked', status: 'blocked' }
        }
      }
      return { action: 'idle' }
    }
    check(channel === travelChannel)
    const { row, j } = await this.load(id),
      d = j.delivery
    if (action.startsWith('blog-'))
      return (await blogger(this, { row, j }, action, visibility, videoId, postId, url)) || { action: 'idle' }
    const save = async (patch) => check(await store.cas(row, { ...j, delivery: { ...d, ...patch } }))
    const key = deliveredTravel + d.sha
    if (action === 'begin') {
      check(d.status === 'queued' && d.sha !== pilot && (await store.get(pendingTravel + id)))
      const dir = path.join(this.base, travelOwner, id, j.token)
      const file = path.join(dir, 'travel.mp4')
      let meta
      try {
        meta = brief(dir)
        check(socialHash(fs.readFileSync(file)) === d.sha)
      } catch {
        await save({ status: 'blocked' })
        throw Error('Publication source changed')
      }
      // Never issue a second file handoff, including after a crash or a concurrent claim.
      check(await store.insert(key, { id }))
      await save({ status: 'sending', title: meta.title })
      return {
        action: 'upload-once',
        file,
        ...meta,
        channel,
        id,
        privacy: 'public',
        synthetic: true,
        madeForKids: false,
      }
    }
    if (action === 'blocked' && d.status === 'queued') {
      await save({ status: 'blocked' })
      return { status: 'blocked' }
    }
    check(['sending', 'review'].includes(d.status) && store.unpack(await store.get(key)).id === id)
    if (action === 'hold') {
      await save({ status: 'review' })
      return { status: 'review' }
    }
    check(video.test(videoId || '') && (!d.videoId || d.videoId === videoId))
    if (action === 'record') {
      await save({ videoId })
      return { status: d.status, videoId }
    }
    check(action === 'published' && visibility === 'public' && d.videoId === videoId)
    await save({ status: 'public', verifiedAt: new Date().toISOString() })
    if (j.blog) return { status: 'public', url: 'https://youtu.be/' + videoId, blogPending: true }
    const marker = await store.get(pendingTravel + id)
    if (marker) await store.remove(marker)
    return { status: 'public', url: 'https://youtu.be/' + videoId }
  }
}
module.exports = { brief, TravelPublisher }
if (require.main === module)
  new TravelPublisher()
    .run(...process.argv.slice(2))
    .then((result) => console.log(JSON.stringify(result)))
    .catch(() => {
      console.error('여행롱폼 게시 확인 실패 · 업로드를 시작하거나 반복하지 마세요.')
      process.exitCode = 1
    })

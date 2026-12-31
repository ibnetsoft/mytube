'use strict'
// Single-job worker. Only owner-scoped, lease-fenced results become visible.
const path = require('node:path'),
  fs = require('node:fs'),
  { spawn } = require('node:child_process')
const { setTimeout: wait } = require('node:timers/promises')
const { lib, req, read, discover, expand } = require('./travel_longform_content.cjs')
const { plan, polish, verify, voice } = require('./travel_longform_plan.cjs')
const { TripQueue, travelPath, files, travelChannel, travelOwner } = lib('travelLongform')
const { uploadGcsBuffer, getGcsObjectMetadata } = lib('gcsStorage')
const root = path.resolve(__dirname, '..')
const home = process.env.TRAVEL_HOME || 'G:/AIRStudio/WorkData/Productions/TravelLongform'
const queue = new TripQueue()
const { TravelApi } = require('./travel_longform_api.cjs')
const delivery = new TravelApi()
let publishing = false
let pending = false
async function publish() {
  pending = true
  if (publishing) return
  publishing = true
  try {
    while (pending) {
      pending = false
      await delivery.tick()
    }
  } catch (e) {
    console.error('Travel API worker', e.name)
  } finally {
    publishing = false
  }
}
async function work(j) {
  const cwd = process.cwd(),
    dir = path.resolve(home, lib('socialPublishingStore').socialHash(j.owner), j.id, j.token)
  fs.mkdirSync(dir, { recursive: true })
  process.chdir(dir)
  let lost = false,
    child = null,
    serial = Promise.resolve(),
    reason = '숙소 위치 또는 출처를 확인하지 못했습니다. 공개 숙소 상세 주소인지 확인하세요.'
  const tick = () => {
    serial = serial
      .then(async () => {
        if (lost) throw Error('stale')
        await queue.update({ ...j })
      })
      .catch((e) => {
        lost = true
        child?.kill()
        throw e
      })
    return serial
  }
  const stage = async (text, message) => {
    j.stage = text
    reason = message
    await tick()
  }
  const timer = setInterval(() => tick().catch(() => {}), 35000)
  const py = async (name) => {
    await tick()
    await new Promise((resolve, reject) => {
      child = spawn(
        process.env.TRAVEL_PYTHON || 'python',
        ['-B', '-X', 'utf8', path.join(root, 'worker', name + '.py')],
        {
          windowsHide: true,
          stdio: ['ignore', 'inherit', 'inherit'],
          timeout: 1800000,
          env: { ...process.env, FF: req('ffmpeg-static'), PYTHONDONTWRITEBYTECODE: '1' },
        },
      )
      child.once('error', reject)
      child.once('close', (code) => {
        child = null
        code === 0 ? resolve() : reject(Error('worker'))
      })
    })
  }
  try {
    await discover(j.url)
    await stage('주변 명소와 이용 가능한 원본 조사', '주변 명소의 사용 가능한 영상이나 사진이 부족합니다.')
    await py('travel_locations')
    const needsMore = () =>
      read('available.json').stops.length < 2 ||
      !read('available.json').stops.some((s) => s.assets.some((a) => a.seconds))
    if (needsMore()) {
      await stage('인접 명소 추가 조사', reason)
      await expand()
      await py('travel_locations')
    }
    if (needsMore()) throw Error('no media')
    await stage('실사 확인과 여행 대본 구성', '여행 코스, 대본 또는 상호가 없는 객실 사진을 확인하지 못했습니다.')
    const final = verify(await polish(await plan()), read('available.json'), read('hotel.json'))
    j.stops = final.route
    await stage('여성 내레이션 생성', '음성 생성에 실패했습니다. 음성 서비스 설정과 잔여량을 확인하세요.')
    await voice(final, () => (lost ? Promise.reject(Error('stale')) : Promise.resolve()))
    await stage('자막과 배경음악 믹싱', '음성 길이와 자막을 확인하지 못했습니다.')
    await py('travel_sound')
    await stage('가로 영상 편집과 전체 재생 검사', '영상 편집 또는 재생 검사에 실패했습니다.')
    await py('travel_movie')
    j.duration = read('timeline.json').frames / 24
    await stage('완성 파일 저장', '완성본을 저장하지 못했습니다.')
    let sha
    for (const file of files) {
      await tick()
      const objectPath = travelPath(j.owner, j.id, j.token) + file
      const buffer = fs.readFileSync(file)
      const contentType = file.endsWith('.mp4')
        ? 'video/mp4'
        : file.endsWith('.srt')
          ? 'application/x-subrip'
          : 'text/plain; charset=utf-8'
      await uploadGcsBuffer({ objectPath, buffer, contentType })
      const meta = await getGcsObjectMetadata({ objectPath })
      if (!buffer.length || buffer.length !== meta.size) throw Error('upload')
      if (
        file === 'travel.mp4' &&
        j.autoPublish &&
        lib('socialPublishingStore').socialHash(j.owner) === travelOwner
      )
        sha = lib('socialPublishingStore').socialHash(buffer)
    }
    clearInterval(timer)
    await serial
    if (sha) j.delivery = { channel: travelChannel, status: 'queued', sha }
    await queue.finish(j)
    if (sha) void publish()
  } catch (e) {
    clearInterval(timer)
    console.error(j.id, j.stage, e.name, e.status || '')
    await serial.catch(() => {})
    if (!lost) await queue.finish(j, reason)
  } finally {
    clearInterval(timer)
    process.chdir(cwd)
  }
}
async function main() {
  void publish()
  setInterval(publish, 20000)
  for (;;) {
    try {
      const job = await queue.claim()
      if (job) {
        await work(job)
        continue
      }
    } catch (e) {
      console.error('Travel longform worker', e.name, e.status || '')
    }
    await wait(20000)
  }
}
if (require.main === module) main()
module.exports = { work }

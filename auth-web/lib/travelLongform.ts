import { socialHash, SocialStore, type SocialRow } from './socialPublishingStore'
import { SocialError } from './socialPublishing'
import { travelUrl } from './travelSource'
import { createGcsSignedReadUrl } from './gcsStorage'
import { supabaseAdmin } from './supabaseAdmin'

import { protectYoutubeCredentials, readYoutubeCredentials } from './stdYoutubeChannelOAuth'

// The render PC and web share the DB service key, not the social account vault.
export class TripStore extends SocialStore {
  pack(key: string, data: any) {
    if (!key.startsWith(prefix) || !process.env.SUPABASE_SERVICE_ROLE_KEY) throw Error('Travel store unavailable')
    return JSON.stringify({
      trip: 1,
      private: protectYoutubeCredentials({ key, data }, process.env.SUPABASE_SERVICE_ROLE_KEY),
    })
  }
  unpack(row: SocialRow) {
    const value = JSON.parse(row.value)
    if (value.trip !== 1) return super.unpack(row)
    const v = readYoutubeCredentials(value.private, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    if (!row.key.startsWith(prefix) || v.key !== row.key) throw Error('Travel record mismatch')
    return v.data
  }
}
export const travelChannel = 'UCbdwwit92CBfyTwR40Wv65A'
export const travelOwner = 'd732632551587b3e8f9c627bc82cab2638d40035f9b880f86a12068d669b6671'
export function canPublishTravel(owner: string, profileId: string) {
  return (
    socialHash(owner) === travelOwner &&
    socialHash(profileId) === '34951f346b5375445ec4d108e099205825ceeb8aac7aee4dabead7a94a80fe0c'
  )
}
export type TravelBlog = {
  browser?: boolean
  confirmed?: boolean
  blogId: string
  status: 'waiting' | 'writing' | 'ready' | 'sending' | 'review' | 'public' | 'blocked'
  url?: string
  postId?: string
  origin?: string
  draft?: { title: string; html: string; labels: string[]; videoId: string }
}
export const travelBlogSetting = 'air_trip_v1:blogger:' + travelOwner
export const travelBlogId = '8987526875352567547'
export const travelBlogOrigin = 'https://gyulsimtravel.blogspot.com'
export type TripDelivery = {
  channel: string
  status: 'queued' | 'sending' | 'review' | 'public' | 'blocked'
  videoId?: string
  sha?: string
}
const prefix = 'air_trip_v1:'
export const pendingTravel = prefix + 'youtube:' + travelOwner + ':'
export const deliveredTravel = prefix + 'receipt:' + travelChannel + ':'
export const finishedTravel = prefix + 'done:' + travelOwner + ':'
const active = (owner: string) => prefix + 'active:' + socialHash(owner)
const history = (owner: string) => prefix + 'done:' + socialHash(owner) + ':'
const limitMs = 150000
export const travelPath = (owner: string, id: string, token: string) =>
  'travel-longform/' + socialHash(owner) + '/' + id + '/' + token + '/'
export const files = ['travel.mp4', 'travel.srt', 'sources.txt'] as const
export type TripJob = {
  id: string
  owner: string
  url: string
  created: string
  stage: string
  token?: string
  attempts: number
  error?: string
  complete?: boolean
  stops?: string[]
  duration?: number
  autoPublish?: boolean
  blog?: TravelBlog
  delivery?: TripDelivery
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export class TripQueue {
  constructor(
    private store = new TripStore(),
    private db: any = supabaseAdmin,
  ) {}
  async rows(key: string, oldest = false): Promise<SocialRow[]> {
    const r = await this.db
      .from('global_settings')
      .select('key,value,updated_at')
      .gte('key', key)
      .lt('key', key + '~')
      .order('updated_at', { ascending: oldest })
      .limit(12)
      .abortSignal(AbortSignal.timeout(10000))
    if (r.error) throw new SocialError('여행롱폼 목록 조회 실패', 503)
    return r.data || []
  }
  async blogger(owner: string, profileId: string) {
    if (!canPublishTravel(owner, profileId)) return ''
    const row = await this.store.get(travelBlogSetting)
    return row && this.store.unpack(row).blogId === travelBlogId ? travelBlogId : ''
  }
  async connectBlog(owner: string, profileId: string, enabled: boolean, previous: string) {
    if (!canPublishTravel(owner, profileId)) throw new SocialError('본인 계정으로만 설정할 수 있습니다.', 403)
    if (typeof enabled !== 'boolean') throw new SocialError('블로그 연결 상태를 선택하세요.')
    const blogId = enabled ? travelBlogId : ''
    const row = await this.store.get(travelBlogSetting)
    if (
      (row ? this.store.unpack(row).blogId : '') !== previous ||
      !(row ? await this.store.cas(row, { blogId }) : await this.store.insert(travelBlogSetting, { blogId }))
    )
      throw new SocialError('블로그 설정이 변경됐습니다. 새로고침해 주세요.', 409)
    return blogId
  }
  async start(owner: string, b: any, profileId = '') {
    const allowed = canPublishTravel(owner, profileId)
    if (b.autoPublish === true && !allowed) throw new SocialError('이 계정에는 게시 권한이 없습니다.', 403)
    if (b.blogId && (!allowed || b.autoPublish !== true || b.blogId !== (await this.blogger(owner, profileId))))
      throw new SocialError('연결한 블로그와 유튜브 공개 설정을 확인하세요.', 409)
    const { kind, url } = travelUrl(b.url)
    if (kind !== '숙소' || typeof b.id !== 'string' || !uuid.test(b.id) || b.rights !== true)
      throw new SocialError('사진 사용 권한과 숙소 URL을 확인하세요.')
    if (await this.store.get(history(owner) + b.id)) return b.id
    const job: TripJob = {
      id: b.id,
      owner,
      url,
      stage: '제작 대기',
      created: new Date().toISOString(),
      attempts: 0,
      blog: b.blogId ? { blogId: b.blogId, status: 'waiting' } : undefined,
      autoPublish: allowed && b.autoPublish === true,
    }
    const key = active(owner)
    if (!(await this.store.insert(key, job))) {
      const prev = await this.store.get(key)
      if (!prev || this.store.unpack(prev).id !== b.id)
        throw new SocialError('현재 제작 중인 여행롱폼이 있습니다.', 409)
    }
    return b.id
  }
  async list(owner: string) {
    const current = await this.store.get(active(owner))
    const rows = await this.rows(history(owner))
    const jobs = [...(current ? [current] : []), ...rows].map((r) => this.store.unpack(r) as TripJob)
    return jobs
      .filter((j, i) => j.owner === owner && jobs.findIndex((o) => o.id === j.id) === i)
      .map(({ owner: _, token, attempts, delivery, blog, ...job }) => ({
        ...job,
        blog: blog && {
          blogId: blog.blogId,
          status: blog.status,
          url: blog.status === 'public' ? blog.url : undefined,
        },
        delivery: delivery && { channel: delivery.channel, status: delivery.status, videoId: delivery.videoId },
      }))
  }
  async link(owner: string, id: string, file: (typeof files)[number]) {
    if (typeof id !== 'string' || !uuid.test(id) || !files.includes(file))
      throw new SocialError('파일을 확인하세요.', 400)
    const row = await this.store.get(history(owner) + id)
    const j: TripJob = row && this.store.unpack(row)
    if (!j?.complete || j.owner !== owner || !j.token || j.error)
      throw new SocialError('완성 파일이 없습니다.', 404)
    return createGcsSignedReadUrl({ objectPath: travelPath(owner, id, j.token) + file, expiresInMinutes: 30 })
  }
  private async archive(row: SocialRow) {
    const j = this.store.unpack(row) as TripJob
    if (!j.complete || active(j.owner) !== row.key) throw new Error('Invalid job')
    const inserted = await this.store.insert(history(j.owner) + j.id, j)
    if (
      j.delivery?.status === 'queued' &&
      j.delivery.channel === travelChannel &&
      j.autoPublish &&
      socialHash(j.owner) === travelOwner &&
      !j.error &&
      j.token
    ) {
      const saved: TripJob = inserted ? j : this.store.unpack((await this.store.get(history(j.owner) + j.id))!)
      if (saved.token === j.token && saved.delivery?.status === 'queued')
        await this.store.insert(pendingTravel + j.id, { id: j.id })
    }
    await this.store.remove(row)
  }
  async finish(j: TripJob, error?: string) {
    const delivery: TripDelivery | undefined =
      !error && j.autoPublish && socialHash(j.owner) === travelOwner
        ? {
            channel: travelChannel,
            status: j.delivery?.sha && /^[a-f0-9]{64}$/.test(j.delivery.sha) ? 'queued' : 'blocked',
            sha: j.delivery?.sha,
          }
        : undefined
    const row = await this.update({ ...j, delivery, error, complete: true, stage: error ? '중지됨' : '완성' })
    await this.archive(row)
  }
  async cancel(owner: string, id: string) {
    const row = await this.store.get(active(owner))
    if (!row) throw new SocialError('진행 중인 작업을 확인하세요.', 404)
    const j = this.store.unpack(row)
    if (j.owner !== owner || j.id !== id || j.complete) throw new SocialError('대상 작업이 바뀌었습니다.', 409)
    await this.finish(j, '제작을 취소했습니다.')
  }
  async update(job: TripJob) {
    const row = await this.store.get(active(job.owner))
    const old = row && this.store.unpack(row)
    if (!row || old.complete || old.id !== job.id || old.token !== job.token)
      throw new SocialError('작업이 변경되었습니다.', 409)
    const next = await this.store.cas(row, job)
    if (!next) throw new SocialError('작업이 변경되었습니다.', 409)
    return next
  }
  async claim() {
    for (const row of await this.rows(prefix + 'active:', true)) {
      const j = this.store.unpack(row) as TripJob
      if (row.key !== active(j.owner)) continue
      if (j.complete) {
        await this.archive(row)
        continue
      }
      if (j.token && Date.now() - Date.parse(row.updated_at) < limitMs) continue
      if (j.attempts >= 3) {
        await this.finish(j, '중단이 반복되어 제작을 멈췄습니다.')
        continue
      }
      const next = { ...j, token: crypto.randomUUID(), attempts: j.attempts + 1, stage: '숙소 위치와 여행지 조사' }
      if (await this.store.cas(row, next)) return next
    }
  }
}

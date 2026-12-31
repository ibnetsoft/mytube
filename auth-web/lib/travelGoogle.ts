import { createHash, randomBytes } from 'node:crypto'
import { socialGoogleApp } from './socialGoogleApp'
import { socialOrigin, socialRequest, SOCIAL_SCOPES, SocialRemoteError } from './socialPublishingOAuth'
import { SocialError } from './socialPublishing'
import { socialHash } from './socialPublishingStore'
import {
  TripStore,
  travelOwner,
  travelChannel,
  travelBlogId,
  travelBlogOrigin,
  canPublishTravel,
} from './travelLongform'

type Platform = 'youtube' | 'blogger'
const targets = { youtube: travelChannel, blogger: travelBlogId }
const scopes = { youtube: SOCIAL_SCOPES.youtube, blogger: ['https://www.googleapis.com/auth/blogger'] }
const base = 'air_trip_v1:oauth:' + travelOwner + ':'
const callback = '/api/admin/google-drive/oauth/callback'
const tokenUrl = 'https://oauth2.googleapis.com/token'
const nonce = () => randomBytes(32).toString('base64url')
const cookie = (origin: string, value: string) =>
  'air_trip_oauth=' +
  value +
  '; Path=' +
  callback +
  '; Max-Age=' +
  (value ? '600' : '0') +
  '; HttpOnly; SameSite=Lax' +
  (origin.startsWith('https:') ? '; Secure' : '')
const protect = (ok: unknown, code: string) => {
  if (!ok) throw new SocialRemoteError(code)
}
export function travelPlatform(p: unknown): Platform {
  if (p === 'youtube' || p === 'blogger') return p
  throw new SocialError('연결할 API를 확인하세요.')
}
export function travelAccount(owner: string, profileId: string) {
  if (!canPublishTravel(owner, profileId)) throw new SocialError('본인 계정만 API를 연결할 수 있습니다.', 403)
}
export class TravelGoogle {
  constructor(
    private store = new TripStore(),
    private fetcher: typeof fetch = fetch,
    private managed = socialGoogleApp,
  ) {}
  private async app() {
    const app = await this.managed()
    if (!app) throw new SocialError('운영 Google OAuth 앱 설정이 필요합니다.', 503)
    return app
  }
  async status() {
    const state = async (p: Platform) => {
      const row = await this.store.get(base + p)
      const data = row && this.store.unpack(row)
      return !!(data?.target === targets[p] && data?.refresh && !data?.invalid)
    }
    return { youtube: await state('youtube'), blogger: await state('blogger') }
  }
  async clear(p: Platform) {
    const r = await this.store.get(base + p)
    if (r && !(await this.store.cas(r, { disconnected: true }))) throw new SocialError('연결이 변경됐습니다.', 409)
  }
  async begin(req: Request, p: Platform, owner: string, profileId: string) {
    travelAccount(owner, profileId)
    const app = await this.app(),
      origin = socialOrigin(req)
    const verifier = nonce(),
      secret = nonce(),
      state = 'trip_v1.' + nonce()
    const key = base + 'challenge:' + p,
      previous = await this.store.get(key)
    const current = await this.store.get(base + p)
    const challenge = {
      p,
      origin,
      client: app.client_id,
      revision: current?.updated_at || '',
      state: socialHash(state),
      verifier,
      cookie: socialHash(secret),
      expires: Date.now() + 600000,
    }
    if (!(previous ? await this.store.cas(previous, challenge) : await this.store.insert(key, challenge)))
      throw new SocialError('연결을 다시 시도하세요.', 409)
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
    url.search = new URLSearchParams({
      client_id: app.client_id,
      redirect_uri: origin + callback,
      response_type: 'code',
      access_type: 'offline',
      prompt: 'select_account consent',
      scope: scopes[p].join(' '),
      state,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    }).toString()
    return Response.json(
      { url: url.toString() },
      { headers: { 'Cache-Control': 'private, no-store', 'Set-Cookie': cookie(origin, p + '.' + secret) } },
    )
  }
  async identity(p: Platform, access: string) {
    const headers = { Authorization: 'Bearer ' + access }
    if (p === 'youtube') {
      const data = await socialRequest(
        'https://www.googleapis.com/youtube/v3/channels?part=id&mine=true',
        { headers },
        this.fetcher,
      )
      protect(data.items?.length === 1 && data.items[0]?.id === travelChannel, 'wrong_channel')
    } else {
      const data = await socialRequest(
        'https://www.googleapis.com/blogger/v3/users/self/blogs/' + travelBlogId,
        { headers },
        this.fetcher,
      )
      const blog = data.blog,
        info = data.blog_user_info || data.blogUserInfo
      protect(
        blog?.id === travelBlogId &&
          new URL(blog.url).hostname === new URL(travelBlogOrigin).hostname &&
          info?.blogId === travelBlogId &&
          ['ADMIN', 'AUTHOR'].includes(info.role),
        'wrong_blog',
      )
    }
  }
  async finish(req: Request) {
    const u = new URL(req.url),
      origin = socialOrigin(req)
    const match = /(?:^|;\s*)air_trip_oauth=(youtube|blogger)\.([\w-]{43})(?:;|$)/.exec(
      req.headers.get('cookie') || '',
    )
    const p = match?.[1] as Platform | undefined
    let result = 'expired'
    try {
      if (!p || !match) throw Error()
      const state = u.searchParams.get('state') || ''
      const row = await this.store.get(base + 'challenge:' + p)
      if (!row) throw Error()
      const v = this.store.unpack(row)
      if (
        v.p !== p ||
        v.origin !== origin ||
        v.expires < Date.now() ||
        v.cookie !== socialHash(match[2]) ||
        v.state !== socialHash(state) ||
        !(await this.store.cas(row, { used: true }))
      )
        throw Error()
      result = 'cancelled'
      const code = u.searchParams.get('code')
      if (u.searchParams.has('error') || !code) throw Error()
      result = 'failed'
      const app = await this.app()
      if (app.client_id !== v.client) throw Error()
      const token = await socialRequest(
        tokenUrl,
        {
          method: 'POST',
          body: new URLSearchParams({
            ...app,
            code,
            code_verifier: v.verifier,
            grant_type: 'authorization_code',
            redirect_uri: origin + callback,
          }),
        },
        this.fetcher,
      )
      result = 'scope'
      if (
        !token.refresh_token ||
        !token.access_token ||
        !scopes[p].every((s) => String(token.scope).split(/\s+/).includes(s))
      )
        throw Error()
      result = p === 'blogger' ? 'blog_permission' : 'channel_permission'
      await this.identity(p, token.access_token)
      result = 'changed'
      const key = base + p,
        old = await this.store.get(key)
      if ((old?.updated_at || '') !== v.revision) throw Error()
      const grant = {
        client: app.client_id,
        refresh: token.refresh_token,
        target: targets[p],
        connected: new Date().toISOString(),
      }
      if (!(old ? await this.store.cas(old, grant) : await this.store.insert(key, grant))) throw Error()
      result = 'connected'
    } catch (e) {
      if (e instanceof SocialRemoteError && ['wrong_channel', 'wrong_blog'].includes(e.code)) result = e.code
    }
    const dest = new URL('/std?tab=travel_longform', origin)
    dest.searchParams.set('travel_oauth', result)
    if (p) dest.searchParams.set('provider', p)
    return new Response(null, {
      status: 303,
      headers: {
        Location: dest.toString(),
        'Cache-Control': 'private, no-store',
        'Referrer-Policy': 'no-referrer',
        'Set-Cookie': cookie(origin, ''),
      },
    })
  }
  async access(p: Platform) {
    const key = base + p,
      row = await this.store.get(key),
      grant = row && this.store.unpack(row)
    if (!row || !grant?.refresh || grant.target !== targets[p] || grant.invalid)
      throw new SocialRemoteError('travel_auth')
    const app = await this.app()
    try {
      protect(grant.client === app.client_id, 'travel_client')
      const token = await socialRequest(
        tokenUrl,
        {
          method: 'POST',
          body: new URLSearchParams({ ...app, grant_type: 'refresh_token', refresh_token: grant.refresh }),
        },
        this.fetcher,
      )
      protect(token.access_token, 'travel_auth')
      await this.identity(p, token.access_token)
      return { id: targets[p], access_token: token.access_token, revision: row.updated_at }
    } catch (e) {
      if (
        e instanceof SocialRemoteError &&
        [
          'provider_invalid_grant',
          'provider_invalid_client',
          'provider_401',
          'provider_403',
          'wrong_channel',
          'wrong_blog',
          'travel_client',
        ].includes(e.code)
      ) {
        await this.store.cas(row, { invalid: true })
        throw new SocialRemoteError('travel_auth')
      }
      throw e
    }
  }
  async current(p: Platform, revision: string) {
    return (await this.store.get(base + p))?.updated_at === revision
  }
}

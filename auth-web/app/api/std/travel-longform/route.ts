import { requireStdUser } from '@/lib/stdWeb'
import { commerceBody } from '@/lib/stdCommerceIntegration'
import { commerceSameOrigin } from '@/lib/commerceRequestOrigin'
import { TravelGoogle, travelAccount, travelPlatform } from '@/lib/travelGoogle'
import { TripQueue, canPublishTravel } from '@/lib/travelLongform'
import { ProductReadError } from '@/lib/shoppingProductSource'
import { SocialError } from '@/lib/socialPublishing'

export const dynamic = 'force-dynamic'
const respond = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
async function handle(req: Request) {
  const q = new URL(req.url).searchParams
  if (
    q.has('impersonate') ||
    q.has('email') ||
    !commerceSameOrigin(req) ||
    req.headers.get('x-impersonate-email') ||
    req.headers.get('authorization')?.startsWith('Bearer air_commerce_')
  )
    return respond({ error: '본인 계정으로 진행하세요.' }, 403)
  const auth = await requireStdUser(req)
  if (!auth.ok) return auth.response
  const owner = auth.requester.email.toLowerCase(),
    profileId =
      auth.requester.authenticatedEmail?.toLowerCase() === owner ? String(auth.requester.user.id || '') : '',
    queue = new TripQueue(),
    google = new TravelGoogle()
  try {
    if (req.method === 'GET')
      return respond({
        items: await queue.list(owner),
        connections: canPublishTravel(owner, profileId) ? await google.status() : undefined,
        blogId: await queue.blogger(owner, profileId),
        canPublish: canPublishTravel(owner, profileId),
      })
    const b = await commerceBody(req)
    if (['googleSettings', 'googleSave', 'googleVerify'].includes(b.action)) {
      travelAccount(owner, profileId)
      if (b.action === 'googleSettings')
        return respond({ ...(await google.settings()), blogId: await queue.blogger(owner, profileId) })
      if (b.action === 'googleSave') return respond(await google.configure(b))
      return respond(await google.verify(travelPlatform(b.provider), b.kind))
    }
    if (b.action === 'connect' || b.action === 'disconnect') {
      travelAccount(owner, profileId)
      const provider = travelPlatform(b.provider)
      if (b.action === 'connect') return await google.begin(req, provider, owner, profileId)
      await google.clear(provider)
      return respond({ ok: true })
    }
    if (b.action === 'blogger')
      return respond({ blogId: await queue.connectBlog(owner, profileId, b.enabled, b.previous) })
    if (b.action === 'start') return respond({ id: await queue.start(owner, b, profileId) }, 201)
    if (b.action === 'cancel') {
      await queue.cancel(owner, b.id)
      return respond({ ok: true })
    }
    if (b.action === 'link') return respond({ url: await queue.link(owner, b.id, b.file) })
    return respond({ error: '요청을 확인하세요.' }, 400)
  } catch (e) {
    if (e instanceof SocialError) return respond({ error: e.message }, e.status)
    if (e instanceof ProductReadError) return respond({ error: e.message }, 400)
    return respond({ error: '제작 상태를 확인하지 못했습니다. 잠시 후 다시 시도하세요.' }, 503)
  }
}
export { handle as GET, handle as POST }

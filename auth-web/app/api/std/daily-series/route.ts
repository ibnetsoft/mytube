import { requireStdUser } from '@/lib/stdWeb'
import { scheduleRequest } from '@/lib/dailySeriesHttp'

export const dynamic = 'force-dynamic'
async function handle(req:Request) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response
    return scheduleRequest(req, auth.requester.authenticatedEmail)
}
export { handle as GET, handle as PUT }

import { requireAdmin, isAuthResponse } from '../_auth'
import { scheduleRequest } from '@/lib/dailySeriesHttp'

export const dynamic = 'force-dynamic'
async function handle(req:Request) {
    const auth = await requireAdmin(req)
    if (isAuthResponse(auth)) return auth
    return scheduleRequest(req, auth.user.email)
}
export { handle as GET, handle as PUT }

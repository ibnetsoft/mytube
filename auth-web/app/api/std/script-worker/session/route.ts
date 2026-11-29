import { NextResponse } from 'next/server'
import { requireScriptWorkerUser } from '@/lib/stdScriptWorkerAccess'
import { getEmailFromDesktopToken, signDesktopSessionToken } from '@/lib/desktopSession'
export const dynamic='force-dynamic'
export async function POST(req: Request){
    const auth=await requireScriptWorkerUser(req);if(!auth.ok)return auth.response
    const bearer=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'')
    const token=getEmailFromDesktopToken(bearer)?bearer:signDesktopSessionToken(auth.requester.email)
    return NextResponse.json({session_token:token},{headers:{'Cache-Control':'no-store'}})
}

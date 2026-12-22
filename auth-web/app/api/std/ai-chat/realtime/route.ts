import {requireStdUser} from '@/lib/stdWeb'
import {chatRealtimeToken} from '@/lib/stdAiChatRealtimeToken'
import {getEmailFromDesktopToken} from '@/lib/desktopSession'
export const dynamic='force-dynamic'
const headers={'Cache-Control':'private, no-store','Vary':'Authorization, Cookie, x-impersonate-email'}
export async function GET(req:Request){
    const auth=await requireStdUser(req)
    if(!auth.ok)return auth.response
    try{
        const bearer=req.headers.get('authorization')||''
        const primary=bearer.toLowerCase().startsWith('bearer ')?bearer.slice(7).trim():decodeURIComponent((req.headers.get('cookie')||'').match(/(?:^|;\s*)std_session_token=([^;]+)/)?.[1]||'')
        let expires=Math.floor(Date.now()/1000)+300
        if(getEmailFromDesktopToken(primary)){
            const parts=Buffer.from(primary,'base64url').toString('utf8').split('.')
            expires=Math.min(expires,Number(parts.at(-2))+30*24*60*60)
        }else{
            // requireStdUser already verified this GoTrue token; only bound its remaining lifetime.
            const exp=JSON.parse(Buffer.from(primary.split('.')[1]||'','base64url').toString()).exp
            if(Number.isSafeInteger(exp))expires=Math.min(expires,exp)
        }
        return Response.json(chatRealtimeToken(auth.requester.email,Math.floor(Date.now()/1000),expires),{headers})
    }catch{return Response.json({error:'실시간 연결을 준비하지 못했습니다. 연결을 다시 확인합니다.'},{status:503,headers})}
}

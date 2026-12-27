import {requireStdUser} from '@/lib/stdWeb'
import {privateJson} from '@/lib/dailySeriesHttp'
import {delegatedScheduleRequest} from '@/lib/dailySeriesScope'
import {approve,authorization,disconnect,issuer,linked,OAuthError,redirect} from '@/lib/studioMcpOAuth'
export const dynamic='force-dynamic'
async function handle(req:Request){
    if(req.method==='POST'&&(req.headers.get('origin')!==issuer||!req.headers.get('content-type')?.startsWith('application/json')))return privateJson({error:'AIR Studio에서 연결해 주세요.'},403)
    const auth=await requireStdUser(req)
    if(!auth.ok)return auth.response
    const owner=auth.requester.authenticatedEmail?.trim().toLowerCase()
    if(!owner||delegatedScheduleRequest(req))return privateJson({error:'본인 계정에서 연결해 주세요.'},403)
    try{
        if(req.method==='GET')return privateJson({owner,linked:await linked(owner)})
        const b=await req.json()
        if(b.action==='disconnect'){await disconnect(owner);return privateJson({linked:false})}
        if(!['review','allow','deny'].includes(b.action)||typeof b.query!=='string'||b.query.length>8192)throw new OAuthError('invalid_request')
        const c=await authorization(new URLSearchParams(b.query))
        if(b.action==='review')return privateJson({owner,scope:c.scope})
        if(b.expectedOwner!==owner)return privateJson({error:'로그인 계정이 변경되었습니다. 계정을 다시 확인하세요.'},409)
        return privateJson({redirect:redirect(c,b.action==='allow'?await approve(owner,c):undefined)})
    }catch(e){return privateJson({error:e instanceof OAuthError?'연결 요청이 만료되었거나 올바르지 않습니다. ChatGPT에서 다시 연결해 주세요.':'연결 상태를 확인하지 못했습니다. 잠시 후 다시 시도하세요.'},e instanceof OAuthError?400:503)}
}
export {handle as GET,handle as POST}

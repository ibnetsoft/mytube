import {SocialOAuth,socialOrigin,socialNonce,socialOAuthRedirect} from '@/lib/socialPublishingOAuth'
import {socialProvider} from '@/lib/socialPublishing'
export const dynamic='force-dynamic'
export const maxDuration=120
export async function GET(req:Request,{params}:{params:{provider:string}}){
    const origin=socialOrigin(req),u=new URL(req.url);let result='failed'
    try{const provider=socialProvider(params.provider);if(!u.searchParams.has('error')){await new SocialOAuth().finish(provider,u.searchParams.get('state')||'',socialNonce(req),u.searchParams.get('code')||'',origin);result='connected'}}catch{}
    return socialOAuthRedirect(origin,result)
}

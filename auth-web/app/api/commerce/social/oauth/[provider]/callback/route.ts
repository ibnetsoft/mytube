import {SocialOAuth,socialOrigin,socialNonce,socialOAuthRedirect} from '@/lib/socialPublishingOAuth'
import {socialProvider} from '@/lib/socialPublishing'
export const dynamic='force-dynamic'
export const maxDuration=120
export async function GET(req:Request,{params}:{params:{provider:string}}){
    const origin=socialOrigin(req),u=new URL(req.url);let result='failed',series=false
    try{const provider=socialProvider(params.provider);if(!u.searchParams.has('error')){const saved=await new SocialOAuth().finish(provider,u.searchParams.get('state')||'',socialNonce(req),u.searchParams.get('code')||'',origin);series=!!saved.seriesChannel;result='connected'}}catch{}
    return socialOAuthRedirect(origin,result,series)
}

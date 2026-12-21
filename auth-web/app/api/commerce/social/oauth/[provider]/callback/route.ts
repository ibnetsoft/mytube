import {SocialOAuth,socialOrigin} from '@/lib/socialPublishingOAuth'
import {socialProvider} from '@/lib/socialPublishing'
export const dynamic='force-dynamic'
export const maxDuration=120
export async function GET(req:Request,{params}:{params:{provider:string}}){
    const origin=socialOrigin(req),u=new URL(req.url);let result='failed'
    try{const provider=socialProvider(params.provider),nonce=/(?:^|;\s*)air_social_oauth=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.get('cookie')||'')?.[1]||'';if(!u.searchParams.has('error')){await new SocialOAuth().finish(provider,u.searchParams.get('state')||'',nonce,u.searchParams.get('code')||'',origin);result='connected'}}catch{}
    return new Response(null,{status:303,headers:{Location:origin+'/std?social_oauth='+result,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Set-Cookie':`air_social_oauth=; Path=/api/commerce/social/oauth; HttpOnly; SameSite=Lax; Max-Age=0${origin.startsWith('https:')?'; Secure':''}`}})
}

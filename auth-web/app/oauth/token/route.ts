import {exchange,OAuthError} from '@/lib/studioMcpOAuth'
export const dynamic='force-dynamic'
export async function POST(req:Request){
    const headers={'Cache-Control':'no-store',Pragma:'no-cache'}
    try{
        if(!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))throw new OAuthError('invalid_request')
        const body=await req.text()
        if(body.length>8192)throw new OAuthError('invalid_request')
        return Response.json(await exchange(new URLSearchParams(body)),{headers})
    }catch(e){return Response.json({error:e instanceof OAuthError?e.message:'temporarily_unavailable'},{status:e instanceof OAuthError?400:503,headers})}
}

import {SocialSourceReader} from '@/lib/socialPublishingSource'
export const dynamic='force-dynamic'
export const maxDuration=300
async function handle(req:Request,{params}:{params:{token:string}}){try{return await new SocialSourceReader().media(req,params.token)}catch{return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}})}}
export const GET=handle
export const HEAD=handle

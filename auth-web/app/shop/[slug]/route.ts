import {SocialStore} from '@/lib/socialPublishingStore'
import {publicProfile} from '@/lib/shoppingProfiles'
import {tickets,recordEvent} from '@/lib/shopTraffic'
import {shopResponse} from '@/lib/shopPage'

export const dynamic='force-dynamic'
export async function GET(_request:Request,{params}:{params:{slug:string}}){
    try{
        const view=await publicProfile(new SocialStore(),params.slug)
        return shopResponse(view,false,view?tickets(params.slug,view.items):undefined)
    }
    catch{return shopResponse(null,true)}
}

export async function POST(req:Request,{params}:{params:{slug:string}}){
    let status=204
    try{await recordEvent(req,params.slug,new SocialStore())}
    catch(e:any){status=[400,403,413,503].includes(e?.status)?e.status:400}
    return new Response(null,{status,headers:{'Cache-Control':'no-store'}})
}

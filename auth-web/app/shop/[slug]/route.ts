import {SocialStore} from '@/lib/socialPublishingStore'
import {publicProfile} from '@/lib/shoppingProfiles'
import {shopResponse} from '@/lib/shopPage'

export const dynamic='force-dynamic'
export async function GET(_request:Request,{params}:{params:{slug:string}}){
    try{return shopResponse(await publicProfile(new SocialStore(),params.slug))}
    catch{return shopResponse(null,true)}
}

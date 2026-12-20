import {supabaseAdmin as db} from './supabaseAdmin'
export async function admitCommerceVideos(){
    // An integration outage must never prevent the existing longform coordinator.
    try{const r=await db.rpc('std_commerce_video_admit').abortSignal(AbortSignal.timeout(15000));return r.error?{admitted:0,error:'commerce_admission_unavailable'}:r.data}
    catch{return{admitted:0,error:'commerce_admission_unavailable'}}
}

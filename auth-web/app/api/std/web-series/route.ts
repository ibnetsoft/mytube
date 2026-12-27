import {requireStdUser} from '@/lib/stdWeb'
import {delegatedScheduleRequest} from '@/lib/dailySeriesScope'
import {privateJson} from '@/lib/dailySeriesHttp'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {listVideoCategories} from '@/lib/videoCategoryStore'
import {ownedSchedules,decode,dueAt,digest,idle,connection,saveSchedule,keyPattern,jobPrefix,type Schedule} from '@/lib/webSeriesStore'
import {supabaseAdmin} from '@/lib/supabaseAdmin'
export const dynamic='force-dynamic'
async function handle(req:Request){
    const auth=await requireStdUser(req)
    if(!auth.ok)return auth.response
    const owner=auth.requester.authenticatedEmail?.trim().toLowerCase()
    if(!owner||delegatedScheduleRequest(req)||!commerceSameOrigin(req))return privateJson({error:'본인 계정에서 이용하세요.'},403)
    try{
        const categories=await listVideoCategories()
        if(req.method==='PUT'){
            const b=await req.json().catch(()=>null)
            const c=categories.find(c=>c.name===b?.selection?.name&&c.format===b?.selection?.format)
            if(!c)return privateJson({error:'카테고리를 다시 선택하세요.'},400)
            await saveSchedule(owner,c,b)
        }
        const prefix=jobPrefix+digest(owner)+':'
        const [rows,account,jobs]=await Promise.all([ownedSchedules(owner),connection(owner),supabaseAdmin.from('global_settings').select('key,value,updated_at').like('key',keyPattern(prefix)).order('key',{ascending:false}).limit(24)])
        if(jobs.error)throw Error('최근 회차를 조회하지 못했습니다.')
        return privateJson({account:account&&{id:account.id,name:account.name},categories,schedules:rows.map(row=>{
            const {owner:_,binding,appRevision,...s}=decode<Schedule>(row)
            return {...s,next:dueAt(row)===idle?null:dueAt(row)}
        }),jobs:jobs.data.map(row=>{const j=decode<any>(row);return {id:row.key,day:j.day,category:j.schedule.category,phase:j.phase,detail:j.detail,done:j.parts.length,total:j.plan?.shots?.length||0,video:j.video}})})
    }catch(e){return privateJson({error:e instanceof Error?e.message:'내 예약을 확인하세요.'},req.method==='PUT'?409:503)}
}
export {handle as GET,handle as PUT}

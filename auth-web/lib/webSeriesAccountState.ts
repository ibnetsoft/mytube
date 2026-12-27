import {ownedSchedules,decode,dueAt,digest,idle,connection,keyPattern,jobPrefix,type Schedule} from '@/lib/webSeriesStore'
import {supabaseAdmin} from '@/lib/supabaseAdmin'
import type {VideoCategory} from './videoCategories'

export async function webSeriesAccountState(owner:string,categories:VideoCategory[]){
    const prefix=jobPrefix+digest(owner)+':'
    const [rows,account,jobs]=await Promise.all([ownedSchedules(owner),connection(owner),supabaseAdmin.from('global_settings').select('key,value,updated_at').like('key',keyPattern(prefix)).order('key',{ascending:false}).limit(24)])
    if(jobs.error)throw Error('최근 회차를 조회하지 못했습니다.')
    return {account:account&&{id:account.id,name:account.name},categories,schedules:rows.map(row=>{
        const {owner:_,binding,appRevision,...s}=decode<Schedule>(row)
        return {...s,next:dueAt(row)===idle?null:dueAt(row)}
    }),jobs:jobs.data.map(row=>{const j=decode<any>(row);return {id:row.key,day:j.day,category:j.schedule.category,phase:j.phase,detail:j.detail,done:j.parts.length,total:j.plan?.shots?.length||0,video:j.video}})}
}

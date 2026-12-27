import {getRow,insert,digest,type Schedule} from './webSeriesStore'
import {seriesDefaults} from './dailySeries'

export async function claimLegacySeriesDay(s:Schedule,day:string,releaseDay:string){
    if(s.owner!=='ejsh0519@naver.com'||!seriesDefaults.some(d=>d.id===s.series))return true
    const prefix='air_legacy_episode_v1:'+digest(s.owner)+':'+s.series+':'
    for(const key of [prefix+'day:'+day,prefix+'release:'+releaseDay]){
        const value=JSON.stringify({executor:'server',day})
        const row=await insert(key,value)||await getRow(key)
        if(!row)return false
        const claim=JSON.parse(row.value)
        if(claim.executor!=='server'||claim.day!==day)return false
    }
    return true
}

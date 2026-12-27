import {claimLegacySeriesDay} from './legacyEpisodeFence'
import {dailySlot,koreanDay} from './dailySeriesRun'
import {insert,encode,jobKey,type Schedule} from './webSeriesStore'

// Both the cron tick and a user request claim the same category and Korean calendar day.
export async function enqueueSeriesDay(schedule:Schedule,now:Date){
    const day=koreanDay(now)
    const {start,publishAt}=dailySlot(schedule,day)
    const releaseDay=new Intl.DateTimeFormat('en-CA',{timeZone:schedule.zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(publishAt?new Date(publishAt):start)
    if(!await claimLegacySeriesDay(schedule,day,releaseDay))return {day,created:false}
    // Freeze at enqueue so resumed work cannot mix two different narrators.
    if(schedule.series==='screen-review' && schedule.language==='ja'){
        schedule={...schedule,reviewProfile:'ja-jun-v1',dialogue:schedule.dialogue!==false}
    }
    const job={schedule,day,phase:'대기',publishAt,attempts:0,parts:[],detail:''}
    const created=await insert(jobKey(schedule,day),encode(now.toISOString(),job))
    return {day,created:!!created}
}

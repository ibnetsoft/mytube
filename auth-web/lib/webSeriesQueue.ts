import {dailySlot,koreanDay} from './dailySeriesRun'
import {insert,encode,jobKey,type Schedule} from './webSeriesStore'

// Both the cron tick and a user request claim the same category and Korean calendar day.
export async function enqueueSeriesDay(schedule:Schedule,now:Date){
    const day=koreanDay(now)
    const {publishAt}=dailySlot(schedule,day)
    const job={schedule,day,phase:'대기',publishAt,attempts:0,parts:[],detail:''}
    const created=await insert(jobKey(schedule,day),encode(now.toISOString(),job))
    return {day,created:!!created}
}

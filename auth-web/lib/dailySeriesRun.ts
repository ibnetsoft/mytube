import type {DailySeries} from './dailySeries'

export function koreanDay(now:Date) { return new Date(+now + 9 * 3600_000).toISOString().slice(0,10) }

function localClock(at:Date, zone:string) {
    const parts = new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(at)
    const p = Object.fromEntries(parts.map(part=>[part.type,part.value]))
    return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute
}
export function dailySlot(series:Pick<DailySeries,'production'|'publication'|'days'|'zone'>, day:string) {
    const start = new Date(day+'T'+series.production+':00+09:00')
    if (!series.publication) return {start, publishAt:null}
    const localDay = localClock(start,series.zone).slice(0,10)
    const releaseDay = new Date(Date.parse(localDay+'T00:00Z') + series.days * 86400_000).toISOString().slice(0,10)
    const target = releaseDay+'T'+series.publication
    const wall = Date.parse(target+'Z')
    // Offsets on either side of a transition cover repeated and skipped local times.
    const candidates = [-1,1].map(delta=>{
        const probe = wall + delta * 86400_000
        const offset = Date.parse(localClock(new Date(probe),series.zone)+'Z') - probe
        return new Date(wall - offset)
    }).sort((a,b)=>+a - +b)
    const selected = candidates.find(date=>localClock(date,series.zone)===target)
        ?? candidates.find(date=>localClock(date,series.zone)>target)
    if (!selected) throw Error('공개 시각을 계산하지 못했습니다.')
    return {start,publishAt:selected.toISOString()}
}

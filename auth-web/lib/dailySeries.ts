import defaults from './dailySeriesDefaults.json'

export type DailyControls={enabled:boolean;production:string;channel:string;publication:string|null;days:number}
export type DailySeries=DailyControls & {id:string;name:string;zone:string;group:string;revision:string;applied:boolean}
export const seriesDefaults=defaults
export const schedulePrefix='air_series_schedule_v1:'
export const appliedPrefix='air_series_applied_v1:'
export const originalRevision='initial'
const time=(s:unknown):s is string=>typeof s==='string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s)
export function controls(raw:DailyControls):DailyControls{
    if(!raw || typeof raw.enabled!=='boolean' || !time(raw.production) || !(raw.publication===null || time(raw.publication))
        || ![0,1].includes(raw.days) || typeof raw.channel!=='string' || !/^UC[A-Za-z0-9_-]{22}$/.test(raw.channel))throw Error('제작·공개 시각과 YouTube 채널 ID를 확인하세요.')
    return {enabled:raw.enabled,production:raw.production,publication:raw.publication,days:raw.publication===null?0:raw.days,channel:raw.channel}
}

export function validatePublication(v:DailyControls,zone:string){
    if(v.publication===null||v.days===1)return
    const formatter=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
    for(const month of ['01','07']){
        const atStart=formatter.format(new Date('2026-'+month+'-15T'+v.production+':00+09:00'))
        if(v.publication<=atStart)throw Error('제작 당일 공개 시각은 제작 시작보다 늦어야 합니다. 공개 시간대와 당일·다음 날을 확인하세요.')
    }
}

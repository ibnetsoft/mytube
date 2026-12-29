import {labels,names,type Snapshot} from './productionLabels'
import {createHmac} from 'node:crypto'
import {decision, directions, type Report, type Series} from './channelPerformance'
import type {DailySeries} from './dailySeries'

export const centerPrefix = 'air_center_v1:'
export const stockIds = ['ko-drama','ja-drama','history','x-story']
export const snapshotKey = centerPrefix+'snapshot'
export const stockKey = (id:string) => centerPrefix+'stock:'+id
export function stockSetting(item:DailySeries, target:number, secret:string) {
    if (!stockIds.includes(item.id) || ![0,2,3].includes(target) || (target && !item.enabled)) {
        throw Error('예비 제작 대상과 일수를 확인하세요.')
    }
    const message = [stockKey(item.id),item.channel,item.revision,target].join('|')
    return {target,signature:createHmac('sha256',secret).update(message).digest('hex')}
}

export function targetOf(item:DailySeries, raw:string|undefined, secret:string) {
    try {
        const obj = JSON.parse(raw || '{}')
        return stockSetting(item,obj.target,secret).signature === obj.signature ? Number(obj.target) : 0
    } catch {return 0}
}

export function parseSnapshot(raw?:string):Snapshot|null {
    try {
        const s = JSON.parse(raw || '{}') as Snapshot
        const ids = Object.keys(names)
        if (![s.at,s.free,s.minimum].every(Number.isFinite) || !Array.isArray(s.items) ||
            s.items.length!==ids.length || !ids.every(id=>s.items.some(i=>i.id===id))) return null
        const items=s.items.map(i=>{
            if(!Object.hasOwn(labels,i.status) || !/^\d\d:\d\d$/.test(i.start) ||
                !/^\d{4}-\d\d-\d\d$/.test(i.day) || (i.publish && !Number.isFinite(Date.parse(i.publish)))) throw Error()
            return {id:i.id,day:i.day,start:i.start,publish:i.publish,status:i.status,
                previous:i.previous||null,ready:(i.ready||[]).slice(0,3),until:i.until||null,external:!!i.external}
        })
        return {at:s.at,free:s.free,minimum:s.minimum,items}
    } catch {return null}
}

export function performanceFor(id:Series,raw?:string,now=Date.now()) {
    try {
        const report = JSON.parse(raw || '{}') as Report
        if(report.channel!==directions[id].channel) return null
        const result = decision(report,id,now)
        return {note:result.note,mode:result.mode,windows:'windows' in result ? result.windows : []}
    } catch {return null}
}
export type CenterData = {
    snapshot:Snapshot|null,
    settings:{id:string,enabled:boolean,revision:string,target:number}[],
    performance:{id:string,stats:ReturnType<typeof performanceFor>}[]
}

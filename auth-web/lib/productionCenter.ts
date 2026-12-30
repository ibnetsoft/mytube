import {labels,names,type Snapshot,type Cleanup,type UploadCleanup,type DriveStatus} from './productionLabels'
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

export const driveKey = centerPrefix+'drive'
export const uploadKey = centerPrefix+'uploads'
export function drivePolicy(enabled:boolean,revision:number,secret:string,key=driveKey) {
    const message=[key,Number(enabled),revision].join('|')
    return {enabled,revision,signature:createHmac('sha256',secret).update(message).digest('hex')}
}
export function readPolicy(raw:string|undefined,secret:string,key=driveKey){
    try {
        const p=JSON.parse(raw||'{}')
        if(typeof p.enabled==='boolean' && Number.isSafeInteger(p.revision) && p.revision>0 &&
           drivePolicy(p.enabled,p.revision,secret,key).signature===p.signature)
            return {enabled:p.enabled,revision:p.revision}
    } catch {}
    return null
}
function cleanup(c:Cleanup):Cleanup {
    const {scanned,eligible,removed,count,skipped,partial}=c
    if(![scanned,eligible,removed,count,skipped].every(n=>Number.isSafeInteger(n)&&n>=0)||scanned>8640000000000000) throw Error()
    return {scanned,eligible,removed,count,skipped,partial:!!partial}
}
function parseDrive(d?:DriveStatus):DriveStatus|undefined {
    try {
        if(!d || !['idle','deferred','off','unverified'].includes(d.state) || !Number.isSafeInteger(d.revision))return
        const volumes=d.volumes.filter(v=>['C','D','G'].includes(v.letter)&&Number.isSafeInteger(v.total)&&
            Number.isSafeInteger(v.free)&&v.free>=0&&v.total>0&&v.total>=v.free).slice(0,3)
            .map(({letter,free,total})=>({letter,free,total}))
        return {volumes,state:d.state,revision:d.revision,low:50,critical:20,days:7,
            last:d.last?cleanup(d.last):null,history:d.history.slice(0,5).map(cleanup)}
    } catch {return}
}

function parseUploads(u?:UploadCleanup):UploadCleanup|undefined {
    try {
        if(!u||!['idle','deferred','off','unverified'].includes(u.state)) return
        const history=u.history.slice(0,5).map(({at,count,removed})=>({at,count,removed}))
        if(![u.revision,u.waiting,...history.flatMap(h=>[h.at,h.count,h.removed])]
            .every(n=>Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000))return
        return {revision:u.revision,state:u.state,waiting:u.waiting,history}
    }catch{return}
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
            const starts=i.external && Array.isArray(i.starts) && i.starts.length>1 && i.starts.length<=24 &&
                i.starts.every(t=>typeof t==='string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t)) ? i.starts : undefined
            return {id:i.id,day:i.day,start:i.start,starts,publish:i.publish,status:i.status,
                previous:i.previous||null,ready:(i.ready||[]).slice(0,3),until:i.until||null,external:!!i.external}
        })
        return {at:s.at,free:s.free,minimum:s.minimum,items,drive:parseDrive(s.drive),uploads:parseUploads(s.uploads)}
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
    uploadPolicy?:ReturnType<typeof readPolicy>,
    drivePolicy?:ReturnType<typeof readPolicy>,
    settings:{id:string,enabled:boolean,revision:string,target:number}[],
    performance:{id:string,stats:ReturnType<typeof performanceFor>}[]
}

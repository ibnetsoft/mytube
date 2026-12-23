import {createHash} from 'node:crypto'
/** Negative results only: never caches identity, privileges or successful auth. */
export function createRejectedSessionCache(ttlMs=30000,maxEntries=256){
    const rejected=new Map<string,number>()
    const key=(token:string)=>createHash('sha256').update(token).digest('hex')
    return {
        has(token:string,now=Date.now()){
            const id=key(token),until=rejected.get(id)
            if(until===undefined)return false
            if(until<=now){rejected.delete(id);return false}
            return true
        },
        remember(token:string,now=Date.now()){
            const id=key(token);rejected.delete(id);rejected.set(id,now+ttlMs)
            while(rejected.size>maxEntries)rejected.delete(rejected.keys().next().value!)
        },
    }
}
export const rejectedStdSessions=createRejectedSessionCache()

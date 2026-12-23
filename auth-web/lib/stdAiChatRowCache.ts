import {createHash} from 'node:crypto'
const encodedRecords=new WeakMap<object,string>()
/** Only exact, freshly validated row projections enter encodedRecords. Other
 * values retain normal JSON.stringify behavior. Authentication is never cached.
 */
export function serializeChatSnapshot(state:any){
    const {tasks,actions,...rest}=state
    const encode=(value:any)=>encodedRecords.get(value)||JSON.stringify(value)
    return JSON.stringify(rest).slice(0,-1)+',"tasks":{'+Object.entries(tasks).map(([id,value])=>JSON.stringify(id)+':'+encode(value)).join(',')+'},"actions":['+actions.map(encode).join(',')+']}'
}
/** Each DB write rotates poll_revision, including writes that retain updated_at.
 * Cache only owner-scoped rows whose exact current revision was just read.
 * Delivery links and worker liveness are deliberately read afresh by chatState.
 */
export function createChatRowCache(maxBytes = 16 * 1024 * 1024) {
    const entries = new Map<string, { revision: string; row: any; bytes: number }>()
    let bytes = 0
    const projections=new WeakMap<object,{owner:string;revision:string;signature:string;value:any;version:string}>()
    const key = (owner: string, id: string) => JSON.stringify([owner, id])
    return {
        project(owner:string,row:any,decoration:unknown,make:()=>any){
            // The caller just read the current owner-scoped revision. Delivery
            // is read afresh and participates in this small projection key.
            const signature=JSON.stringify(decoration),cached=projections.get(row)
            if(row.poll_revision&&cached?.owner===owner&&cached.revision===row.poll_revision&&cached.signature===signature)return cached
            const value=Object.freeze(make()),json=JSON.stringify(value),version=createHash('sha256').update(json).digest('base64url').slice(0,22)
            encodedRecords.set(value,json)
            const entry={owner,revision:row.poll_revision,signature,value,version}
            if(row.poll_revision)projections.set(row,entry)
            return entry
        },
        async read(owner: string, heads: any[], load: (ids: string[]) => Promise<any[]>) {
            const result = new Map<string, any>(), missing: string[] = []
            for (const head of heads) {
                const k = key(owner, head.id), item = entries.get(k)
                if (item && head.poll_revision && item.revision === head.poll_revision) {
                    entries.delete(k); entries.set(k, item)
                    result.set(head.id, item.row)
                } else missing.push(head.id)
            }
            if (missing.length) for (const row of await load([...new Set(missing)])) {
                result.set(row.id, row)
                const k = key(owner, row.id), old = entries.get(k)
                if (old) { bytes -= old.bytes; entries.delete(k) }
                const size = Buffer.byteLength(JSON.stringify(row))
                if (!row.poll_revision || size > maxBytes) continue
                while (bytes + size > maxBytes || entries.size >= 200) {
                    const oldest = entries.keys().next().value!
                    bytes -= entries.get(oldest)!.bytes; entries.delete(oldest)
                }
                entries.set(k, { revision: row.poll_revision, row, bytes: size }); bytes += size
            }
            return heads.flatMap(head => result.has(head.id) ? [result.get(head.id)] : [])
        },
    }
}
export const chatRowCache = createChatRowCache()

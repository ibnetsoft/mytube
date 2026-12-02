export type VideoJob={id:string;batch_id?:string|null;scene_number:number;state:string;phase:string;instructions?:string;source_url?:string;duration?:number;aspect?:string;camera?:string;clip_id?:string;error?:string;created_at:string;completed_at?:string;result?:{prompt:string}}
export type VideoBatchInput={common_instructions:string;duration:number;aspect:string;camera:string;scenes:{scene_number:number;instructions:string;scene_seconds?:number;image_url:string;retry_of?:string|null}[]}
export type VideoBatch={id:string;created_at?:string;phase:string;total:number;input:VideoBatchInput;results:{scene_number:number;job_id?:string;error?:string}[]}
export const videoTerminal=(state:string)=>['ready','failed','stale','needs_attention','cancelled'].includes(state)
export function batchVideoRows(batch:VideoBatch,jobs:VideoJob[]){
    const byId=new Map(jobs.map(j=>[j.id,j]))
    return batch.input.scenes.map(item=>{
        const result=batch.results.find(r=>r.scene_number===item.scene_number),job=result?.job_id?byId.get(result.job_id):undefined
        const interrupted=!job&&!result?.error&&Boolean(batch.created_at)&&Date.parse(batch.created_at!)<Date.now()-360000
        return {...item,job,state:result?.error?'skipped':job?.state||(interrupted?'needs_attention':'submitting'),error:result?.error||job?.error||''}
    })
}
export function batchVideoCounts(batch:VideoBatch,jobs:VideoJob[]){
    const rows=batchVideoRows(batch,jobs)
    const count=(states:string[])=>rows.filter(r=>states.includes(r.state)).length
    return {total:rows.length,ready:count(['ready']),processing:count(['processing']),queued:count(['queued','submitting']),failed:count(['failed','stale','needs_attention','skipped']),cancelled:count(['cancelled']),done:rows.every(r=>videoTerminal(r.state)||r.state==='skipped')}
}

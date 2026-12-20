const sha=(value:unknown)=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)
export function retainedFlowDownload(job:any){
    const d=job?.metadata?.download_receipt
    return d?.status==='downloaded_and_verified'&&d.full_decode_passed===true&&d.job_id===job.id
        &&sha(d.sha256)&&sha(d.input_hash)&&d.source_sha256===job.metadata.input?.source?.sha256
}
export function retainedFlowSubmission(job:any){
    const r=job?.metadata?.provider_receipt
    return retainedFlowDownload(job)||(r?.job_id===job?.id&&r?.source_sha256===job?.metadata?.input?.source?.sha256
        &&['generated','submitted','submission_uncertain'].includes(r?.state))
}

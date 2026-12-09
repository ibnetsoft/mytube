/** The owner MUST come from requireStdUser, never a request-body identity. */
export async function pairExecutionServer(db:any, owner:string):Promise<string|null> {
    const {data,error}=await db.rpc('std_execution_server_pair',{p_owner:owner})
    // Rolling installation: keep the existing paired workers until the
    // additive migration and a healthy server are both present.
    if(error){
        if(['42883','PGRST202'].includes(error.code))return null
        throw new Error('작업 서버 연결 상태를 확인하지 못했습니다.')
    }
    return typeof data==='string'&&/^server-[a-f0-9]{32}$/.test(data)?data:null
}

export function executionConnection(workerIds:string[],workers:{id:string}[]){
    const server_paired=workerIds.some(id=>id.startsWith('server-'))
    const server_online=workers.some(w=>w.id.startsWith('server-'))
    return {server_paired,server_online,
        worker_online:server_online||workers.some(w=>w.id.startsWith('integrated-')),
        script_worker_online:server_online||workers.some(w=>w.id.startsWith('script-'))}
}

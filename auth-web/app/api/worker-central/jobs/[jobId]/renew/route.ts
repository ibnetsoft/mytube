import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { authenticateWorkerRequest, readJsonBodyWithLimit, isHermesJobId } from '@/lib/workerAuth'
import {centralAirMotion,AIR_MOTION_JOB,supportsCentralMotion} from '@/lib/airMotionWorker'

export const dynamic = 'force-dynamic'

const LEASE_TTL_SECONDS = Number(process.env.AIRWORKER_LEASE_TTL_SECONDS || 300)

export async function POST(req: NextRequest, { params }: { params: { jobId: string } }) {
    const auth = await authenticateWorkerRequest(req)
    if (!auth.ok) return auth.response

    const bodyResult = await readJsonBodyWithLimit(req)
    if (!bodyResult.ok) return bodyResult.response
    const { lease_id, worker_instance_id } = bodyResult.body || {}
    if (!lease_id || !worker_instance_id) {
        return NextResponse.json({ error: 'invalid_request', detail: 'lease_id and worker_instance_id are required' }, { status: 400 })
    }
    if(centralAirMotion()){
        const q=await supabaseAdmin.from('remote_render_queue').select('job_type,status,worker_id,worker_instance_id,lease_id,lease_expires_at').eq('id',params.jobId).maybeSingle()
        if(q.error)return NextResponse.json({error:'db_error'},{status:503})
        const row=q.data
        if(row?.job_type===AIR_MOTION_JOB){
            if(!auth.worker.allowed_job_types.includes(AIR_MOTION_JOB)||!supportsCentralMotion(auth.worker.capabilities)||row.worker_id!==auth.worker.worker_id||row.worker_instance_id!==worker_instance_id||row.lease_id!==lease_id)return NextResponse.json({error:'native_lease_conflict'},{status:409})
            if(row.status==='canceled')return NextResponse.json({job_id:params.jobId,lease_id,lease_expires_at:row.lease_expires_at,cancel_requested:true})
            if(row.status!=='rendering'||!(Date.parse(row.lease_expires_at)>Date.now()))return NextResponse.json({error:'native_lease_expired'},{status:409})
        }
    }

    // [AIR-0230] see claim/route.ts's comment - table/RPC choice is derived
    // from the authenticated worker's job-type family, not request input.
    let hermes: boolean
    try {
        hermes = await isHermesJobId(params.jobId)
    } catch (error) {
        return NextResponse.json({ error: 'db_error', detail: String(error) }, { status: 500 })
    }
    const { data, error } = await supabaseAdmin.rpc(
        hermes ? 'renew_worker_hermes_job_lease' : 'renew_worker_render_job_lease',
        {
            p_job_id: params.jobId,
            p_lease_id: lease_id,
            p_worker_instance_id: worker_instance_id,
            p_lease_ttl_seconds: LEASE_TTL_SECONDS,
        }
    )

    if (error) return NextResponse.json({ error: 'db_error', detail: error.message }, { status: 500 })

    const job = Array.isArray(data) ? data[0] : data
    if (!job) {
        // stale lease (already expired/reassigned), wrong worker_instance_id, or job not in a renewable state
        return NextResponse.json({ error: 'lease_conflict', detail: 'lease is no longer active for this job' }, { status: 409 })
    }

    return NextResponse.json({ job_id: job.id, lease_id: job.lease_id, lease_expires_at: job.lease_expires_at })
}

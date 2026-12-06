import {requireMotionPilotQueue} from '@/lib/airMotionPilot'
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { authenticateWorkerRequest, readJsonBodyWithLimit, isHermesJobId } from '@/lib/workerAuth'
import {centralAirMotion,AIR_MOTION_JOB,supportsCentralMotion,isolatedAirMotion,supportsAirMotion} from '@/lib/airMotionWorker'

export const dynamic = 'force-dynamic'

const VALID_STATUSES = new Set(['CLAIMED', 'PREPARING', 'RENDERING', 'UPLOADING'])

export async function POST(req: NextRequest, { params }: { params: { jobId: string } }) {
    const auth = await authenticateWorkerRequest(req)
    if (!auth.ok) return auth.response

    const bodyResult = await readJsonBodyWithLimit(req)
    if (!bodyResult.ok) return bodyResult.response
    const { lease_id, worker_instance_id, worker_status, progress, message } = bodyResult.body || {}

    if (!lease_id || !worker_instance_id || !worker_status) {
        return NextResponse.json({ error: 'invalid_request', detail: 'lease_id, worker_instance_id and worker_status are required' }, { status: 400 })
    }
    if (!VALID_STATUSES.has(worker_status)) {
        return NextResponse.json({ error: 'invalid_request', detail: `worker_status must be one of ${[...VALID_STATUSES].join(', ')}` }, { status: 400 })
    }
    const progressNum = Number(progress)
    if (!Number.isFinite(progressNum) || progressNum < 0 || progressNum > 100) {
        return NextResponse.json({ error: 'invalid_request', detail: 'progress must be a number between 0 and 100' }, { status: 400 })
    }
    {
        const q=await supabaseAdmin.from('remote_render_queue').select('job_type,status,worker_id,worker_instance_id,lease_id,lease_expires_at,email,metadata').eq('id',params.jobId).maybeSingle()
        if(q.error)return NextResponse.json({error:'db_error'},{status:503})
        const r=q.data
        const permitted=r?.metadata?.air_motion?.bundle?.storage_path?centralAirMotion()&&supportsCentralMotion(auth.worker.capabilities):isolatedAirMotion(req.url)&&supportsAirMotion(auth.worker.capabilities)
        if(r?.job_type===AIR_MOTION_JOB&&r.metadata?.air_motion?.bundle?.storage_path){try{await requireMotionPilotQueue(supabaseAdmin,r,auth.worker.worker_id)}catch{return NextResponse.json({error:'native_pilot_scope_conflict'},{status:409})}}
        if(r?.job_type===AIR_MOTION_JOB&&(!auth.worker.allowed_job_types.includes(AIR_MOTION_JOB)||!permitted||r.status!=='rendering'||r.worker_id!==auth.worker.worker_id||r.worker_instance_id!==worker_instance_id||r.lease_id!==lease_id||!(Date.parse(r.lease_expires_at)>Date.now())))return NextResponse.json({error:'native_lease_conflict'},{status:409})
        if(r&&r.job_type!==AIR_MOTION_JOB&&(!auth.worker.allowed_job_types.includes(r.job_type)||r.status!=='rendering'||r.worker_id!==auth.worker.worker_id||r.worker_instance_id!==worker_instance_id||r.lease_id!==lease_id||!(Date.parse(r.lease_expires_at)>Date.now())))return NextResponse.json({error:'render_lease_conflict'},{status:409})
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
        hermes ? 'report_worker_hermes_job_progress' : 'report_worker_render_job_progress',
        {
            p_job_id: params.jobId,
            p_lease_id: lease_id,
            p_worker_instance_id: worker_instance_id,
            p_worker_status: worker_status,
            p_progress: progressNum,
            p_message: typeof message === 'string' ? message.slice(0, 500) : null,
        }
    )

    if (error) return NextResponse.json({ error: 'db_error', detail: error.message }, { status: 500 })

    const job = Array.isArray(data) ? data[0] : data
    if (!job) {
        // Either the lease doesn't match (stale/reassigned) or the requested
        // worker_status is not a valid transition from the job's current
        // worker_status - the RPC can't distinguish these for the caller
        // without a second round trip, and both are legitimately 409s.
        return NextResponse.json({ error: 'conflict', detail: 'stale lease or invalid state transition' }, { status: 409 })
    }

    return NextResponse.json({ job_id: job.id, worker_status: job.worker_status, progress: job.progress })
}

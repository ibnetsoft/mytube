import {requireMotionPilotQueue} from '@/lib/airMotionPilot'
import {NextRequest,NextResponse} from 'next/server'
import {supabaseAdmin as db} from '@/lib/supabaseAdmin'
import {authenticateWorkerRequest,readJsonBodyWithLimit} from '@/lib/workerAuth'
import {centralAirMotion,AIR_MOTION_JOB,supportsCentralMotion} from '@/lib/airMotionWorker'
import {centralMotionTransfer} from '@/lib/stdAirMotionCentral'
export const dynamic='force-dynamic'
export async function POST(req:NextRequest,{params}:{params:{jobId:string}}){
 const auth=await authenticateWorkerRequest(req);if(!auth.ok)return auth.response
 if(!centralAirMotion()||!supportsCentralMotion(auth.worker.capabilities)||!auth.worker.allowed_job_types.includes(AIR_MOTION_JOB))return NextResponse.json({error:'native_transfer_not_authorized'},{status:403})
 const body=await readJsonBodyWithLimit(req);if(!body.ok)return body.response
 const b=body.body;if(!b||Object.keys(b).some(k=>!['action','lease_id','worker_instance_id'].includes(k)))return NextResponse.json({error:'server_owned_transfer_required'},{status:400})
 const q=await db.from('remote_render_queue').select('*').eq('id',params.jobId).maybeSingle();if(q.error)return NextResponse.json({error:'db_error'},{status:503})
 const r=q.data
 try{await requireMotionPilotQueue(db,r,auth.worker.worker_id)}catch{return NextResponse.json({error:'native_pilot_scope_conflict'},{status:409})}
 if(!r||r.job_type!==AIR_MOTION_JOB||r.worker_id!==auth.worker.worker_id||r.worker_instance_id!==b.worker_instance_id||r.lease_id!==b.lease_id||r.status!=='rendering'||!(Date.parse(r.lease_expires_at)>Date.now()))return NextResponse.json({error:'native_lease_conflict'},{status:409})
 try{return NextResponse.json(await centralMotionTransfer(db,r,b.action),{headers:{'Cache-Control':'private, no-store'}})}catch(error:any){return NextResponse.json({error:'native_transfer_unavailable'},{status:error?.status===503?503:409})}
}

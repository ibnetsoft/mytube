import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireScriptWorkerUser } from '@/lib/stdScriptWorkerAccess'
import { parseDocument, plainDocument, stringifyDocument, documentNumber, documentDigest } from '@/lib/scriptWorkerDocument'
import { editWorkerStage } from '@/lib/scriptWorkerStageEdit'
export const dynamic='force-dynamic'
export const maxDuration=60
async function readRow(id: string) {
    const url=process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL, key=process.env.SUPABASE_SERVICE_ROLE_KEY
    if(!url||!key)throw new Error('Database 설정을 확인하세요.')
    const res=await fetch(`${url}/rest/v1/script_worker_jobs?select=*&id=eq.${id}`,{headers:{apikey:key,Authorization:`Bearer ${key}`},cache:'no-store',signal:AbortSignal.timeout(25000)})
    if(!res.ok)throw new Error('Database 대본 조회 응답을 확인하지 못했습니다.')
    return parseDocument(await res.text())[0]
}
function detail(row: any, step: number) {
    const c=row.candidate||{},w=c.manual_workflow||{},stages=w.stages||[]
    return plainDocument({job:{...row.job_record,id:row.id,title:row.title,status:row.status,worker_id:row.worker_id},revision:row.revision,
        stages:stages.map((s: any)=>({name:s.name,status:s.status})),step,output:stages[step-1]?.output||null,
        script:stages.length?'':c.script||'',checked_at:Date.now()/1000,source:'database'})
}
export async function GET(req: Request) {
    const auth=await requireScriptWorkerUser(req);if(!auth.ok)return auth.response
    const u=new URL(req.url),id=u.searchParams.get('id'),step=Number(u.searchParams.get('step')||1)
    try {
        if(id){
            if(!/^[a-f0-9]{32}$/.test(id)||!Number.isInteger(step)||step<1||step>5)return NextResponse.json({error:'작업 번호를 확인하세요.'},{status:400})
            const row=await readRow(id);if(!row)return NextResponse.json({error:'저장된 작업이 없습니다.'},{status:404})
            return NextResponse.json(detail(row,step),{headers:{'Cache-Control':'no-store'}})
        }
        const page=Math.min(10000,Math.max(0,Number(u.searchParams.get('page')||0))),q=(u.searchParams.get('q')||'').slice(0,200),status=u.searchParams.get('status')||'all'
        if(!Number.isInteger(page))return NextResponse.json({error:'페이지 번호를 확인하세요.'},{status:400})
        let query=supabaseAdmin.from('script_worker_jobs').select('id,title,mode,status,worker_id,created_at,updated_at,job_record->stage',{count:'exact'}).order('created_at',{ascending:false}).range(page*30,page*30+29)
        if(q)query=query.ilike('title',`%${q.replace(/[%_]/g,'')}%`)
        if(status!=='all')query=query.eq('status',status)
        const {data,error,count}=await query
        if(error)throw new Error('Database 작업 목록 조회를 확인하지 못했습니다.')
        return NextResponse.json({items:data,total:count,page,checked_at:Date.now()/1000,source:'database'},{headers:{'Cache-Control':'no-store'}})
    }catch(error){return NextResponse.json({error:error instanceof Error?error.message:'Database 조회 실패',error_kind:'database_read'},{status:503})}
}
export async function POST(req: Request) {
    const auth=await requireScriptWorkerUser(req);if(!auth.ok)return auth.response
    let b:any
    try{b=await req.json()}catch{return NextResponse.json({error:'저장할 내용을 확인하세요.'},{status:400})}
    if(!/^[a-f0-9]{32}$/.test(b.id||'')||!Number.isInteger(b.step)||b.step<1||b.step>5||!['save','approve'].includes(b.action))return NextResponse.json({error:'대본 단계와 작업 번호를 확인하세요.'},{status:400})
    try{
        const row=await readRow(b.id)
        if(!row)return NextResponse.json({error:'저장된 작업이 없습니다.'},{status:404})
        if(documentNumber(row.revision)!==b.expected_revision||row.job_record.candidate_hash!==b.expected_hash)return NextResponse.json({error:'다른 화면에서 수정됐습니다. 최신 내용을 다시 불러오세요.'},{status:409})
        // Verify hash compatibility before any write, preserving untouched source bindings.
        if(documentDigest(row.candidate)!==row.job_record.candidate_hash)throw new Error('저장본 해시 검증이 필요합니다. 원본을 변경하지 않았습니다.')
        const changed=editWorkerStage(row,b)
        if(changed){
            const expected=row.revision;delete row.revision
            const url=process.env.NEXT_PUBLIC_SUPABASE_URL||process.env.SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY!
            const r=await fetch(url+'/rest/v1/rpc/save_script_worker_job',{method:'POST',headers:{apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:stringifyDocument({p_row:row,p_expected_revision:expected}),cache:'no-store',signal:AbortSignal.timeout(30000)})
            if(!r.ok)return NextResponse.json({error:r.status===409?'저장 버전이 변경됐습니다. 다시 불러오세요.':'Database 저장 응답을 확인하지 못했습니다. 재전송 전에 저장본을 다시 확인하세요.'},{status:r.status===409?409:503})
            row.revision=await r.json()
        }
        return NextResponse.json({...detail(row,b.step),saved:true,changed},{headers:{'Cache-Control':'no-store'}})
    }catch(error){return NextResponse.json({error:error instanceof Error?error.message:'저장 결과를 확인하지 못했습니다.'},{status:409})}
}

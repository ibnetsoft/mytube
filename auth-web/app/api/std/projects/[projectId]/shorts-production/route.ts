import { NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import sharp from 'sharp'
import { requireStdUser } from '@/lib/stdWeb'
import { supabaseAdmin as db } from '@/lib/supabaseAdmin'
import { outputFormatForProject } from '@/lib/stdOutputFormat'
import { isShortsProject, normalizeShortsProduction } from '@/lib/stdShortsProduction'
import { downloadGcsObject } from '@/lib/gcsStorage'

export const dynamic = 'force-dynamic'
export const maxDuration = 60
export async function PUT(req: Request, { params }: { params: { projectId: string } }) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response
    try {
        const body = await req.json()
        const found = await db.from('std_projects').select('id,status,submitted_at,updated_at,project_payload,progress_payload')
            .eq('id',params.projectId).eq('employee_email',auth.requester.email).maybeSingle()
        if (found.error) throw found.error
        const project = found.data
        if (!project) return NextResponse.json({error:'프로젝트를 찾을 수 없습니다.'},{status:404})
        if (body.kind === 'cover' ? outputFormatForProject(project).aspect_ratio !== '9:16' : !isShortsProject(project)) return NextResponse.json({error:'쇼츠 프로젝트에서만 저장할 수 있습니다.'},{status:409})
        if (project.submitted_at || ['approved','canceled','review_requested'].includes(project.status)) return NextResponse.json({error:'프로젝트를 다시 연 뒤 변경해 주세요.'},{status:409})
        const payload = project.project_payload || {}, progress = project.progress_payload || {}
        let patch: Record<string,any>, progressPatch = progress
        if (body.kind === 'plan') {
            const previous = payload.render_settings?.shorts_production || payload.structure?.shorts_production || null
            const canonical = (value:any) => value == null ? null : normalizeShortsProduction(value)
            if (JSON.stringify(canonical(previous)) !== JSON.stringify(canonical(body.base))) return NextResponse.json({error:'쇼츠 설정이 변경되었습니다. 다시 열어 주세요.'},{status:409})
            patch = { ...payload, render_settings:{...payload.render_settings,shorts_production:normalizeShortsProduction(body.plan)} }
        } else if (body.kind === 'cover') {
            const previous = payload.shorts_cover_design || null
            if ((previous?.revision || null) !== (body.base ?? null)) return NextResponse.json({error:'커버가 변경되었습니다. 다시 열어 주세요.'},{status:409})
            const design = body.design
            if (!design || !['cover','contain'].includes(design.fit) || ![design.focus_x,design.focus_y].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1)
                || !Array.isArray(design.text_layers) || design.text_layers.length>8 || design.text_layers.some((l:any)=>typeof l.text!=='string'||l.text.length>120
                    || ![l.x,l.y].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100)
                    || typeof l.fontSize!=='number'||l.fontSize<6||l.fontSize>80||!Number.isFinite(l.fontSize))) throw new Error('커버 문구·구도를 확인해 주세요.')
            const ids = [design.background_asset_id,design.final_asset_id]
            if (ids.some(id=>typeof id!=='string'||! /^[a-f0-9-]{36}$/i.test(id)) || ids[0]===ids[1]) throw new Error('커버 배경과 최종 파일을 각각 저장해 주세요.')
            const assets = await db.from('std_project_assets').select('id,asset_type,status,mime_type,file_size,metadata').eq('project_id',project.id).in('id',ids).in('status',['uploaded','assigned'])
            if (assets.error) throw assets.error
            const files = ids.map(id=>assets.data?.find((a:any)=>a.id===id))
            if (files.some(a=>!a||a.asset_type!=='original'||!String(a.mime_type).startsWith('image/')||Number(a.file_size)>10_000_000)) throw new Error('이 프로젝트에 저장한 커버 이미지가 필요합니다.')
            const meta = files[1]!.metadata || {}
            const image = await downloadGcsObject({bucket:meta.gcs_bucket||meta.storage_bucket,objectPath:meta.gcs_path||meta.storage_path})
            const actual = await sharp(image,{limitInputPixels:30_000_000}).metadata()
            if (actual.format!=='png'||actual.width!==1080||actual.height!==1920) throw new Error('최종 커버는 실제 1080×1920 PNG여야 합니다.')
            const assetUrl=(id:string)=>`/api/std/projects/${project.id}/assets/file?assetId=${encodeURIComponent(id)}`
            const cover = {contract:'shorts-cover/v1',revision:randomUUID(),width:1080,height:1920,background_asset_id:ids[0],final_asset_id:ids[1],
                background_url:assetUrl(ids[0]),url:assetUrl(ids[1]),fit:design.fit,focus_x:design.focus_x,focus_y:design.focus_y,text_layers:design.text_layers,saved_at:new Date().toISOString()}
            patch={...payload,shorts_cover_design:cover,shorts_cover_history:[...(payload.shorts_cover_history||[]).slice(-9),...(previous?[previous]:[])]}
            progressPatch={...progress,shorts_cover_completed:true}
        } else throw new Error('지원하지 않는 저장 요청입니다.')
        let update=db.from('std_projects').update({project_payload:patch,progress_payload:progressPatch,updated_at:new Date().toISOString()})
            .eq('id',project.id).eq('employee_email',auth.requester.email).eq('status',project.status).is('submitted_at',null)
        update=project.updated_at?update.eq('updated_at',project.updated_at):update.is('updated_at',null)
        const saved=await update.select('id,updated_at').maybeSingle()
        if(saved.error)throw saved.error
        if(!saved.data)return NextResponse.json({error:'저장 중 프로젝트가 변경되었습니다. 다시 시도해 주세요.'},{status:409})
        return NextResponse.json({success:true,updated_at:saved.data.updated_at,shorts_production:patch.render_settings?.shorts_production,
            shorts_cover_design:patch.shorts_cover_design,shorts_cover_completed:progressPatch.shorts_cover_completed})
    }catch(e:any){return NextResponse.json({error:e.message||'쇼츠 저장 실패'},{status:400})}
}

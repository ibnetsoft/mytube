import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { requireStdUser } from '@/lib/stdWeb'
import { supabaseAdmin as db } from '@/lib/supabaseAdmin'
import { assetContentIdentity, projectContentIdentity } from '@/lib/stdContentIdentity'
import { REVIEW_SOURCE_SIZE_MESSAGE, validReviewSourceUpload } from '@/lib/stdWebtoonReviewUpload'
import { buildStdGcsObjectPath, createGcsSignedUploadUrl, getGcsObjectMetadata, sanitizeGcsObjectName } from '@/lib/gcsStorage'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Review originals accumulate; they never replace a scene's existing selected artwork. */
export async function POST(req: Request, { params }: { params: { projectId: string } }) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response
    try {
        const body = await req.json()
        const project = await db.from('std_projects').select('*').eq('id',params.projectId).eq('employee_email',auth.requester.email).maybeSingle()
        if (project.error) throw project.error
        if (!project.data) return NextResponse.json({ error:'프로젝트를 찾을 수 없습니다.' }, { status:404 })
        const p=project.data
        if (p.submitted_at || ['approved','canceled'].includes(p.status)) throw Error('제출 전 프로젝트에 리뷰 원본을 추가하세요.')
        if (body.action === 'init') {
            const number=Number(body.scene_number), name=sanitizeGcsObjectName(String(body.file_name||''),'original'), extension=name.split('.').at(-1)?.toLowerCase()
            const mime:Record<string,string>={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',psd:'image/vnd.adobe.photoshop'}
            const size=Number(body.file_size)
            if (!Number.isSafeInteger(number)||number<1||!extension||!mime[extension]||!validReviewSourceUpload(name,size)) throw Error(REVIEW_SOURCE_SIZE_MESSAGE)
            const scene=await db.from('std_project_scenes').select('*').eq('project_id',p.id).eq('scene_number',number).maybeSingle()
            if (scene.error) throw scene.error
            if (!scene.data) throw Error('프로젝트의 씬을 확인하세요.')
            const type=extension==='psd'?'original':'image', objectPath=buildStdGcsObjectPath({projectId:p.id,sceneNumber:number,fileName:name})
            const signed=await createGcsSignedUploadUrl({objectPath,contentType:mime[extension],expiresInMinutes:30})
            const claimId=randomUUID(), assetId=randomUUID(), identity=assetContentIdentity(p,{type,scene:scene.data})
            const claim=await db.from('std_project_assets').insert({id:claimId,project_id:p.id,scene_number:number,asset_type:'other',status:'uploaded',file_name:name,mime_type:'application/json',metadata:{
                kind:'webtoon_review_upload_claim',asset_id:assetId,asset_type:type,scene_id:scene.data.id,content_identity:identity,file_size:size,mime_type:mime[extension],gcs_bucket:signed.bucket,gcs_path:objectPath,
            }})
            if (claim.error) throw claim.error
            return NextResponse.json({claim_id:claimId,storage_upload_url:signed.signedUrl,mime_type:mime[extension]})
        }
        if (body.action !== 'complete' || !/^[a-f0-9-]{36}$/i.test(body.claim_id||'')) throw Error('원본 업로드 요청을 확인하세요.')
        const claim=await db.from('std_project_assets').select('*').eq('id',body.claim_id).eq('project_id',p.id).eq('metadata->>kind','webtoon_review_upload_claim').maybeSingle()
        if (claim.error) throw claim.error
        const c=claim.data,m=c?.metadata
        if (!m || m.content_identity?.script_sha256!==projectContentIdentity(p).script_sha256) throw Error('업로드 중 대본이 변경되었습니다. 저장한 원본을 보존하고 현재 대본으로 다시 등록하세요.')
        const stored=await getGcsObjectMetadata({bucket:m.gcs_bucket,objectPath:m.gcs_path})
        if (stored.size!==m.file_size||stored.contentType!==m.mime_type) throw Error('업로드된 원본의 실제 파일 크기와 형식을 확인하세요.')
        const asset={id:m.asset_id,project_id:p.id,scene_id:m.scene_id,scene_number:c.scene_number,asset_type:m.asset_type,file_name:c.file_name,file_size:stored.size,mime_type:stored.contentType,status:'assigned',uploaded_by:auth.requester.user.id,
            metadata:{kind:'webtoon_review_source',storage_provider:'gcs',gcs_bucket:m.gcs_bucket,gcs_path:m.gcs_path,content_identity:m.content_identity,upload_claim_id:c.id}}
        const inserted=await db.from('std_project_assets').upsert(asset,{onConflict:'id',ignoreDuplicates:true})
        if (inserted.error) throw inserted.error
        const readback=await db.from('std_project_assets').select('*').eq('id',asset.id).eq('project_id',p.id).maybeSingle()
        if (readback.error||!readback.data) throw Error('원본 등록 결과를 확인하지 못했습니다.')
        const touched=await db.from('std_projects').update({updated_at:new Date().toISOString()}).eq('id',p.id).eq('employee_email',auth.requester.email).eq('updated_at',p.updated_at).is('submitted_at',null).select('id').maybeSingle()
        if (touched.error||!touched.data) throw Error('프로젝트가 변경되었습니다. 원본은 보존했으니 새로고침 후 선택하세요.')
        return NextResponse.json({asset:readback.data})
    } catch(error) { return NextResponse.json({error:error instanceof Error?error.message:'리뷰 원본 등록 실패'},{status:409}) }
}

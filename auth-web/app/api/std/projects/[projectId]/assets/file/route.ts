import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireStdUser } from '@/lib/stdWeb'
import { assetStorageRef } from '@/lib/stdAssetStorage'
import { createGcsSignedReadUrl, downloadGcsObject, downloadGcsObjectViaSignedUrl, isGcsConfiguredAsync } from '@/lib/gcsStorage'

export const dynamic = 'force-dynamic'
export const maxDuration = 300
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function topicIdFromProjectParam(projectId: string): number | null {
    const value = String(projectId || '').trim()
    const match = value.match(/^(?:proj-)?(\d+)$/i)
    if (match) return Number(match[1])
    return null
}

async function loadStdProject(projectId: string, employeeEmail: string) {
    const topicQueueId = topicIdFromProjectParam(projectId)

    let query = supabaseAdmin.from('std_projects').select('id')
    if (UUID_RE.test(projectId)) {
        query = query.eq('id', projectId)
    } else if (topicQueueId != null && Number.isFinite(topicQueueId)) {
        query = query.eq('topic_queue_id', topicQueueId)
    } else {
        return { data: null, error: null }
    }

    if (!employeeEmail) return { data: null, error: null }
    query = query.eq('employee_email', employeeEmail)

    return await query.maybeSingle()
}

export async function GET(req: Request, { params }: { params: { projectId: string } }) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response

    const url = new URL(req.url)
    const isMediaRestoreRequest = req.headers.get('x-std-media-restore') === '1'
    const assetId = String(url.searchParams.get('assetId') || '').trim()
    const driveFileId = String(url.searchParams.get('driveFileId') || '').trim()
    if (!assetId && !driveFileId) {
        return NextResponse.json({ success: false, error: 'assetId or driveFileId is required' }, { status: 400 })
    }

    const { data: project, error: projectError } = await loadStdProject(params.projectId, auth.requester.email)
    if (projectError) return NextResponse.json({ success: false, error: (projectError as any)?.message || 'Project query failed' }, { status: 500 })
    if (!project) return NextResponse.json({ success: false, error: 'Project not found' }, { status: 404 })

    let asset: any = null
    if (assetId) {
        const { data: assetRow, error: assetError } = await supabaseAdmin
            .from('std_project_assets')
            .select('id,project_id,scene_number,asset_type,drive_file_id,file_name,mime_type,status,metadata,updated_at')
            .eq('id', assetId)
            .eq('project_id', project.id)
            .in('status', ['uploaded', 'assigned'])
            .maybeSingle()
        if (assetError) return NextResponse.json({ success: false, error: assetError.message }, { status: 500 })
        asset = assetRow
    } else {
        const { data: assetRow, error: assetError } = await supabaseAdmin
            .from('std_project_assets')
            .select('id,project_id,scene_number,asset_type,drive_file_id,file_name,mime_type,status,metadata,updated_at')
            .eq('project_id', project.id)
            .eq('drive_file_id', driveFileId)
            .in('status', ['uploaded', 'assigned'])
            .limit(1)
            .maybeSingle()
        if (assetError) return NextResponse.json({ success: false, error: assetError.message }, { status: 500 })
        asset = assetRow
    }
    // Never fall back to an unverified request file ID, including invalid assetId + driveFileId pairs.
    if (!asset) return NextResponse.json({ success: false, error: 'Asset not found' }, { status: 404 })

    if(asset.metadata?.kind==='air_motion_scene_video'&&asset.metadata.transport==='central'){
        try{await(await import('@/lib/airMotionPilotSession')).requireMotionPilotSession(req,auth.requester)}catch{return NextResponse.json({error:'native_session_required'},{status:401})}
        const m=asset.metadata
        if(m.output_verified!==true||m.sha256!==m.receipt?.mp4_sha256||m.gcs_path!==`std-projects/${project.id}/air-motion/verified/${m.receipt?.job_identity}/${m.sha256}.mp4`)return NextResponse.json({error:'invalid_native_archive'},{status:409})
        // Completed media remains readable through the existing owned GCS path,
        // including when new native submissions have been switched off.
    }else if(asset.metadata?.kind==='air_motion_scene_video'){
        const {GET}=await import('../../air-motion/route')
        const target=new URL(req.url);target.pathname=target.pathname.replace(/\/assets\/file$/,'/air-motion');target.search=''
        target.searchParams.set('action','result');target.searchParams.set('scene',String(asset.scene_number));target.searchParams.set('asset',asset.id)
        return GET(new Request(target,{headers:req.headers,signal:req.signal}),{params:{projectId:project.id}})
    }

    const etag = `"${asset.id}-${String(asset.updated_at || '').replace(/[^0-9]/g, '')}"`
    const requestedRange = req.headers.get('range')
    const urlDelivery = url.searchParams.get('delivery') === 'url'
        && (/^(audio|video|image)\//.test(asset.mime_type || '') || ['audio', 'video', 'image', 'thumbnail'].includes(asset.asset_type))
    if (!urlDelivery && !requestedRange && req.headers.get('if-none-match') === etag) {
        return new NextResponse(null, {
            status: 304,
            headers: { ETag: etag, 'Cache-Control': 'private, max-age=86400', 'Vary': 'Authorization, Cookie, x-impersonate-email' },
        })
    }

    const storage = assetStorageRef(asset.metadata)
    const gcsBucket = String(asset.metadata?.gcs_bucket || (asset.metadata?.storage_provider === 'gcs' ? asset.metadata?.storage_bucket : '') || '')
    const gcsPath = String(asset.metadata?.gcs_path || asset.metadata?.storage_path || storage.path).replace(/^\/+/, '')
    let fileBuffer: Buffer | null = null
    let source = 'supabase'
    let responseStatus = 200
    let contentRange: string | null = null
    let upstreamContentLength: string | null = null
    let upstreamContentType: string | null = null

    if (!gcsPath) {
        return NextResponse.json({ success: false, error: 'Asset does not have a storage path' }, { status: 404 })
    }
    try {
        // Owned images/audio can bypass function byte transfer too. Legacy/default readers remain available.
        const expiresInMinutes = asset.asset_type === 'video' ? 1440 : 60
        const deliveryHeaders = { 'Cache-Control': 'private, no-store', 'Vary': 'Authorization, Cookie, x-impersonate-email', 'Referrer-Policy': 'no-referrer' }
        try {
            if (urlDelivery
                && (asset.metadata?.gcs_path || asset.metadata?.storage_provider === 'gcs')
                && await isGcsConfiguredAsync()) {
                const playbackUrl = await createGcsSignedReadUrl({ bucket: gcsBucket, objectPath: gcsPath, expiresInMinutes,...(url.searchParams.get('download')==='1'?{downloadFileName:asset.file_name||'video.mp4'}:{}) })
                return NextResponse.json({ url: playbackUrl, expires_at: Date.now() + expiresInMinutes * 60000 }, { headers: deliveryHeaders })
            }
            if (urlDelivery
                && asset.metadata?.storage_provider !== 'gcs') {
                // Legacy media can use a private storage URL after the same ownership checks.
                const { data, error } = await supabaseAdmin.storage.from(storage.bucket).createSignedUrl(storage.path, expiresInMinutes * 60)
                if (error || !data?.signedUrl) throw new Error('Legacy media URL unavailable')
                return NextResponse.json({ url: data.signedUrl, expires_at: Date.now() + expiresInMinutes * 60000 }, { headers: deliveryHeaders })
            }
        } catch {
            if (req.signal.aborted) throw req.signal.reason
            // A signing outage can still use the existing authenticated primary/archive reader.
            console.warn('[STD Asset File] private URL unavailable; using authenticated reader')
        }
        // Prefer GCS for new primary recordings and older archived recordings.
        if ((asset.metadata?.gcs_path || asset.metadata?.storage_provider === 'gcs') && await isGcsConfiguredAsync()) {
            try {
                const signedUrl = await createGcsSignedReadUrl({ bucket: gcsBucket, objectPath: gcsPath, expiresInMinutes: 10 })
                const upstream = await fetch(signedUrl, {
                    headers: requestedRange ? { Range: requestedRange } : {},
                    cache: 'no-store', signal: req.signal,
                })
                if (!upstream.ok) {
                    await upstream.body?.cancel()
                    if (upstream.status === 416) return new NextResponse(null, { status: 416,
                        headers: upstream.headers.has('content-range') ? { 'Content-Range': upstream.headers.get('content-range')! } : {} })
                    throw new Error(`GCS storage HTTP ${upstream.status}`)
                }
                // Stream large clips to the browser instead of buffering a complete video in the function.
                return new NextResponse(upstream.body, {
                    status: upstream.status,
                    headers: {
                        'Content-Type': upstream.headers.get('content-type') || asset.mime_type || 'application/octet-stream',
                        'Cache-Control': 'private, max-age=86400', ETag: etag, 'Accept-Ranges': 'bytes',
                        'Vary': 'Authorization, Cookie, x-impersonate-email', 'X-STD-Media-Source': 'gcs',
                        ...(upstream.headers.get('content-length') ? { 'Content-Length': upstream.headers.get('content-length')! } : {}),
                        ...(upstream.headers.get('content-range') ? { 'Content-Range': upstream.headers.get('content-range')! } : {}),
                    },
                })
            } catch (error) {
                if (asset.metadata?.storage_provider === 'gcs' && !asset.metadata?.supabase_path) throw error
                console.warn('[STD Asset File] GCS unavailable; reading legacy Supabase copy')
            }
        }
        if (asset.metadata?.storage_provider !== 'gcs' || asset.metadata?.supabase_path) {
            // Server-authenticated stream avoids expiring intermediate signed URLs.
            // Project/asset ownership has already been checked above.
            const objectPath = [storage.bucket, ...storage.path.split('/')].map(encodeURIComponent).join('/')
            const upstream = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/authenticated/${objectPath}`, {
                headers: {
                    apikey: process.env.SUPABASE_SERVICE_ROLE_KEY!,
                    Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY!}`,
                    ...(requestedRange ? { Range: requestedRange } : {}),
                }, cache: 'no-store', signal: req.signal,
            })
            if (upstream.status === 416) return new NextResponse(null, { status: 416,
                headers: upstream.headers.has('content-range') ? { 'Content-Range': upstream.headers.get('content-range')! } : {} })
            if (!upstream.ok) {
                const failure = await upstream.json().catch(() => ({}))
                const missing = upstream.status === 404 || failure.code === 'NoSuchKey'
                    || failure.error === 'not_found' || /^(?:Object not found|The resource was not found)$/i.test(failure.message || '')
                if (!missing) return NextResponse.json({ success: false, error: `Supabase storage HTTP ${upstream.status}` }, { status: 502 })
            }
                if (upstream.ok) {
                    return new NextResponse(upstream.body, {
                        status: upstream.status,
                        headers: {
                            'Content-Type': upstream.headers.get('content-type') || asset.mime_type || 'application/octet-stream',
                            'Cache-Control': 'private, max-age=86400', ETag: etag, 'Accept-Ranges': 'bytes',
                            'Vary': 'Authorization, Cookie, x-impersonate-email', 'X-STD-Media-Source': 'supabase',
                            ...(upstream.headers.get('content-length') ? { 'Content-Length': upstream.headers.get('content-length')! } : {}),
                            ...(upstream.headers.get('content-range') ? { 'Content-Range': upstream.headers.get('content-range')! } : {}),
                        },
                    })
                }
                if (!upstream.bodyUsed) await upstream.body?.cancel()
        }
        source = 'gcs'
        if (!(await isGcsConfiguredAsync())) return NextResponse.json({ success: false, error: 'GCS storage is not configured' }, { status: 503 })
        if (requestedRange && (/^(audio|video)\//.test(asset.mime_type || '') || ['video', 'audio'].includes(String(asset.asset_type || '').toLowerCase()))) {
            const chunk = await downloadGcsObjectViaSignedUrl({
                bucket: gcsBucket,
                objectPath: gcsPath,
                range: requestedRange,
            })
            fileBuffer = chunk.buffer
            responseStatus = chunk.status === 206 ? 206 : 200
            contentRange = chunk.contentRange
            upstreamContentLength = chunk.contentLength
            upstreamContentType = chunk.contentType
        } else {
            fileBuffer = await downloadGcsObject({ bucket: gcsBucket, objectPath: gcsPath })
        }
    } catch (error: any) {
        console.warn('[STD Asset File] storage download failed:', source, error?.message)
        if (isMediaRestoreRequest) {
            return new NextResponse(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
        }
        return NextResponse.json({
            success: false,
            error: 'Asset file could not be loaded from storage',
            detail: error?.message || 'gcs_download_failed',
        }, { status: 404 })
    }

    return new NextResponse(new Uint8Array(fileBuffer), {
        status: responseStatus,
        headers: {
            'Content-Type': upstreamContentType || asset?.mime_type || 'application/octet-stream',
            'Content-Length': upstreamContentLength || String(fileBuffer.length),
            'Cache-Control': 'private, max-age=86400',
            ETag: etag,
            'Accept-Ranges': 'bytes',
            ...(contentRange ? { 'Content-Range': contentRange } : {}),
            'Vary': 'Authorization, Cookie, x-impersonate-email',
            'Content-Disposition': `inline; filename="${encodeURIComponent(asset?.file_name || 'std_asset')}"`,
            'X-STD-Media-Source': source,
        },
    })
}

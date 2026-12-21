import { shoppingMotionManifest, shoppingMotionPolicy } from './shoppingMotionPreservation'
import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { requireStdUser } from '@/lib/stdWeb'
import { supabaseAdmin as db } from '@/lib/supabaseAdmin'
import { scenePanelSource } from '@/lib/stdScenePanelSource'
import { storageSourceForAsset } from '@/lib/stdSceneMedia'
import { downloadGcsObjectViaSignedUrl, getGcsObjectMetadata } from '@/lib/gcsStorage'
import { assetContentIdentity } from '@/lib/stdContentIdentity'
import { canEditWuxiaClip, wuxiaClipStates } from '@/lib/stdWuxiaClips'
import { isWuxiaMovingtoon } from '@/lib/stdWuxiaPresentation'
import { sceneVideoSourceProject, withSceneVideoSourceReviews } from '@/lib/stdSceneVideoSource'
import {isFlowAllScenes} from './stdFlowAllScenes'
import {productVisualPlan,productVideoForScene} from './shoppingProductVisuals'

const kind = 'scene_video_prompt'
const mime = 'application/vnd.air.scene-video-prompt+json'
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const noStore = { 'Cache-Control': 'private, no-store' }
const reply = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: noStore })
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const fields = 'id,created_at,updated_at,scene_number,metadata'
export const legacyGenerationMime = 'application/vnd.air.scene-video-generation+json'
// An old Gemini worker must never claim a new Flow request.
export const generationMime = 'application/vnd.air.scene-video-generation-flow+json'
// Legacy Flow consumers enforce landscape input. Keep apparel requests invisible
// to those consumers rather than allowing a racing worker to reject portrait jobs.
export const shoppingGenerationMime = 'application/vnd.air.shopping-scene-video-generation-flow+json'
export const sourceVideoGenerationMime='application/vnd.air.shopping-source-video-edit+json'
export const generationMimes = [generationMime, shoppingGenerationMime, sourceVideoGenerationMime, legacyGenerationMime]
export const generationMimeFor = (project:any) => productVisualPlan(project)?.strategy==='original_video_first'?sourceVideoGenerationMime:productVisualPlan(project)||shoppingMotionPolicy(project)?.prepare_from_current_source === true ? shoppingGenerationMime : generationMime

async function access(req: Request, id: string, number: number) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return { response: auth.response }
    if (!uuid.test(id) || !Number.isSafeInteger(number) || number < 1) return { response: reply({ error: '프로젝트와 씬을 확인하세요.' }, 400) }
    const project = await db.from('std_projects').select('id,status,employee_email').eq('id', id).eq('employee_email', auth.requester.email).maybeSingle()
    if (project.error) throw Error('프로젝트를 읽지 못했습니다.')
    if (!project.data || ['canceled', 'cancelled'].includes(project.data.status)) return { response: reply({ error: '프로젝트를 찾을 수 없습니다.' }, 404) }
    const scene = await db.from('std_project_scenes').select('id,scene_number,scene_title,scene_text,video_prompt,updated_at,metadata').eq('project_id', id).eq('scene_number', number).maybeSingle()
    if (scene.error) throw Error('씬을 읽지 못했습니다.')
    if (!scene.data) return { response: reply({ error: '씬을 찾을 수 없습니다.' }, 404) }
    return { project: project.data, scene: scene.data, owner: auth.requester.email, userId: auth.requester.user.id }
}
const jobs = (project: string, scene: number, type = mime) => db.from('std_project_assets').select(fields).eq('project_id', project).eq('scene_number', scene)
    .eq('mime_type', type).in('status', ['uploaded', 'assigned'])

export function visibleVideoRequest(job: any, scene: any) {
    if (!job) return null
    const meta = job.metadata
    const stale = meta.input.scene_revision !== scene.updated_at
    return { id: job.id, batch_id: meta.batch_id || null, scene_number: job.scene_number, state: meta.state === 'cancelled' ? 'cancelled' : stale ? 'stale' : meta.state, phase: meta.phase || '', created_at: job.created_at,
        instructions: meta.input.instructions, source_url: meta.input.display_source_url,
        duration: meta.input.duration, aspect: meta.input.aspect, camera: meta.input.camera,
        result: !stale && meta.state === 'ready' ? meta.result : null,
        validation: !stale && meta.state === 'failed' ? meta.validation || null : null,
        error: stale ? '씬 내용이 변경되었습니다. 현재 씬에서 다시 요청하세요.' : meta.error || '',
        heartbeat_at: meta.heartbeat_at || null, clip_id: !stale && meta.state === 'ready' ? meta.clip_id || null : null,
        provider:meta.input.provider || 'gemini', quality_notes:meta.output_review?.notes || [],
        completed_at: meta.completed_at || null }
}
const visible = visibleVideoRequest

export async function readVideoReferenceAssets(req:Request,projectId:string){
    try{
        const ctx=await access(req,projectId,Number(new URL(req.url).searchParams.get('scene')))
        if(ctx.response)return ctx.response
        const result=await db.from('std_project_assets').select('id,file_name,scene_number,metadata').eq('project_id',projectId).eq('asset_type','image').in('status',['uploaded','assigned']).order('created_at',{ascending:false}).limit(250)
        if(result.error)throw result.error
        return reply({references:(result.data||[]).filter((a:any)=>storageSourceForAsset(a)&&/^[a-f0-9]{64}$/.test(a.metadata?.sha256||'')&&!a.metadata?.wuxia_anatomy_check?.excluded&&!a.metadata?.excluded)
            .map((a:any)=>({id:a.id,label:String(a.file_name||`Scene ${a.scene_number}`).slice(0,160)}))})
    }catch{return reply({error:'참고 이미지 목록을 읽지 못했습니다.'},503)}
}

export async function readPromptRequest(req: Request, { params }: { params: { projectId: string } }) {
    try {
        const number = Number(new URL(req.url).searchParams.get('scene'))
        const ctx = await access(req, params.projectId, number)
        if (ctx.response) return ctx.response
        const result = await jobs(params.projectId, number).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(1)
        if (result.error) throw Error('작성 요청 상태를 읽지 못했습니다.')
        return reply({ job: visible(result.data?.[0], ctx.scene) })
    } catch { return reply({ error: '작성 요청 상태를 불러오지 못했습니다. 다시 확인해 주세요.' }, 503) }
}

function matchesDisplay(raw: unknown, image: any, ref: any, projectId: string, origin: string) {
    if (typeof raw !== 'string' || raw.length > 4000) return false
    try {
        const url = new URL(raw, origin)
        if (url.origin === origin && url.pathname === `/api/std/projects/${projectId}/assets/file`) return url.searchParams.get('assetId') === image.id
        if (url.origin === origin && url.pathname === '/api/std/assets/gcs-file') return url.searchParams.get('bucket') === ref.gcsBucket && url.searchParams.get('path') === ref.gcsPath
        return url.protocol === 'https:' && url.hostname === 'storage.googleapis.com'
            && decodeURIComponent(url.pathname) === `/${ref.gcsBucket}/${ref.gcsPath}`
    } catch { return false }
}

export async function submitPromptRequest(req: Request, { params }: { params: { projectId: string } }, generate = false,
    prepared?: { context: any; project: any; assets: any[]; batchId: string; productionRun?: any }) {
    const kind = generate ? 'scene_video_generation' : 'scene_video_prompt'
    let mime = generate ? generationMime : 'application/vnd.air.scene-video-prompt+json'
    try {
        const body = await req.json(), number = Number(body.scene_number)
        const checkedAccess=async()=>{
            if(!prepared?.productionRun)return access(req,params.projectId,number)
            const run=prepared.productionRun
            const current=await db.from('std_ai_chat_production_runs').select('id').eq('id',run.id).eq('owner_email',run.owner_email).eq('project_id',params.projectId).eq('lease_token',run.lease_token).eq('state','running').eq('stage','postproduction').eq('cancel_requested',false).maybeSingle()
            const project=await db.from('std_projects').select('id,status,employee_email,user_id').eq('id',params.projectId).eq('employee_email',run.owner_email).maybeSingle()
            const scene=await db.from('std_project_scenes').select('*').eq('project_id',params.projectId).eq('scene_number',number).maybeSingle()
            if(current.error||project.error||scene.error)throw Error('Flow 실행 권한 확인 실패')
            if(!current.data||!project.data||!scene.data||!canEditWuxiaClip(project.data.status,false))return {response:reply({error:'전체 제작 실행 권한이나 씬 상태가 변경되었습니다.'},409)}
            return {project:project.data,scene:scene.data,owner:run.owner_email,userId:project.data.user_id,response:undefined}
        }
        const ctx = prepared?.productionRun ? await checkedAccess() : prepared?.context || await checkedAccess()
        if (ctx.response) return ctx.response
        const existing = typeof body.existing_prompt === 'string' ? body.existing_prompt.trim() : ''
        const instructions = (typeof body.instructions === 'string' ? body.instructions.trim() : '')
            || (generate && existing ? '입력한 영상 프롬프트의 동작과 요청을 현재 원화에 맞춰 작성해 주세요.' : '')
        if (!instructions || instructions.length > 1200 || existing.length > 6000 || ![5, 8, 10].includes(body.duration)
            || !['16:9', '9:16', '1:1'].includes(body.aspect) || !['fixed', 'follow'].includes(body.camera)
            || (body.retry_of != null && !uuid.test(body.retry_of))) return reply({ error: '원하는 동작과 영상 설정을 확인하세요.' }, 400)
        if(generate && ![5,8].includes(body.duration))return reply({error:'Flow 영상은 5초 또는 8초로 요청해 주세요.'},422)
        const referenceIds=body.reference_asset_ids ?? ctx.scene.metadata?.video_reference_asset_ids ?? []
        if(!Array.isArray(referenceIds)||referenceIds.length>2||new Set(referenceIds).size!==referenceIds.length||referenceIds.some((id:unknown)=>typeof id!=='string'||!uuid.test(id)))return reply({error:'참고 이미지는 이 프로젝트의 이미지에서 최대2개를 선택하세요.'},400)
        // Resolve just this known project/cut once; never expand its payload per subtitle.
        const project = prepared ? { data: prepared.project, error: null } : await db.rpc('std_scene_ae_project', { p_project_id: params.projectId, p_owner: ctx.owner, p_numbers: [number] })
        const assets = prepared ? { data: prepared.assets, error: null } : await db.from('std_project_assets').select('id,project_id,scene_number,asset_type,status,created_at,metadata')
            .eq('project_id', params.projectId).eq('scene_number', number).or('asset_type.eq.image,mime_type.eq.application/vnd.air.scene-video-source-review+json').in('status', ['uploaded', 'assigned'])
            .order('created_at', { ascending: false }).limit(100)
        if (project.error || assets.error) throw Error('원화 조회 실패')
        project.data=sceneVideoSourceProject(withSceneVideoSourceReviews(project.data,assets.data || []),ctx.scene)
        if(generate)mime=generationMimeFor(project.data)
        if (generate && !canEditWuxiaClip(project.data.status, false)) return reply({error:'편집 가능한 프로젝트에서 영상을 요청하세요.'},409)
        const source = project.data && scenePanelSource(project.data, ctx.scene, assets.data || [])
        const ref = source && storageSourceForAsset(source.image)
        if (!source || !ref || !matchesDisplay(body.image_url, source.image, ref, params.projectId, new URL(req.url).origin)) return reply({ error: '표시 중인 원화와 현재 씬 원본을 확인한 뒤 다시 요청하세요.' }, 409)
        const object = await getGcsObjectMetadata({ bucket: ref.gcsBucket, objectPath: ref.gcsPath })
        if (!object.size || object.size > 12 * 1024 * 1024 || !object.contentType.startsWith('image/')) return reply({ error: '12MB 이하의 원화를 준비하세요.' }, 422)
        const expected = source.image.metadata?.sha256 || source.image.metadata?.reviewed_source_sha256
        let sha256:string
        if(prepared&&/^[a-f0-9]{64}$/.test(expected||'')){
            // Freeze the reviewed source hash without downloading every selected
            // image into this HTTP request. The worker verifies actual bytes
            // against it before prompt writing; registration checks again.
            sha256=expected
        }else{
            const file = await downloadGcsObjectViaSignedUrl({ bucket: ref.gcsBucket, objectPath: ref.gcsPath })
            if (file.buffer.length > 12 * 1024 * 1024) return reply({ error: '원화 크기를 확인하세요.' }, 422)
            sha256 = createHash('sha256').update(file.buffer).digest('hex')
            if (expected && expected !== sha256) return reply({ error: '현재 원화 파일의 해시가 달라 요청을 접수하지 않았습니다.' }, 409)
        }
        const state = generate && wuxiaClipStates(project.data, number).find(s => s.sha256 === sha256)
        if (generate && isWuxiaMovingtoon(project.data) && !state) return reply({error:'현재 원화에 연결할 상태 컷을 확인하세요.'},409)
        if (state && body.aspect!=='16:9') return reply({error:'현재 무협 상태 컷의 영상은 16:9로 생성해 주세요.'},422)
        const references:any[]=[]
        if(generate && referenceIds.length){
            const selected=await db.from('std_project_assets').select('id,project_id,asset_type,status,file_name,metadata').eq('project_id',params.projectId).in('id',referenceIds).eq('asset_type','image').in('status',['uploaded','assigned'])
            if(selected.error || selected.data?.length!==referenceIds.length)return reply({error:'현재 프로젝트의 참고 이미지 파일을 확인하세요.'},409)
            for(const id of referenceIds){const image=selected.data.find((a:any)=>a.id===id)
                if(!image)return reply({error:'참고 이미지가 변경되었습니다.'},409)
                const reference=storageSourceForAsset(image),sha=image.metadata?.sha256
                if(!reference||!/^[a-f0-9]{64}$/.test(sha||'')||image.metadata?.wuxia_anatomy_check?.excluded||image.metadata?.excluded)return reply({error:'참고 이미지의 저장 위치와 해시를 확인하세요.'},422)
                references.push({id,bucket:reference.gcsBucket,path:reference.gcsPath,sha256:sha,title:String(image.file_name||'Reference').slice(0,160)})}
        }
        const productVideo=generate?productVideoForScene(project.data,number):null
        const input = { scene_revision: ctx.scene.updated_at, display_source_url: body.image_url, instructions, existing_prompt: existing,
            duration: body.duration, aspect: body.aspect, camera: body.camera, title: ctx.scene.scene_title || '',
            scene_text: String(ctx.scene.scene_text || '').slice(0, 8000),
            source: { id: source.image.id, bucket: ref.gcsBucket, path: ref.gcsPath, sha256 },
            ...(shoppingMotionPolicy(project.data) ? {shopping_motion_policy:shoppingMotionPolicy(project.data),
                shopping_motion_preservation:shoppingMotionManifest(project.data,source.image,instructions,existing)} : {}),
            ...(productVideo?{shopping_product_motion:{...productVideo,source:undefined,source_image_sha256:sha256}}:{}),
            ...(generate ? { provider:productVideo?.engine||'flow',references,
                ...([shoppingGenerationMime,sourceVideoGenerationMime].includes(mime)?{execution_scope:productVideo?'shopping_product/v1':'shopping_apparel/v1'}:{}),
                ...(prepared?.productionRun&&isFlowAllScenes(prepared.productionRun.plan?.settings)?{execution_contract:'flow_chrome_python/v1'}:{}),
                quality_policy:'anatomy_identity_required_quality_notes_allowed/v1',content_identity: assetContentIdentity(project.data, {type:'video',scene:ctx.scene}),
                state_asset_id: state?.asset_id || null, scene_duration: Number.isFinite(body.scene_seconds)&&body.scene_seconds>0&&body.scene_seconds<3600
                    ? body.scene_seconds*(state?Number(state.end??1)-Number(state.start||0):1) : state?.preview_duration_seconds || null } : {}) }
        const fingerprint = hash([params.projectId, number, input, body.retry_of || null])
        const id = `${fingerprint.slice(0, 8)}-${fingerprint.slice(8, 12)}-5${fingerprint.slice(13, 16)}-a${fingerprint.slice(17, 20)}-${fingerprint.slice(20, 32)}`
        const previous = await jobs(params.projectId, number, mime).eq('id', id).maybeSingle()
        if (previous.error) throw previous.error
        if (previous.data) return reply({ job: visible(previous.data, ctx.scene) })
        if(generate){
            const active=await jobs(params.projectId,number,mime).in('metadata->>state',['queued','processing']).order('created_at',{ascending:false}).limit(1)
            if(active.error)throw Error('진행 중인 영상 작업을 읽지 못했습니다.')
            if(active.data?.[0])return reply({job:visible(active.data[0],ctx.scene)})
        }
        if (body.retry_of) {
            const retry = await jobs(params.projectId, number, mime).eq('id', body.retry_of).maybeSingle()
            if (retry.error || !retry.data || !['failed', 'stale'].includes(visible(retry.data, ctx.scene)?.state || '')) return reply({ error: '다시 요청할 작업을 확인하세요.' }, 409)
        }
        const fresh = await checkedAccess()
        if (fresh.response) return fresh.response
        if (fresh.scene.updated_at !== ctx.scene.updated_at) return reply({ error: '씬 내용이 변경되었습니다. 현재 씬에서 다시 요청하세요.' }, 409)
        const added = await db.from('std_project_assets').insert({ id, project_id: params.projectId, scene_number: number, asset_type: 'other',
            status: 'uploaded', mime_type: mime, file_name: `scene-video-prompt-${number}-${fingerprint.slice(0, 12)}.json`,
            metadata: { kind, state: 'queued', input, fingerprint, requested_by: ctx.userId, owner_email: ctx.owner,
                ...(prepared ? {batch_id:prepared.batchId} : {}),...(prepared?.productionRun?{production_run_id:prepared.productionRun.id}:{}) } }).select(fields).single()
        if (added.error) {
            if (added.error.code !== '23505') throw added.error
            const recovered = await jobs(params.projectId, number, mime).eq('id', id).maybeSingle()
            if (recovered.error || !recovered.data) throw Error('요청 확인 실패')
            return reply({ job: visible(recovered.data, ctx.scene) })
        }
        return reply({ job: visible(added.data, ctx.scene) }, 202)
    } catch { return reply({ error: '프롬프트 작성 요청을 확인하지 못했습니다. 상태를 다시 확인한 뒤 요청하세요.' }, 503) }
}

export async function readGenerationRequests(req: Request, projectId: string) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response
    if (!uuid.test(projectId)) return reply({error:'프로젝트를 확인하세요.'},400)
    const project = await db.from('std_projects').select('id').eq('id',projectId).eq('employee_email',auth.requester.email).maybeSingle()
    if (project.error) return reply({error:'영상 작업 상태를 읽지 못했습니다.'},503)
    if (!project.data) return reply({error:'프로젝트를 찾을 수 없습니다.'},404)
    const [requests,scenes,batches] = await Promise.all([
        db.from('std_project_assets').select(fields).eq('project_id',projectId).in('mime_type',generationMimes)
            .in('status',['uploaded','assigned']).order('created_at',{ascending:false}).limit(100),
        db.from('std_project_scenes').select('scene_number,updated_at').eq('project_id',projectId).limit(2000),
        db.from('std_project_assets').select('id,created_at,metadata').eq('project_id',projectId)
            .eq('mime_type','application/vnd.air.scene-video-batch+json').order('created_at',{ascending:false}).limit(5),
    ])
    if(requests.error||scenes.error||batches.error)return reply({error:'영상 작업 상태를 읽지 못했습니다.'},503)
    const batchJobs=[...new Set<string>((batches.data||[]).flatMap((b:any)=>(b.metadata.results||[]).map((r:any)=>r.job_id).filter(Boolean)))]
    const linked=batchJobs.length ? await db.from('std_project_assets').select(fields).eq('project_id',projectId).in('mime_type',generationMimes).in('id',batchJobs).limit(250) : {data:[],error:null}
    if(linked.error)return reply({error:'영상 작업 상태를 읽지 못했습니다.'},503)
    const revisions=new Map((scenes.data||[]).map((s:any)=>[s.scene_number,s]))
    const all=new Map([...(requests.data||[]),...(linked.data||[])].map((job:any)=>[job.id,job]))
    return reply({jobs:[...all.values()].map((job:any)=>visible(job,revisions.get(job.scene_number)||{})),
        batches:(batches.data||[]).filter((b:any)=>b.metadata?.kind==='scene_video_batch').map((b:any)=>({id:b.id,created_at:b.created_at,...b.metadata.public}))})
}

export async function cancelGenerationRequest(req:Request,projectId:string){
    try{
        const body=await req.json()
        if(!uuid.test(body.job_id||''))return reply({error:'영상 작업을 확인하세요.'},400)
        const auth=await requireStdUser(req);if(!auth.ok)return auth.response
        const project=await db.from('std_projects').select('id').eq('id',projectId).eq('employee_email',auth.requester.email).maybeSingle()
        if(project.error)throw project.error
        if(!project.data)return reply({error:'프로젝트를 찾을 수 없습니다.'},404)
        const found=await db.from('std_project_assets').select('id,metadata,updated_at').eq('project_id',projectId).eq('id',body.job_id).in('mime_type',generationMimes).maybeSingle()
        if(found.error)throw found.error
        const job=found.data
        if(!job)return reply({error:'영상 작업을 찾을 수 없습니다.'},404)
        if(job.metadata.state==='cancelled')return reply({success:true})
        if(!['queued','processing'].includes(job.metadata.state))return reply({error:'이미 끝난 영상 작업입니다.'},409)
        const saved=await db.from('std_project_assets').update({status:'assigned',updated_at:new Date().toISOString(),metadata:{...job.metadata,state:'cancelled',phase:'cancelled',worker_token:null,cancelled_at:new Date().toISOString()}})
            .eq('id',job.id).eq('project_id',projectId).eq('updated_at',job.updated_at).select('id')
        if(saved.error)throw saved.error
        if(!saved.data?.length)return reply({error:'작업 상태가 변경됐습니다. 다시 확인해 주세요.'},409)
        return reply({success:true})
    }catch{return reply({error:'취소 상태를 저장하지 못했습니다. 다시 확인해 주세요.'},503)}
}

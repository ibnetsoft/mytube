import { NextResponse } from 'next/server'
import { requireStdUser } from '@/lib/stdWeb'
import { supabaseAdmin as db } from '@/lib/supabaseAdmin'
import { sceneAeEditingEnabled } from '@/lib/stdSceneAeEditing'
import { parseStdPanelComposition } from '@/lib/stdPanelComposition'
import { panelSourceMatches, scenePanelSource } from '@/lib/stdScenePanelSource'
import { assertPanelCaptionGlyphs } from '@/lib/stdBrushGlyphsServer'

export const dynamic = 'force-dynamic'
type Context = {params:{projectId:string}}
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const reply = (data: any,status=200) => NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
class PanelError extends Error {
    constructor(message: string, readonly status: number) { super(message) }
}

async function load(id: string, owner: string, n: number, resolveImage: boolean) {
    if (!uuid.test(id) || !Number.isSafeInteger(n) || n<1) throw new PanelError('씬 번호를 확인해 주세요.',400)
    // Reuse the bounded per-cut authoring projection; full projects can be tens of MB.
    const {data:project,error} = await db.rpc('std_scene_ae_project',{p_project_id:id,p_owner:owner,p_numbers:[n]})
    if (error) throw new PanelError('프로젝트를 읽지 못했습니다.',503)
    if (!project || ['canceled','cancelled'].includes(project.status)) throw new PanelError('프로젝트를 찾을 수 없습니다.',404)
    if (!sceneAeEditingEnabled(project)) throw new PanelError('프로젝트에서 씬별 AE 편집을 켜 주세요.',409)
    const {data:scene,error:sceneError} = await db.from('std_project_scenes').select('id,scene_number,metadata,updated_at').eq('project_id',id).eq('scene_number',n).maybeSingle()
    if (sceneError) throw new PanelError('씬을 읽지 못했습니다.',503)
    if (!scene) throw new PanelError('씬을 찾을 수 없습니다.',404)
    let source: ReturnType<typeof scenePanelSource> = null
    if (resolveImage) {
        const assets = await db.from('std_project_assets').select('id,project_id,scene_id,scene_number,asset_type,status,metadata,created_at')
            .eq('project_id',id).eq('scene_number',n).or('asset_type.eq.image,mime_type.eq.application/vnd.air.scene-video-source-review+json').in('status',['uploaded','assigned'])
            .order('created_at',{ascending:false}).order('id',{ascending:false})
        if (assets.error) throw new PanelError('원화를 읽지 못했습니다.',503)
        // A formerly selected state can become excluded. Expose the saved revision so the
        // operator can still clear it, without displaying ineligible artwork.
        try {source = scenePanelSource(project,scene,assets.data || [])}
        catch {source = null}
    }
    return {project,scene,source}
}

export async function GET(req: Request,{params}:Context) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response
    try {
        const n=Number(new URL(req.url).searchParams.get('scene'))
        const {project,scene,source} = await load(params.projectId,auth.requester.email,n,true)
        const cut = project.project_payload?.structure?.scenes?.find((item: any) => Number(item.scene_number ?? item.scene_order) === n)
        const m=scene.metadata || {}
        const stale=Boolean(m.scene_panel_composition && !panelSourceMatches(m,source))
        return reply({composition:stale ? null : m.scene_panel_composition ?? null,revision:m.panel_composition_revision ?? null,
            source_asset_id:source?.image.id ?? null,source_fingerprint:source?.fingerprint ?? null,image_url:source?.url ?? null,stale_source:stale,
            source_review_required: !source && Boolean(cut?.image_url || cut?.metadata?.cowork_image_asset || cut?.gcs_path)})
    } catch(e) {return reply({error:e instanceof Error ? e.message : '패널 설정을 읽지 못했습니다.'},e instanceof PanelError ? e.status : 400)}
}

export async function PUT(req: Request,{params}:Context) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response
    try {
        const body=await req.json()
        if (!(body.base===null || typeof body.base==='string' && uuid.test(body.base))) throw new PanelError('편집 기준을 다시 불러와 주세요.',400)
        const plan=body.composition===null ? null : parseStdPanelComposition(body.composition)
        const {scene,source,project} = await load(params.projectId,auth.requester.email,body.scene,Boolean(plan))
        if (plan?.caption) await assertPanelCaptionGlyphs(plan.caption)
        if (plan && (!source || source.image.id!==body.source_asset_id || source.fingerprint!==body.source_fingerprint)) {
            throw new PanelError('원화가 변경되었습니다. 현재 원화를 다시 열어 주세요.',409)
        }
        const result=await db.rpc('std_save_scene_panels',{p_project_id:project.id,p_owner:auth.requester.email,p_scene:body.scene,
            p_base:body.base,p_project_at:project.updated_at,p_scene_at:scene.updated_at,p_plan:plan,p_source_id:source?.image.id ?? null,p_fingerprint:source?.fingerprint ?? null})
        if(result.error || !result.data) throw new PanelError('패널 설정을 저장하지 못했습니다.',503)
        const data=result.data
        if(data.error==='stale')throw new PanelError('씬 또는 패널 설정이 변경되었습니다. 현재 씬을 다시 열어 주세요.',409)
        if(data.error==='locked')throw new PanelError('현재 프로젝트 상태에서는 씬을 변경할 수 없습니다.',409)
        if(data.error==='missing')throw new PanelError('편집할 씬을 찾을 수 없습니다.',404)
        if(!data.success)throw new PanelError('패널 설정을 확인해 주세요.',400)
        return reply({composition:plan,revision:data.revision,source_asset_id:source?.image.id ?? null,source_fingerprint:source?.fingerprint ?? null,updated_at:data.updated_at})
    } catch(e) {return reply({error:e instanceof Error ? e.message : '패널 설정을 저장하지 못했습니다.'},e instanceof PanelError ? e.status : 400)}
}

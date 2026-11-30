import { NextResponse } from 'next/server'
import { supabaseAdmin } from './supabaseAdmin'
import { syncStdProjectToLegacy } from './stdLegacySync'

/** Commit the new source, its scene links and the replaced version together. */
export async function registerSceneEditorUpload(project: { id: string; updated_at: string }, owner: string, asset: {
    scene_number: number; asset_type: string; file_name: string; file_size: number; mime_type: string
    uploaded_by: string | null; metadata: Record<string, unknown>
}) {
    const { data, error } = await supabaseAdmin.rpc('std_register_scene_editor_upload', {
        p_project_id: project.id, p_owner: owner, p_expected_updated_at: project.updated_at, p_asset: asset,
    })
    if (error || !data) return NextResponse.json({ success: false, error: '씬 소스를 등록하지 못했습니다. 다시 시도해 주세요.' }, {status: 503})
    if (!data.success) {
        const message = data.error === 'stale' ? '업로드 중 씬이나 프로젝트가 변경되었습니다. 새로고침한 뒤 다시 시도해 주세요.'
            : '현재 씬에 이 파일을 연결할 수 없습니다.'
        return NextResponse.json({ success: false, error: message }, {status: data.error === 'not_found' ? 404 : 409})
    }
    if (!data.replayed) {
        try { await syncStdProjectToLegacy(project.id) }
        catch (error) { console.error('[STD scene editor upload] legacy sync failed', error instanceof Error ? error.message : '') }
    }
    return NextResponse.json({ success: true, asset: data.asset, postprocess_warning: null })
}

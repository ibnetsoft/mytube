export const PRODUCTION_ARCHIVE = 'scene_production_archive/v1'
export type ProductionArchiveRef = { contract: string; asset_id: string; sha256: string; scene_count: number; recorded_at: string; bundle_asset_id?: string }
export type ProductionSceneRecord = {
    number: number; title: string; cut_id?: string; purpose?: string;
    final_clock: { start: number; end: number; duration: number; frames: number; fps: number };
    source: { clip_asset_id: string; clip_sha256: string; file_name: string; image_sha256?: string };
    applied_effects: string[]; directing: Record<string, unknown>; prompts: Record<string, string>;
    transitions: Record<string, unknown>; dialogue: Record<string, unknown>[];
    sound_current: ArchiveSound[]; sound_history: ArchiveSound[]; sound_direction_history: unknown;
    ae_history: unknown[]; clip_history: unknown[]; original_records: {source: string; scope: string; data: unknown}[];
    original_scene_record: unknown; current_structure_scene: unknown;
    links?: {label:string;url:string}[];
}
export type ArchiveSound = { name?: string; key?: string; status?: string; prompt?: string; model?: string; provider?: string; asset_id?: string; sha256?: string; parameters?: unknown; cue?: unknown; placement?: unknown; sound_key?: string }
export type ProductionArchive = {
    contract: string; project_id: string; title: string; recorded_at: string; captured_at: string;
    final_render: {version: number; asset_id: string; duration_seconds: number; fps: number; quality_notes: string};
    scenes: ProductionSceneRecord[]; sound_library: ArchiveSound[];
    documents: {name: string; content: string}[]; files: {name: string; bytes: number}[];
    project_delivery_records: unknown;
    links?: {label:string;url:string}[];
}
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
export function productionArchiveRef(project: any): ProductionArchiveRef | null {
    const r = project?.project_payload?.scene_production_archive
    return r?.contract === PRODUCTION_ARCHIVE && uuid(r.asset_id) && /^[a-f0-9]{64}$/.test(r.sha256)
        && Number.isInteger(r.scene_count) && r.scene_count > 0 && r.scene_count <= 500 ? r : null
}
export function productionAssetUrl(projectId: string, assetId?: string): string | null {
    return uuid(projectId) && uuid(assetId) ? `/api/std/projects/${projectId}/assets/file?assetId=${assetId}` : null
}
export function productionAttachmentUrl(value: unknown): string | null {
    if (typeof value !== 'string') return null
    try {
        const u = new URL(value, 'https://archive.invalid')
        return u.origin === 'https://archive.invalid' && u.pathname === '/api/std/assets/gcs-file'
            && /^[a-z0-9._-]{3,100}$/.test(u.searchParams.get('bucket')||'') && Boolean(u.searchParams.get('path'))
            && !u.searchParams.get('path')!.split('/').includes('..') ? u.pathname+u.search : null
    } catch { return null }
}
export function validProductionArchive(value: any, projectId: string): value is ProductionArchive {
    return value?.contract === PRODUCTION_ARCHIVE && value.project_id === projectId
        && Array.isArray(value.scenes) && value.scenes.length > 0 && value.scenes.length <= 500
        && new Set(value.scenes.map((s: any) => s.number)).size === value.scenes.length
        && value.scenes.every((s: any) => Number.isInteger(s.number) && s.number > 0 && s.final_clock
            && Number.isFinite(s.final_clock.start) && Number.isFinite(s.final_clock.end)
            && s.final_clock.end > s.final_clock.start && s.source && Array.isArray(s.sound_current) && Array.isArray(s.sound_history))
        && Array.isArray(value.documents) && Array.isArray(value.sound_library) && Array.isArray(value.files)
        && value.final_render && Number.isInteger(value.final_render.version) && Number.isFinite(value.final_render.duration_seconds)
        && value.scenes.every((s: any) => Array.isArray(s.applied_effects) && Array.isArray(s.original_records)
            && Array.isArray(s.dialogue) && s.directing && s.transitions && s.prompts)
}
/** History stays readable after a new edit, but is never labelled as the new current source. */
export function productionRecordIsCurrent(record: ProductionSceneRecord, clip: any): boolean {
    return Boolean(clip && record.source.clip_asset_id === clip.asset_id && record.source.clip_sha256 === clip.sha256)
}

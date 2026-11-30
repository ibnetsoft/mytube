/** Older workers returned ready after rendering only the underlying still. */
export function matchingPanelReceipt(source: unknown, revision: unknown, result: any): boolean {
    return !source || (Boolean(revision) && result?.panel_renderer==='ae_scene_panels/v1'
        && result.panel_source_asset_id===source && result.panel_composition_revision===revision)
}

export type StoredProductionSound = {name:string;prompt:string;model?:string;asset_id?:string;status:string;duration_seconds?:number;settings_text?:string}
export function storedProductionSounds(scene:unknown):StoredProductionSound[] {
    const values=(scene as any)?.metadata?.scene_production_notes?.sounds
    return Array.isArray(values)?values.filter(v=>v&&typeof v.prompt==='string'&&v.prompt.trim()&&typeof v.name==='string'&&typeof v.status==='string'):[]
}
export function productionSoundSelection(sounds:StoredProductionSound[],index:number) {
    return sounds[Number.isInteger(index)&&index>=0?index:0]??null
}

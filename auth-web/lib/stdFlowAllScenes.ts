/** Explicit opt-in; old projects and saved settings keep their original behavior. */
export const FLOW_ALL_SCENES = 'flow_all_scenes'
export function isFlowAllScenes(value:any):boolean {
    return [value, value?.script, value?.settings?.script, value?.structure,
        value?.pregenerated_structure, value?.project_payload?.structure]
        .some(v=>v?.production_mode===FLOW_ALL_SCENES)
}
export function flowModeSettings(value:Record<string,string|number>) {
    return isFlowAllScenes(value) ? {...value,parallax_mode:'selective',image_layer_mode:'hybrid',
        required_video_scene_count:0,image_layer_scene_start:0,image_layer_scene_end:0,
        character_state_count:0,character_state_scene_start:0,character_state_scene_end:0} : value
}
export function flowSceneDuration(seconds:number,number:number):5|8 {
    if(!Number.isFinite(seconds)||seconds<=0||seconds>8+.04)
        throw Error(`${number}번 씬의 확정 길이(${seconds.toFixed(2)}초)는 Flow 단일 클립 범위를 넘습니다. 대사와 씬 구성을 보완해 주세요.`)
    return seconds<=5?5:8
}

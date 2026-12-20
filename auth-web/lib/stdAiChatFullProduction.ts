import {validatedScriptSettings} from './stdAiChatProduction'
import {isShoppingAutomation} from './stdShoppingSettings'

export const FULL_PRODUCTION_CONTRACT='ai_chat_full_production_settings/v1'
export const productionStageLabels:Record<string,string>={script:'대본 생성',images:'전체 씬 이미지',voice:'음성 비교·제작',postproduction:'자막·연출·음향·썸네일',render:'최종 렌더링',youtube:'유튜브 업로드'}
export type ProductionChannel={id:number;name:string;handle:string}
export type FullProductionSettings={
    script:Record<string,any>
    voice:{strategy:'audition_select'|'confirm_cast'|'codex_supervised'|'shopping_automatic';notes:string}
    delivery:{target:'render'|'youtube';channel_id:number|null;visibility:'private'|'public'}
    allowed_stages:string[]
}
export type ProductionPlan={id:string;message:string;locale:string;status:'setup_confirmed';settings:FullProductionSettings;confirmed_at:string;settings_sha256:string}
export function validatedFullProductionSettings(value:any):FullProductionSettings {
    if(!value||typeof value!=='object')throw Error('전체 제작 설정을 확인해 주세요.')
    const script=validatedScriptSettings(value.script)
    const shopping=isShoppingAutomation(script)
    if(!(shopping?['shopping_automatic']:['audition_select','confirm_cast','codex_supervised']).includes(value.voice?.strategy)||typeof value.voice?.notes!=='string'||value.voice.notes.length>2000)throw Error('음성 선택 방식을 확인해 주세요.')
    if(script.script_style==='story_animation_2d'&&(value.voice.strategy!=='codex_supervised'||script.production_mode!=='standard'||script.required_video_scene_count!==0||script.image_layer_mode!=='full_psd'||Number(script.duration_minutes)>10))throw Error('2D 자동 제작은 Codex 감독 음성·기본 제작·전체 레이어·영상 씬 0·1~10분으로 확인해 주세요.')
    const delivery=value.delivery
    if(!delivery||delivery.target!=='render'||delivery.channel_id!==null||delivery.visibility!=='private')throw Error('전체 제작은 최종 영상 저장까지만 실행합니다.')
    const stages=['script','images','voice','postproduction','render']
    if(!Array.isArray(value.allowed_stages)||JSON.stringify(value.allowed_stages)!==JSON.stringify(stages))throw Error('허용할 제작 단계를 확인해 주세요.')
    return {script,voice:{strategy:value.voice.strategy,notes:value.voice.notes.trim()},delivery:{target:delivery.target,channel_id:delivery.channel_id,visibility:delivery.visibility},allowed_stages:stages}
}

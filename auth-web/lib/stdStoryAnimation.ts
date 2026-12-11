import {scriptDefaults} from './stdAiChatProduction'
import type {FullProductionSettings} from './stdAiChatFullProduction'
export const STORY_ANIMATION='story_animation_2d'
export const isStoryAnimation=(settings:any)=>settings?.script?.script_style===STORY_ANIMATION
export function storyAnimationDefaults(topic=''):FullProductionSettings {
    return {script:{...scriptDefaults(),title:topic.slice(0,200),category:'2D 스토리 애니메이션',script_style:STORY_ANIMATION,
        duration_minutes:3,image_style:'flat_2d_story_animation',direction_profile:'standard',required_video_scene_count:0,
        image_layer_mode:'full_psd',notes:'고정 캐릭터 디자인·표정/포즈 교체·짧은 손/고개 연기·원인과 결과가 읽히는 컷 편집. 참고 작품의 캐릭터·대사·음악은 복제하지 않음.'},
        voice:{strategy:'codex_supervised',notes:'실제 대사로 후보 비교, 인물에 맞는 성우 선택과 어색한 발화만 한정 재생성. 실제 오디오 검수와 불확실성을 기록.'},
        delivery:{target:'render',channel_id:null,visibility:'private'},allowed_stages:['script','images','voice','postproduction','render']}
}

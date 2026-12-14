import {storyAnimationDefaults} from './stdStoryAnimation'
import {validatedFullProductionSettings} from './stdAiChatFullProduction'

export const minuteGenres = {
    fantasy: {
        label: '판타지 웹툰', country: '가상 세계', era: '판타지 시대',
        direction: '위험의 원인을 먼저 보여 준 뒤 인물의 선택과 구조 결과를 잇는다. 중요한 손과 소품의 접촉 전후에 실제 자세를 바꾸고 그 대가까지 보여 준다.',
    },
    drama: {
        label: '일상 드라마', country: '한국', era: '현대',
        direction: '일상에서 서로 다른 두 사람의 의도를 한 구도에서 드러낸다. 상대가 말을 받아들이는 시선과 손의 변화로 관계가 달라지는 순간을 보여 준다.',
    },
    mystery: {
        label: '미스터리', country: '한국', era: '현대',
        direction: '처음 본 단서와 마지막에 드러나는 의미를 연결한다. 관객이 단서를 읽을 시간을 확보하고 인물이 단서를 알아챈 순간에만 반응을 강조한다.',
    },
} as const

export type MinuteGenre = keyof typeof minuteGenres

/** Builds a proposed plan only. The regular review, confirmation and start still apply. */
export function minuteStorySettings(topic:string, genre:MinuteGenre) {
    const base = storyAnimationDefaults(topic.trim())
    const preset = minuteGenres[genre]
    const notes = [
        base.script.notes,
        '한 편 안에서 사건 하나를 마무리한다. 대화는 관계가 읽히는 구도를 유지하고 새 정보나 감정 변화에 맞춰 컷을 바꾼다.',
        preset.direction,
        '듣는 사람의 반응은 대답 직전의 새 자세로 준비한다. 화면 밖 화자의 말풍선은 듣는 사람을 가리키지 않는다. 발화 사이 간격은 실제 음성 기준 약 0.17초로 맞춘다.',
    ].join('\n')
    return validatedFullProductionSettings({
        ...base, script: {
            ...base.script, duration_minutes: 1, chapter_minutes: 5, category: preset.label,
            setting_country: preset.country, era_region: preset.era, notes,
        },
    })
}

import type { SupportedLocale } from './i18n'
import { stdUiText } from './stdUiText'
import { SCENE_EFFECT_THAI } from './stdSceneEffectThai'
import { faceExpressionLabel } from './stdFaceExpression'

type Values = Record<string, string | number>
export function sceneEffectUi(locale: SupportedLocale = 'ko', key: string, values: Values = {}): string {
    // Translate only interface text and canonical catalog labels, never saved notes or text fields.
    if (locale !== 'th' || !Object.hasOwn(SCENE_EFFECT_THAI, key)) return stdUiText(locale, key, values)
    return SCENE_EFFECT_THAI[key].replace(/\{(\w+)\}/g, (placeholder, name) =>
        Object.hasOwn(values, name) ? String(values[name]) : placeholder)
}

export const createSceneEffectUi = (locale?: SupportedLocale) =>
    (key: string, values?: Values) => sceneEffectUi(locale, key, values)

export function sceneEffectActivity(locale: SupportedLocale = 'ko', label: string): string {
    const face = /^얼굴 표정 #([2-9]|1[0-2])$/.exec(label)
    if (face) return sceneEffectUi(locale, '얼굴 표정') + ' · ' + faceExpressionLabel(Number(face[1]), locale)
    if (locale !== 'th') return label
    const ui = createSceneEffectUi(locale)
    const quoted = /^(포인트 자막|효과 글자) (“[\s\S]*”)$/.exec(label)
    if (quoted) return ui(quoted[1]) + ' ' + quoted[2]
    const overlay = /^((?:포인트 자막|효과 글자|말풍선)(?:·(?:포인트 자막|효과 글자|말풍선))*) 합성$/.exec(label)
    if (overlay) return ui('{effects} 합성', {effects:overlay[1].split('·').map(key => ui(key)).join(' · ')})
    const movement = /^(빠른 화면 이동|카메라) (.+)$/.exec(label)
    if (movement && Object.hasOwn(SCENE_EFFECT_THAI, movement[2])) return ui(movement[1]) + ' · ' + ui(movement[2])
    const transition = /^화면전환 (\w+)$/.exec(label)
    if (transition) return ui('화면전환 {transition}', {transition:transition[1]})
    return ui(label)
}

// The legacy queue returns human-readable Korean notices, including their scene numbers.
export function sceneEffectNotice(locale: SupportedLocale = 'ko', message: string): string {
    if (locale !== 'th') return message
    const queued = /^AE 작업 요청 · 씬 ([\d →]+)$/.exec(message)
    if (queued) return sceneEffectUi(locale, 'AE 작업 요청 · 씬 {scenes}', { scenes: queued[1] })
    const duration = /^(\d+)번 씬의 (.+?) 지속시간이 확정된 씬 구간에 맞지 않습니다\. (지속시간을 줄여 주세요\.|시작 지점을 앞당기거나 지속시간을 줄여 주세요\.)$/.exec(message)
    if (duration) return sceneEffectUi(locale, '{scene}번 씬의 {effect} 지속시간이 확정된 씬 구간에 맞지 않습니다. {correction}', {
        scene: duration[1], effect: sceneEffectUi(locale, duration[2]), correction: sceneEffectUi(locale, duration[3]),
    })
    const numbered = /^(\d+)(.*)$/.exec(message)
    if (numbered && Object.hasOwn(SCENE_EFFECT_THAI, '{scene}' + numbered[2])) {
        return sceneEffectUi(locale, '{scene}' + numbered[2], { scene: numbered[1] })
    }
    return sceneEffectUi(locale, message)
}

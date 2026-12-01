import type { SupportedLocale } from './i18n'

export const faceExpressions = [
    ['일반', 'Neutral', 'Bình thường', 'ปกติ'],
    ['음흉한', 'Sly', 'Ranh mãnh', 'เจ้าเล่ห์'],
    ['놀란', 'Startled', 'Ngạc nhiên', 'ตกใจ'],
    ['기쁜', 'Delighted', 'Vui mừng', 'ดีใจ'],
    ['웃는', 'Laughing', 'Cười', 'หัวเราะ'],
    ['슬픈', 'Sad', 'Buồn', 'เศร้า'],
    ['괴로운', 'Anguished', 'Đau khổ', 'ทรมาน'],
    ['멍한', 'Dazed', 'Ngơ ngác', 'เหม่อลอย'],
    ['집중하는', 'Focused', 'Tập trung', 'มีสมาธิ'],
    ['황당한', 'Incredulous', 'Sửng sốt', 'ไม่อยากเชื่อ'],
    ['화난', 'Angry', 'Tức giận', 'โกรธ'],
    ['눈감고 사색하는', 'Eyes closed, contemplative', 'Nhắm mắt suy tư', 'หลับตาครุ่นคิด'],
] as const

export function faceExpressionLabel(id: number, locale: SupportedLocale = 'ko') {
    return faceExpressions[id - 1]?.[{ ko: 0, en: 1, vi: 2, th: 3 }[locale]] || ''
}

export const FACE_EXPRESSION_DIRECTION = 'face_expression'

export type FaceExpression = {
    id: number
    character: string
    center: [number, number]
    source_fingerprint: string
    window: { start: number; duration: number } | null
}

export const isFacePoint = (point: unknown): point is [number, number] =>
    Array.isArray(point) && point.length === 2 && point.every(v => typeof v === 'number' && v >= 0 && v <= 1)

export function parseFaceExpression(raw: unknown): FaceExpression | null {
    if (raw === null) return null
    const input = raw as Partial<FaceExpression> | undefined
    if (!input || !Number.isInteger(input.id) || input.id! < 2 || input.id! > 12
        || typeof input.character !== 'string' || input.character.length > 80 || /[\x00-\x1f]/.test(input.character)
        || !isFacePoint(input.center) || typeof input.source_fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(input.source_fingerprint)) {
        throw Error('얼굴 표정과 원화 위 대상 위치를 확인해 주세요.')
    }
    const window = input.window
    if (window !== null && (!window || !Number.isFinite(window.start) || !Number.isFinite(window.duration)
        || window.start < 0 || window.duration < .1 || window.start + window.duration > 3600)) {
        throw Error('표정 시작 시간과 지속시간을 확인해 주세요.')
    }
    return {
        id: input.id!, character: input.character.trim(), center: input.center,
        source_fingerprint: input.source_fingerprint,
        window: window ? { start: window.start, duration: window.duration } : null,
    }
}

export function faceExpressionFrames(value: FaceExpression, seconds: number, fps: number, frames?: number) {
    const count = frames ?? Math.ceil(seconds * fps - 1e-7)
    const first = value.window ? Math.round(value.window.start * fps) : 0
    const end = value.window ? Math.min(count, Math.round((value.window.start + value.window.duration) * fps)) : count
    if (!Number.isFinite(seconds) || seconds <= 0 || ![24, 30].includes(fps) || end <= first
        || (value.window && value.window.start + value.window.duration > seconds + 1e-6)) {
        throw Error('표정 시작 시간과 지속시간을 씬 구간에 맞춰 주세요.')
    }
    return { start_frame: first, end_frame: end }
}

export function matchingFaceExpressionReceipt(input: any, result: any) {
    if (!input) return true
    const receipt = result?.editor_face_expression
    return Boolean(receipt?.version === 1 && receipt.reviewed === true && receipt.id === input.id
        && receipt.start_frame === input.start_frame && receipt.end_frame === input.end_frame
        && receipt.state_id === input.state_id && (!input.source_sha256 || receipt.source_sha256 === input.source_sha256)
        && /^[a-f0-9]{64}$/.test(receipt.patch_sha256 || ''))
}

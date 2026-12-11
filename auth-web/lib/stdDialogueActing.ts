export const DIALOGUE_ACTING_CONTRACT = 'dialogue_acting/v1'
export type DialogueActingRequest = { contract: typeof DIALOGUE_ACTING_CONTRACT; enabled: true; style?: 'expressive_stationary' }

/** Opt-in only: omitted/disabled values preserve old preparation fingerprints. */
export function dialogueActingRequest(value: unknown): DialogueActingRequest | undefined {
    if (value === undefined || value === null || value === false) return undefined
    if (typeof value !== 'object' || Array.isArray(value)) throw Error('대화 연기 설정을 확인해 주세요.')
    const v = value as Record<string, unknown>
    if (v.contract !== DIALOGUE_ACTING_CONTRACT || typeof v.enabled !== 'boolean') throw Error('대화 연기 설정을 확인해 주세요.')
    if (v.style !== undefined && !['natural', 'expressive_stationary'].includes(String(v.style))) throw Error('인물 연기 방식을 확인해 주세요.')
    return v.enabled ? { contract: DIALOGUE_ACTING_CONTRACT, enabled: true,
        ...(v.style === 'expressive_stationary' ? { style: 'expressive_stationary' as const } : {}) } : undefined
}

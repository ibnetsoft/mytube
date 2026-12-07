/** Presentation only: keep stored messages, worker identifiers and media links intact. */
export function chatDisplayText(value: unknown): string {
    return String(value ?? '').replace(/codex/gi, 'AI')
}

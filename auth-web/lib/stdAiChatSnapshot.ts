const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const revision = /^[A-Za-z0-9_-]{22}$/
export type ChatCursor = { after: string; window_start: string; tasks: Record<string, string>; actions: string[] }
export function trackedChatRequests(data: any): string[] {
    const active = new Set(['queued','checking','working','reviewing','awaiting_result','cancelling','cancel_pending'])
    return [...new Set<string>([
        ...Object.values(data.tasks || {}).filter((t: any) => active.has(t.state)).map((t: any) => t.id),
        ...(data.actions || []).filter((a: any) => active.has(a.state)).map((a: any) => a.parent_request_id),
        ...(data.messages || []).slice(-60).reverse().map((m: any) => m.request_id),
        ...Object.values(data.tasks || {}).sort((a: any, b: any) => b.updated_at - a.updated_at).map((t: any) => t.id),
    ].filter((id: unknown): id is string => typeof id === 'string' && uuid.test(id)))].slice(0, 100)
}
export function readChatCursor(raw: string | null, ids: string[]): ChatCursor | null {
    if (!raw || raw.length > 6000) return null
    try {
        const value = JSON.parse(raw)
        if (value.v !== 1 || !/^\d{1,20}$/.test(value.after) || !/^\d{1,20}$/.test(value.window_start) || !Array.isArray(value.tasks) || value.tasks.length > 100
            || !Array.isArray(value.actions) || value.actions.length > 60 || ids.length > 100) return null
        if (BigInt(value.after) > 9223372036854775807n) return null
        if (BigInt(value.window_start) > BigInt(value.after)) return null
        if (value.tasks.some((v: unknown) => v !== '' && (typeof v !== 'string' || !revision.test(v)))
            || value.actions.some((v: unknown) => v !== '' && (typeof v !== 'string' || !revision.test(v)))) return null
        return { after: value.after, window_start: value.window_start, tasks: Object.fromEntries(ids.flatMap((id, index) => uuid.test(id) && value.tasks[index] ? [[id, value.tasks[index]]] : [])), actions: value.actions }
    } catch { return null }
}

export function chatCursorHeader(data: any, ids: string[]): string | undefined {
    // Until a full snapshot arrives, start with the normal recent-history page.
    if (data.snapshot_version !== 1 || !data.messages?.length || ids.length > 100) return
    if (data.messages.some((m: any) => typeof m.seq === 'number' && !Number.isSafeInteger(m.seq))) return
    const after = data.messages.reduce((seq: string, message: any) => /^\d+$/.test(String(message.seq)) && BigInt(message.seq) > BigInt(seq) ? String(message.seq) : seq, '0')
    const raw = JSON.stringify({ v: 1, after, window_start: String(data.messages.slice(-60)[0].seq), tasks: ids.map(id => data.task_versions?.[id] || ''),
        actions: (data.actions || []).slice(0, 60).map((item: any) => data.action_versions?.[item.id] || '') })
    return raw.length <= 6000 ? raw : undefined
}

export function mergeChatSnapshot(old: any, next: any, older = false): any {
    return { ...old, ...next,
        messages: [...new Map((older ? [...next.messages, ...old.messages] : [...old.messages, ...next.messages]).map((m: any) => [m.seq, m])).values()].sort((a: any, b: any) => a.seq - b.seq),
        tasks: { ...old.tasks, ...next.tasks }, task_versions: { ...old.task_versions, ...next.task_versions },
        action_versions: { ...old.action_versions, ...next.action_versions },
        older_cursor: older ? next.older_cursor : old.older_cursor === null ? null : old.older_cursor || next.older_cursor,
        actions: [...new Map([...(old.actions || []), ...next.actions].map((a: any) => [a.id, a])).values()].sort((a: any, b: any) => b.created_at - a.created_at),
    }
}

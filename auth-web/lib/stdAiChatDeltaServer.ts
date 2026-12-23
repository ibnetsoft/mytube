import { createHash } from 'crypto'
import type { ChatCursor } from './stdAiChatSnapshot'

const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('base64url').slice(0, 22)
/** Transport deltas retain complete changed records. Delivery links participate in their revision. */
export function chatSnapshotResponse(state: any, cursor: ChatCursor | null = null, versions: {tasks?:Record<string,string>;actions?:Record<string,string>} = {}) {
    const tasks: Record<string, any> = {}, task_versions: Record<string, string> = {}
    const actions: any[] = [], action_versions: Record<string, string> = {}
    const knownActions = new Set(cursor?.actions || [])
    for (const [id, task] of Object.entries(state.tasks)) {
        const version = versions.tasks?.[id] || fingerprint(task)
        if (cursor?.tasks[id] === version) continue
        tasks[id] = task; task_versions[id] = version
    }
    for (const action of state.actions) {
        const version = versions.actions?.[action.id] || fingerprint(action)
        // IDs are part of the fingerprint, so order changes cannot hide a different action.
        if (knownActions.has(version)) continue
        actions.push(action); action_versions[action.id] = version
    }
    return { ...state, tasks, actions, task_versions, action_versions, snapshot_version: 1, delta: Boolean(cursor) }
}

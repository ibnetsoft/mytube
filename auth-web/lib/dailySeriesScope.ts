import { createHash } from 'node:crypto'
import { appliedPrefix, controls, originalRevision, schedulePrefix, seriesDefaults, type DailySeries } from './dailySeries'

const existingOwner = 'ejsh0519@naver.com'

export function scheduleScope(email: string) {
    const owner = email.trim().toLowerCase()
    if (!owner) throw Error('계정 인증이 필요합니다.')
    const account = createHash('sha256').update(owner).digest('hex')
    const personal = 'air_series_personal_v1:' + account + ':'
    return owner === existingOwner
        ? { schedules:schedulePrefix, applied:appliedPrefix, managed:true, personal }
        : { schedules:personal, applied:null, managed:false, personal }
}
const legacyTemplates = seriesDefaults.map(({id, name, zone, group}) => ({id, name, zone, group}))
export const templates = [...legacyTemplates, {id:'screen-review', name:'드라마 리뷰 롱폼', zone:'Asia/Seoul', group:'screen-review'}]

export function seriesKeys(scope:ReturnType<typeof scheduleScope>, id:string) {
    const legacy = scope.managed ? seriesDefaults.find(template => template.id === id) : undefined
    return {
        key:(legacy ? scope.schedules : scope.personal) + id,
        ack:legacy && scope.applied ? scope.applied + id : null,
        legacy,
    }
}

export function seriesFromRows(scope: ReturnType<typeof scheduleScope>, records: {key:string;value:string;updated_at:string}[]): DailySeries[] {
    const rows = new Map(records.map(row => [row.key, row]))
    return templates.flatMap(template => {
        const {key, ack, legacy} = seriesKeys(scope, template.id)
        const row = rows.get(key)
        if (!row && !legacy) return []
        const revision = row?.updated_at ?? originalRevision
        const raw = row ? JSON.parse(row.value) : {...legacy!, enabled:true}
        // Older producer chats could write only { enabled: false }. Mirror the PC's
        // defaults for paused legacy rows only. Never fill missing active schedules.
        const settings = controls(legacy && raw?.enabled === false ? {...legacy, ...raw} : raw)
        const applied = !!ack && rows.get(ack)?.value === revision
        return [{...template, ...settings, revision, applied}]
    })
}
export function delegatedScheduleRequest(req: Request) {
    const query = new URL(req.url).searchParams
    return req.headers.has('x-impersonate-email') || query.has('impersonate') || query.has('email')
}

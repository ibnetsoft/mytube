import { createHash } from 'node:crypto'
import { appliedPrefix, controls, originalRevision, schedulePrefix, seriesDefaults, type DailySeries } from './dailySeries'

const existingOwner = 'ejsh0519@naver.com'

export function scheduleScope(email: string) {
    const owner = email.trim().toLowerCase()
    if (!owner) throw Error('계정 인증이 필요합니다.')
    if (owner === existingOwner) return { schedules: schedulePrefix, applied: appliedPrefix, managed: true }
    const account = createHash('sha256').update(owner).digest('hex')
    return { schedules: 'air_series_personal_v1:' + account + ':', applied: null, managed: false }
}
export const templates = seriesDefaults.map(({id, name, zone, group}) => ({id, name, zone, group}))

export function seriesFromRows(scope: ReturnType<typeof scheduleScope>, records: {key:string;value:string;updated_at:string}[]): DailySeries[] {
    const rows = new Map(records.map(row => [row.key, row]))
    return templates.flatMap((template, index) => {
        const row = rows.get(scope.schedules + template.id)
        if (!row && !scope.managed) return []
        const revision = row?.updated_at ?? originalRevision
        const settings = controls(row ? JSON.parse(row.value) : {...seriesDefaults[index], enabled:true})
        const applied = !!scope.applied && rows.get(scope.applied + template.id)?.value === revision
        return [{...template, ...settings, revision, applied}]
    })
}
export function delegatedScheduleRequest(req: Request) {
    const query = new URL(req.url).searchParams
    return req.headers.has('x-impersonate-email') || query.has('impersonate') || query.has('email')
}

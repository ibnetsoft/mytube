// Short-lived console transport only. Durable scripts remain in ScriptStore.
const prefix = 'air:script-web:v1:'
export const relayKey = (suffix: string) => prefix + suffix
export async function relayRedis(command: (string | number)[]): Promise<any> {
    const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL
    const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN
    if (!url || !token) throw new Error('대본워커 연결 저장소 설정이 없습니다.')
    const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(command), cache: 'no-store' })
    const data = await res.json()
    if (!res.ok || data.error) throw new Error('대본워커 연결 저장소 응답 실패')
    return data.result
}
export function parseRelayValue(value: unknown): any {
    return typeof value === 'string' ? JSON.parse(value) : value
}

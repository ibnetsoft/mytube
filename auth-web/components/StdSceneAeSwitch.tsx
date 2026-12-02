'use client'

import type { SupportedLocale } from '@/lib/i18n'
import { stdUiText } from '@/lib/stdUiText'
import { useState } from 'react'

export default function StdSceneAeSwitch({ projectId, enabled, disabled, headers, onSaved, locale='ko' }: {
    projectId: string; enabled: boolean; disabled: boolean; locale?: SupportedLocale
    headers: Record<string, string>; onSaved: (enabled: boolean) => void
}) {
    const ui = stdUiText.bind(null, locale)
    const [pending, setPending] = useState(false)
    const [error, setError] = useState('')
    async function change(next: boolean) {
        setPending(true)
        setError('')
        try {
            const response = await fetch('/api/std/projects/' + encodeURIComponent(projectId) + '/scene-ae-settings', {
                method: 'PATCH', headers, body: JSON.stringify({ enabled: next }),
            })
            const body = await response.json()
            if (!response.ok || !body.success || body.enabled !== next) throw Error(body.error || '씬별 AE 편집 설정을 저장하지 못했습니다.')
            onSaved(next)
        } catch (issue) {
            setError(issue instanceof Error ? issue.message : '씬별 AE 편집 설정을 저장하지 못했습니다.')
        } finally { setPending(false) }
    }
    return <div className="flex shrink-0 flex-nowrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold text-slate-200">
            <input type="checkbox" role="switch" checked={enabled} disabled={disabled || pending}
                className="size-3.5 accent-violet-500" onChange={event => void change(event.currentTarget.checked)} />
            {ui('씬별 AE 편집')}
        </label>
        {pending && <span role="status" className="text-[10px] text-slate-300">{ui('설정 저장 중')}</span>}
        {error && <span role="alert" className="text-[11px] text-red-300">{ui(error)}</span>}
    </div>
}

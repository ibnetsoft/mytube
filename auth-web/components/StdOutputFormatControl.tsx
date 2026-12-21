'use client'

import { useState } from 'react'
import { outputFormatForProject, outputDimensions, type OutputFormat } from '@/lib/stdOutputFormat'
import type { SupportedLocale } from '@/lib/i18n'

const copy = {
    ko: { title: '영상 모드·비율', long: '롱폼 · 가로 16:9', vertical: '세로 영상 · 9:16', shorts: '쇼츠 · 세로 9:16', saving: '저장 중…', saved: '출력 설정을 저장했습니다.', locked: '제출된 프로젝트는 다시 열면 변경할 수 있습니다.' },
    en: { title: 'Video mode / aspect', long: 'Longform · 16:9', vertical: 'Vertical video · 9:16', shorts: 'Shorts · 9:16', saving: 'Saving…', saved: 'Output settings saved.', locked: 'Reopen the submitted project to change output settings.' },
    vi: { title: 'Chế độ / tỷ lệ video', long: 'Video dài · 16:9', vertical: 'Video dọc · 9:16', shorts: 'Shorts · 9:16', saving: 'Đang lưu…', saved: 'Đã lưu cài đặt đầu ra.', locked: 'Mở lại dự án đã nộp để thay đổi cài đặt đầu ra.' },
    th: { title: 'โหมด / สัดส่วนวิดีโอ', long: 'วิดีโอยาว · 16:9', vertical: 'วิดีโอแนวตั้ง · 9:16', shorts: 'Shorts · 9:16', saving: 'กำลังบันทึก…', saved: 'บันทึกการตั้งค่าแล้ว', locked: 'เปิดโครงการที่ส่งแล้วอีกครั้งเพื่อเปลี่ยนการตั้งค่า' },
}

export default function StdOutputFormatControl({ project, locale, disabled, onSave }: {
    project: any; locale: SupportedLocale; disabled?: boolean; onSave: (format: OutputFormat) => Promise<void>
}) {
    const [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('')
    const text = copy[locale] || copy.en, format = outputFormatForProject(project), size = outputDimensions(format.aspect_ratio)
    const locked = Boolean(project.submitted_at) || ['approved', 'canceled', 'review_requested'].includes(project.status)
    return <div className="flex flex-wrap items-center gap-2 rounded-lg border border-cyan-500/25 bg-[#161c26] px-3 py-2 text-xs text-gray-200">
        <label className="flex items-center gap-2">{text.title}
            <select aria-label={text.title} value={`${format.mode}:${format.aspect_ratio}`} disabled={disabled || locked || busy}
                className="rounded border border-white/15 bg-[#0d1420] p-1.5" onChange={async event => {
                    const selected = event.target.value
                    const next: OutputFormat = { version: 1, mode: selected.startsWith('shorts:') ? 'shorts' : 'longform', aspect_ratio: selected.endsWith('1:1')?'1:1':selected.endsWith('9:16') ? '9:16' : '16:9' }
                    setBusy(true); setMessage(''); setError('')
                    try { await onSave(next); setMessage(text.saved) }
                    catch (e: any) { setError(e.message) }
                    finally { setBusy(false) }
                }}>
                <option value="longform:16:9">{text.long}</option>
                <option value="longform:9:16">{text.vertical}</option>
                <option value="shorts:9:16">{text.shorts}</option>
                {project.project_payload?.foreign_style&&<option value="shorts:1:1">1:1 · 1080 × 1080</option>}
            </select>
        </label>
        <span className="font-mono text-gray-400">{size.width} × {size.height}</span>
        {(busy || message || locked) && <span role="status" className="text-cyan-200">{busy ? text.saving : locked ? text.locked : message}</span>}
        {error && <span role="alert" className="text-red-300">{error}</span>}
    </div>
}

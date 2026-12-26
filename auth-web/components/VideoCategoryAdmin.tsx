'use client'
import { useEffect, useState } from 'react'
import type { VideoCategory, VideoFormat } from '@/lib/videoCategories'

export default function VideoCategoryAdmin({ request, editable }: { request: typeof fetch; editable: boolean }) {
    const [items, setItems] = useState<VideoCategory[]>([])
    const [format, setFormat] = useState<VideoFormat>('longform')
    const [name, setName] = useState('')
    const [notice, setNotice] = useState('')
    const [busy, setBusy] = useState(false)
    const url = '/api/admin/video-categories'
    useEffect(() => {
        const controller = new AbortController()
        async function load() {
            const res = await request(url, { cache: 'no-store', signal: controller.signal })
            if (!res.ok) throw Error()
            const data = await res.json()
            if (!controller.signal.aborted) setItems(data.categories)
        }
        load().catch(() => { if (!controller.signal.aborted) setNotice('목록을 불러오지 못했습니다.') })
        return () => controller.abort()
    }, [request])
    return <section className="space-y-4 rounded-2xl border border-white/15 bg-slate-900 p-6">
        <h2 className="text-xl font-bold">영상 제작 카테고리</h2>
        {(['longform', 'shorts'] as const).map(f => <div key={f}><strong>{f === 'longform' ? '롱폼' : '숏폼'}</strong><p className="mt-1 text-sm text-gray-300">{items.filter(c => c.format === f).map(c => c.name).join(' · ')}</p></div>)}
        {editable && <form className="flex flex-wrap items-end gap-3" onSubmit={async e => {
            e.preventDefault()
            if (busy || !name.trim()) return
            setBusy(true); setNotice('')
            try {
                const res = await request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ format, name }) })
                const data = await res.json()
                if (!res.ok) throw Error(data.error)
                setItems(prev => [...prev.filter(c => c.name !== data.category.name || c.format !== format), data.category])
                setName(''); setNotice('제작 화면에 카테고리를 추가했습니다.')
            } catch (error) { setNotice(error instanceof Error ? error.message : '저장 실패') }
            finally { setBusy(false) }
        }}>
            <label>형식<select className="block rounded bg-slate-800 p-2" disabled={busy} value={format} onChange={e => setFormat(e.target.value as VideoFormat)}><option value="longform">롱폼</option><option value="shorts">숏폼</option></select></label>
            <label>카테고리 이름<input className="block rounded bg-slate-800 p-2" required maxLength={60} disabled={busy} value={name} onChange={e => setName(e.target.value)} /></label>
            <button disabled={busy || !name.trim()} className="rounded bg-indigo-600 px-4 py-2 disabled:opacity-50">카테고리 추가</button>
        </form>}
        <p role="status">{notice}</p>
    </section>
}

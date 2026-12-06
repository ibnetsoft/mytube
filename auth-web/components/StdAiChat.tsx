'use client'

import { useEffect, useRef, useState } from 'react'
import { MessageCircle } from 'lucide-react'

const LABELS: Record<string, string> = { ko: 'AI채팅', en: 'AI Chat', vi: 'Chat AI', th: 'แชต AI' }

// The local window retains the worker's token and same-origin boundary.
// The production web never receives a local execution token.
export function useStdAiChat() {
    const popup = useRef<Window | null>(null)
    const [open, setOpen] = useState(false)
    const [blocked, setBlocked] = useState(false)
    useEffect(() => {
        if (!open) return
        const timer = setInterval(() => {
            if (!popup.current || popup.current.closed) { popup.current = null; setOpen(false) }
        }, 1000)
        return () => clearInterval(timer)
    }, [open])

    function openChat() {
        if (popup.current && !popup.current.closed) { popup.current.focus(); return }
        const width = Math.min(window.innerWidth >= 1280 ? 450 : 430, window.screen.availWidth)
        const height = Math.min(window.outerHeight, window.screen.availHeight)
        const screen = window.screen as Screen & { availLeft?: number; availTop?: number }
        const availableLeft = screen.availLeft ?? 0
        const availableTop = screen.availTop ?? 0
        const left = Math.max(availableLeft, Math.min(window.screenX + window.outerWidth - width, availableLeft + window.screen.availWidth - width))
        const top = Math.max(availableTop, Math.min(window.screenY, availableTop + window.screen.availHeight - height))
        const next = window.open('', 'air-studio-codex-chat', `popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`)
        if (!next) { setBlocked(true); return }
        next.opener = null
        next.location.replace('http://127.0.0.1:3003/chat')
        popup.current = next
        setBlocked(false)
        setOpen(true)
        next.focus()
    }
    return { open, openChat, blocked }
}

export function StdAiChatButton({ locale, open, onClick }: { locale: string; open: boolean; onClick: () => void }) {
    return <button type="button" onClick={onClick} aria-pressed={open}
        className={`ml-auto flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-1 font-sans text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${open ? 'border-blue-400/60 bg-blue-500/25 text-blue-200' : 'border-blue-400/25 bg-blue-500/10 text-blue-300 hover:bg-blue-500/20 hover:text-blue-100'}`}>
        <MessageCircle size={12} aria-hidden="true" /><span>{LABELS[locale] || LABELS.en}</span>
    </button>
}

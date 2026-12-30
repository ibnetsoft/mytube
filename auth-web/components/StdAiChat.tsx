'use client'

import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { MessageCircle } from 'lucide-react'
import type { AiChatContext } from '@/lib/stdAiChatContext'
import type {SupportedLocale} from '@/lib/i18n'
import {CHAT_LOCALE_KEY,chatLocale,chatUiText} from '@/lib/stdAiChatLocale'
import {sceneCommandRegistry, type SceneCommand, type SceneCommandResult} from '@/lib/stdAiChatSceneCommands'

const LABELS: Record<string, string> = { ko: 'AI채팅', en: 'AI Chat', vi: 'Chat AI', th: 'แชต AI' }

// Only project context and saved direction receipts cross the same-origin bridge.
// Execution credentials stay on the integrated worker.
type ChatSource = { locale?:SupportedLocale;footer?:boolean; context: AiChatContext | null; saveInstruction: (scene: number, instruction: string, direction: string) => Promise<unknown>; headers?: Record<string,string>; runSceneCommand?: (scene:number,action:SceneCommand)=>Promise<SceneCommandResult> }
function useChatBridge(getSource: () => ChatSource) {
    const popup = useRef<Window | null>(null)
    const bridge = useRef('')
    const current = useRef(getSource)
    current.current = getSource
    const commands=useRef(sceneCommandRegistry())
    const operations = useRef(new Map<string, { fingerprint: string; result: Promise<unknown> }>())
    const [open, setOpen] = useState(false)
    const [blocked, setBlocked] = useState(false)
    useEffect(() => {
        if (!open) return
        const publish = () => popup.current?.postMessage({ type: 'air:chat:context', bridge: bridge.current, context: current.current().context,locale:current.current().locale||chatLocale(localStorage.getItem(CHAT_LOCALE_KEY)),
            impersonate_email:current.current().headers?.['x-impersonate-email']||'' }, window.location.origin)
        const receive = async (event: MessageEvent) => {
            if (event.origin !== window.location.origin || event.source !== popup.current || event.data?.bridge !== bridge.current) return
            const data = event.data
            if(data.type==='air:chat:scene-command'){
                const destination=popup.current,nonce=bridge.current,authScope=JSON.stringify(current.current().headers||{})
                try{
                    const callback=current.current().runSceneCommand
                    if(!callback)throw Error('씬 편집기를 새로 열어 채팅을 연결해 주세요.')
                    const result=await commands.current(data.id,data.action,data.target,current.current().context,callback)
                    if(destination!==popup.current||nonce!==bridge.current||authScope!==JSON.stringify(current.current().headers||{})||current.current().context?.project_id!==data.target[0]||current.current().context?.scene_number!==data.target[1]){
                        if(result.videoUrl?.startsWith('blob:'))URL.revokeObjectURL(result.videoUrl)
                        return
                    }
                    destination?.postMessage({type:'air:chat:scene-command-result',bridge:nonce,id:data.id,result},event.origin)
                }catch(error){if(destination===popup.current&&nonce===bridge.current&&authScope===JSON.stringify(current.current().headers||{}))destination?.postMessage({type:'air:chat:scene-command-result',bridge:nonce,id:data.id,error:error instanceof Error?error.message:'씬 실행 실패'},event.origin)}
                return
            }
            if (data.type === 'air:chat:project-registered'&&typeof data.project_id==='string'){
                window.dispatchEvent(new CustomEvent('std:project-registered',{detail:{projectId:data.project_id}}))
                window.dispatchEvent(new CustomEvent('std:scene-media-selected',{detail:{projectId:data.project_id}}))
                publish();return
            }
            if (data.type === 'air:chat:media-selected') {
                if (data.project_id === current.current().context?.project_id && Number.isSafeInteger(data.scene_number))
                    window.dispatchEvent(new CustomEvent('std:scene-media-selected', { detail: { projectId: data.project_id } }))
                publish(); return
            }
            if (data.type === 'air:chat:context-request') { publish(); return }
            if (data.type !== 'air:chat:prepare' || typeof data.id !== 'string' || data.id.length > 80
                || !['chat', 'scene_edit'].includes(data.mode) || typeof data.message !== 'string' || data.message.length > 12000) return
            const fingerprint = JSON.stringify([data.mode, data.message, data.target])
            let operation = operations.current.get(data.id)
            if (operation && operation.fingerprint !== fingerprint) return
            if (!operation) {
                if (operations.current.size >= 100) operations.current.delete(operations.current.keys().next().value!)
                const result = (async () => {
                    const snapshot = current.current().context
                    if (JSON.stringify([snapshot?.project_id ?? null, snapshot?.scene_number ?? null]) !== JSON.stringify(data.target))
                        throw Error('웹에서 선택한 프로젝트나 씬이 바뀌었습니다. 대상을 확인하고 다시 보내 주세요.')
                    if (data.mode === 'scene_edit') {
                        if (!snapshot?.can_edit || !snapshot.scene_number) throw Error('웹 연출 화면에서 수정할 씬을 선택해 주세요.')
                        const receipt = await current.current().saveInstruction(snapshot.scene_number, data.message, snapshot.direction)
                        return { context: snapshot, receipt }
                    }
                    return { context: snapshot, receipt: null }
                })()
                operation = { fingerprint, result }; operations.current.set(data.id, operation)
            }
            try {
                const prepared = await operation.result
                popup.current?.postMessage({ type: 'air:chat:prepared', bridge: bridge.current, id: data.id, prepared }, event.origin)
            } catch (error) {
                popup.current?.postMessage({ type: 'air:chat:prepared', bridge: bridge.current, id: data.id, error: error instanceof Error ? error.message : '수정 요청을 준비하지 못했습니다.' }, event.origin)
            }
        }
        window.addEventListener('message', receive)
        publish()
        const timer = setInterval(() => {
            if (!popup.current || popup.current.closed) { popup.current = null; setOpen(false) }
            else publish()
        }, 1000)
        return () => { clearInterval(timer); window.removeEventListener('message', receive) }
    }, [open])

    function openChat() {
        localStorage.setItem(CHAT_LOCALE_KEY,current.current().locale||chatLocale(localStorage.getItem(CHAT_LOCALE_KEY)))
        if (popup.current && !popup.current.closed) { popup.current.focus(); return }
        const width = Math.min(window.innerWidth >= 1280 ? 450 : 430, window.screen.availWidth)
        const height = Math.min(window.outerHeight, window.screen.availHeight)
        const screen = window.screen as Screen & { availLeft?: number; availTop?: number }
        const availableLeft = screen.availLeft ?? 0
        const availableTop = screen.availTop ?? 0
        const left = Math.max(availableLeft, Math.min(window.screenX + window.outerWidth - width, availableLeft + window.screen.availWidth - width))
        const top = Math.max(availableTop, Math.min(window.screenY, availableTop + window.screen.availHeight - height))
        const next = window.open('', 'air-studio-ai-chat', `popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`)
        if (!next) { setBlocked(true); return }
        next.opener = null
        bridge.current = crypto.randomUUID()
        commands.current=sceneCommandRegistry()
        operations.current.clear()
        next.location.replace('/std/ai-chat#bridge=' + bridge.current)
        popup.current = next
        setBlocked(false)
        setOpen(true)
        next.focus()
    }
    return { open, openChat, blocked }
}

type Controller = ReturnType<typeof useChatBridge> & { register: (source: {current:ChatSource}) => () => void }
const ChatController = createContext<Controller | null>(null)
const emptySource: ChatSource = { context:null, saveInstruction:async()=>{throw Error('연출 화면에서 씬을 선택해 주세요.')} }

export function StdAiChatProvider({children}:{children:React.ReactNode}) {
    const registration = useRef<{current:ChatSource}|null>(null)
    const control = useChatBridge(() => registration.current?.current || emptySource)
    const pathname = usePathname()
    const [hasFooter,setHasFooter]=useState(false)
    const [locale,setLocale]=useState<SupportedLocale>('ko')
    const [ready,setReady]=useState(false)
    useEffect(()=>{setReady(true);setLocale(chatLocale(localStorage.getItem(CHAT_LOCALE_KEY)))},[])
    const [register] = useState(() => (source:{current:ChatSource}) => {
        registration.current=source;setHasFooter(Boolean(source.current.footer));setLocale(source.current.locale||'ko');localStorage.setItem(CHAT_LOCALE_KEY,source.current.locale||'ko')
        return () => { if(registration.current===source){registration.current=null;setHasFooter(false)} }
    })
    return <ChatController.Provider value={{...control,register}}>{children}
        {ready&&pathname!=='/std/ai-chat'&&<div data-floating-studio-chat="" className={'fixed bottom-4 right-4 z-[100] rounded-lg bg-slate-950 p-1 shadow-xl'+(pathname==='/std'&&hasFooter?' md:hidden':'')}><StdAiChatButton locale={locale} open={control.open} onClick={control.openChat}/>{control.blocked&&<p role="alert" className="max-w-52 p-2 text-xs text-amber-200">{chatUiText(locale,'팝업을 허용하고 다시 눌러 주세요.')}</p>}</div>}
    </ChatController.Provider>
}

export function useStdAiChat(context:AiChatContext|null, saveInstruction:ChatSource['saveInstruction'], headers?:Record<string,string>,footer=true,runSceneCommand?:ChatSource['runSceneCommand'],locale:SupportedLocale='ko') {
    const control=useContext(ChatController)
    if(!control)throw Error('AI채팅 공통 연결을 찾지 못했습니다.')
    const source=useRef<ChatSource>({context,saveInstruction,headers})
    source.current={context,saveInstruction,headers,footer,runSceneCommand,locale}
    const register=control.register
    useEffect(()=>register(source),[register,footer,locale])
    return control
}

export function StdAiChatButton({ locale, open, onClick }: { locale: string; open: boolean; onClick: () => void }) {
    return <button type="button" onClick={onClick} aria-pressed={open}
        className={`ml-auto flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-1 font-sans text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${open ? 'border-blue-400/60 bg-blue-500/25 text-blue-200' : 'border-blue-400/25 bg-blue-500/10 text-blue-300 hover:bg-blue-500/20 hover:text-blue-100'}`}>
        <MessageCircle size={12} aria-hidden="true" /><span>{LABELS[locale] || LABELS.en}</span>
    </button>
}

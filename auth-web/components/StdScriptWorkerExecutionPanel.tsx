'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { prepareScriptWorkerDocument } from '@/lib/stdScriptWorkerAppearance'

type Worker = { worker_id: string; label: string; online: boolean }
type Reply = { status: number; content_type: string; body: string; encoding: string }
const endpoint = '/api/std/script-worker'
const transport = `(() => {
 window.__SCRIPT_WEB__=true;const webOrigin=__SCRIPT_WEB_ORIGIN__,session=__SCRIPT_WEB_SESSION__;const pending=new Map();let serial=0;
 const nativeFetch=window.fetch.bind(window);
 const nativeInterval=window.setInterval.bind(window);window.setInterval=(fn,ms,...args)=>nativeInterval(fn,ms===15000?60000:ms,...args);
 function local(url){const u=new URL(url,document.baseURI);return (u.origin===webOrigin||u.hostname==='127.0.0.1')&&(u.pathname.startsWith('/api/')||u.pathname==='/health'||u.pathname.startsWith('/assets/')||u.pathname.startsWith('/production-settings'));}
 window.addEventListener('message',e=>{if(e.source!==parent||e.data?.channel!=='script-worker-reply'||e.data.session!==session)return;const entry=pending.get(e.data.id);if(!entry)return;pending.delete(e.data.id);if(e.data.error){const failure=new Error(e.data.error);failure.kind='web_relay';entry.reject(failure);return;}const r=e.data.response;const data=r.encoding==='base64'?Uint8Array.from(atob(r.body),c=>c.charCodeAt(0)):r.body;entry.resolve(new Response([204,205,304].includes(r.status)?null:data,{status:r.status,headers:{'content-type':r.content_type}}));});
 window.fetch=async(input,init)=>{const req=new Request(new URL(typeof input==='string'?input:input.url,document.baseURI),init);if(!local(req.url))return nativeFetch(input,init);const url=new URL(req.url);let body=null;if(!['GET','HEAD'].includes(req.method)){const bytes=new Uint8Array(await req.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.slice(i,i+8192));body={base64:btoa(binary)};}const id=++serial;return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});parent.postMessage({channel:'script-worker-request',session,id,path:url.pathname+url.search,method:req.method,body,content_type:req.headers.get('content-type')||''},webOrigin);});};
 const mediaPending=new WeakSet();
 async function media(el){const src=el.getAttribute('src');if(!src||!local(src)||mediaPending.has(el))return;mediaPending.add(el);try{const r=await fetch(src);if(!r.ok)return;el.src=URL.createObjectURL(await r.blob());}catch{}finally{mediaPending.delete(el);}}
 new MutationObserver(records=>{for(const r of records){if(r.type==='attributes')media(r.target);for(const node of r.addedNodes||[]){if(node.nodeType!==1)continue;if(node.matches('img,video,audio,source'))media(node);node.querySelectorAll('img,video,audio,source').forEach(media);}}}).observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['src']});
 document.addEventListener('click',async e=>{const a=e.target.closest('a[href]');if(!a||!local(a.href))return;e.preventDefault();const r=await fetch(a.href);if(!r.ok)return;const link=document.createElement('a');link.href=URL.createObjectURL(await r.blob());link.download=a.download||'download';link.click();});
})();`

export default function StdScriptWorkerExecutionPanel({ headers }: { headers: Record<string, string> }) {
    const [workers, setWorkers] = useState<Worker[]>([])
    const [workerId, setWorkerId] = useState('')
    const [html, setHtml] = useState('')
    const [message, setMessage] = useState('연결된 대본워커를 확인하고 있습니다.')
    const [loading, setLoading] = useState(false)
    const frame = useRef<HTMLIFrameElement>(null)
    const connection = useRef('')
    const alive = useRef(true)
    const pendingGets = useRef(new Map<string, Promise<Reply>>())
    useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
    const api = useCallback(async (url: string, init?: RequestInit) => {
        const res = await fetch(url, { ...init, headers: { ...headers, ...init?.headers }, cache: 'no-store' })
        const data = await res.json()
        if (!res.ok) {
            const error = new Error(data.error || '대본워커 요청 실패') as Error & { status: number }
            error.status = res.status
            throw error
        }
        return data
    }, [headers])
    const refresh = useCallback(async () => {
        try {
            const data = await api(endpoint)
            if (!alive.current) return
            setWorkers(data.workers)
            setWorkerId(current => current || data.workers.find((w: Worker) => w.online)?.worker_id || '')
            if (!data.workers.some((w: Worker) => w.online)) setMessage('연결된 대본워커가 없습니다. 작업할 컴퓨터에서 대본워커를 실행한 뒤 다시 연결하세요.')
        } catch (error) { if (alive.current) setMessage(error instanceof Error ? error.message : '연결 조회 실패') }
    }, [api])
    useEffect(() => { void refresh(); const timer = setInterval(() => void refresh(), 20000); return () => clearInterval(timer) }, [refresh])
    const relay = useCallback(async (request: { path: string; method: string; body?: unknown; content_type?: string }): Promise<Reply> => {
        const run = async () => {
            const created = await api(endpoint, { method: 'POST', body: JSON.stringify({ ...request, worker_id: workerId }) })
            const deadline = Date.now() + 125000
            while (Date.now() < deadline && alive.current) {
                await new Promise(resolve => setTimeout(resolve, 900))
                let result
                for (let attempt = 0; ; attempt++) {
                    try { result = await api(endpoint + '?id=' + encodeURIComponent(created.id)); break }
                    catch (error) {
                        const status = (error as Error & { status?: number }).status
                        if (status === 404) throw new Error('웹·워커 요청의 응답을 찾지 못했습니다. Database 연결 상태와는 별개입니다. 작업 이력을 다시 확인하세요.')
                        if (attempt >= 2 || status === 401 || status === 403) throw error
                        await new Promise(resolve => setTimeout(resolve, 800 * (attempt + 1)))
                    }
                }
                if (result.state === 'completed') return result.response as Reply
                if (result.state === 'failed') throw new Error(result.error || '요청 응답 확인 실패')
            }
            throw new Error('응답 대기 시간이 지났습니다. 작업 이력에서 실제 반영 여부를 확인하세요. 같은 생성 요청을 반복하지 마세요.')
        }
        const key = workerId + request.path
        if (request.method !== 'GET') return run()
        const existing = pendingGets.current.get(key)
        if (existing) return existing
        const promise = run().finally(() => pendingGets.current.delete(key))
        pendingGets.current.set(key, promise)
        return promise
    }, [api, workerId])
    useEffect(() => {
        const onMessage = async (event: MessageEvent) => {
            if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow || event.data?.channel !== 'script-worker-request' || event.data.session !== connection.current) return
            const { id, path, method, body, content_type, session } = event.data
            try {
                const response = await relay({ path, method, body, content_type })
                if (alive.current && connection.current === session) frame.current?.contentWindow?.postMessage({ channel: 'script-worker-reply', session, id, response }, window.location.origin)
            } catch (error) {
                const detail = error instanceof Error ? error.message : '대본워커 연결 실패'
                if (alive.current && connection.current === session) {
                    setMessage(detail)
                    frame.current?.contentWindow?.postMessage({ channel: 'script-worker-reply', session, id, error: detail }, window.location.origin)
                }
            }
        }
        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
    }, [relay])
    const connect = async () => {
        setLoading(true); setMessage('대본워커 작업 화면을 불러오고 있습니다.')
        try {
            const response = await relay({ path: '/', method: 'GET' })
            if (response.status !== 200) throw new Error('작업 화면을 불러오지 못했습니다.')
            const session = crypto.randomUUID()
            connection.current = session
            // Install transport before the console's scripts. No local token enters this page.
            setHtml(prepareScriptWorkerDocument(response.body).replace('<head>', '<head><script>' + transport.replace('__SCRIPT_WEB_ORIGIN__', JSON.stringify(window.location.origin)).replace('__SCRIPT_WEB_SESSION__', JSON.stringify(session)) + '</script>'))
            setMessage('연결됨 · 웹에서 생성·검토·수정·단계별 확정이 가능합니다. 실제 작업은 선택한 컴퓨터가 수행합니다.')
        } catch (error) { setMessage(error instanceof Error ? error.message : '연결 실패') }
        finally { setLoading(false) }
    }
    return <section className="space-y-3 p-4 text-gray-100">
        <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-bold">대본워커</h1>
            <label className="flex items-center gap-2 text-sm">작업 컴퓨터
                <select disabled={loading} aria-label="대본워커 컴퓨터" value={workerId} onChange={e => { connection.current = ''; setWorkerId(e.target.value); setHtml('') }} className="rounded border border-white/20 bg-[#161a22] p-2">
                    <option value="">선택하세요</option>
                    {workers.map(w => <option key={w.worker_id} value={w.worker_id}>{w.label} · {w.online ? '연결 가능' : '연결 대기'}</option>)}
                </select>
            </label>
            <button disabled={loading || !workers.some(w => w.worker_id === workerId && w.online)} onClick={() => void connect()} className="rounded bg-blue-600 px-4 py-2 text-sm disabled:opacity-40">{loading ? '연결 중…' : html ? '화면 다시 연결' : '작업 화면 열기'}</button>
            <button onClick={() => void refresh()} className="rounded border border-white/20 px-3 py-2 text-sm">연결 확인</button>
        </div>
        <p role="status" aria-live="polite" className="text-sm text-gray-300">{message}</p>
        {html && <iframe ref={frame} title="대본워커 작업 화면" srcDoc={html} sandbox="allow-scripts allow-same-origin allow-downloads allow-modals" className="h-[calc(100vh-13rem)] min-h-[640px] w-full rounded-xl border border-white/10 bg-[#10141b]" />}
    </section>
}

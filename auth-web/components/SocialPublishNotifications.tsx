'use client'
import {useEffect,useState} from 'react'
import {startVisiblePolling,pollingSessionAllowed,denyPollingSession} from '@/lib/stdVisiblePolling'
const names:Record<string,string>={youtube:'유튜브',instagram:'인스타 릴스',facebook:'페이스북 페이지',threads:'스레드',tiktok:'틱톡',commerce:'상품 등록·홍보'}

export default function SocialPublishNotifications({headers}:{headers:Record<string,string>}){
    const [items,setItems]=useState<any[]>([])
    const headerKey=JSON.stringify(headers)
    useEffect(()=>{
        const requestHeaders=JSON.parse(headerKey)
        setItems([])
        if(!pollingSessionAllowed(requestHeaders))return
        let active=true
        const stop=startVisiblePolling(async signal=>{
            const response=await fetch('/api/commerce/social/notifications',{headers:requestHeaders,signal,cache:'no-store'})
            if(response.status===401||response.status===403)throw denyPollingSession(requestHeaders)
            if(!response.ok)throw Error('게시 알림 조회 실패')
            const data=await response.json()
            if(active&&!signal.aborted)setItems((data.items||[]).filter((v:any)=>!v.read_at))
        },60000)
        const update=()=>stop.refresh()
        window.addEventListener('air:social-updated',update)
        return()=>{active=false;stop();window.removeEventListener('air:social-updated',update)}
    },[headerKey])
    if(!items.length)return null
    return<aside aria-label="게시·통합 판매 알림" aria-live="polite" className="fixed bottom-4 right-4 z-50 max-h-[45vh] w-[min(24rem,calc(100vw-2rem))] space-y-2 overflow-y-auto rounded-xl border border-violet-400/30 bg-[#191c28] p-4 shadow-xl"><p className="font-semibold">게시 알림 · {items.length}건</p>{items.slice(0,3).map(v=><article key={v.id} className="space-y-2 border-t border-white/10 pt-3 text-sm"><p>{(names[v.channel]||'유튜브')+' · '+(v.state==='completed'?'결과 확인 완료':['needs_input','action_required','needs_reconcile'].includes(v.state)?'확인 필요':'게시 오류')} · {v.title}</p>{v.privacy&&<p>{v.privacy==='private'?'비공개':v.privacy==='unlisted'?'일부 공개':'전체 공개'}</p>}<p className="text-xs text-gray-400">{v.detail}</p><div className="flex gap-4">{v.permalink&&<a href={v.permalink} target="_blank" rel="noreferrer" className="text-violet-300 underline">{v.channel==='commerce'?'통합 결과 보기':'영상 열기'}</a>}<button type="button" className="text-gray-300" onClick={()=>{void fetch('/api/commerce/social/notifications/read',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({id:v.id})}).then(r=>{if(r.ok)setItems(current=>current.filter(n=>n.id!==v.id))})}}>알림 확인</button></div></article>)}</aside>
}

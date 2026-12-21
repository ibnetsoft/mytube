'use client'
import {useEffect,useState} from 'react'

export default function SocialPublishNotifications({headers}:{headers:Record<string,string>}){
    const [items,setItems]=useState<any[]>([])
    useEffect(()=>{let active=true;const load=()=>{void fetch('/api/commerce/social/notifications',{headers,cache:'no-store'}).then(async r=>{if(!r.ok)return;const data=await r.json();if(active)setItems(data.items.filter((v:any)=>!v.read_at))}).catch(()=>{})};load();const timer=setInterval(load,15000);return()=>{active=false;clearInterval(timer)}},[headers])
    if(!items.length)return null
    return<aside aria-label="유튜브 게시 알림" aria-live="polite" className="fixed bottom-4 right-4 z-50 max-h-[45vh] w-[min(24rem,calc(100vw-2rem))] space-y-2 overflow-y-auto rounded-xl border border-violet-400/30 bg-[#191c28] p-4 shadow-xl"><p className="font-semibold">게시 알림 · {items.length}건</p>{items.slice(0,3).map(v=><article key={v.id} className="space-y-2 border-t border-white/10 pt-3 text-sm"><p>{v.state==='completed'?'유튜브 업로드·결과 확인 완료':v.state==='needs_reconcile'?'유튜브 접수 결과 확인 필요':'유튜브 게시 오류'} · {v.title}</p>{v.privacy&&<p>{v.privacy==='private'?'비공개':v.privacy==='unlisted'?'일부 공개':'전체 공개'}</p>}<p className="text-xs text-gray-400">{v.detail}</p><div className="flex gap-4">{v.permalink&&<a href={v.permalink} target="_blank" rel="noreferrer" className="text-violet-300 underline">영상 열기</a>}<button type="button" className="text-gray-300" onClick={()=>{void fetch('/api/commerce/social/notifications/read',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({id:v.id})}).then(r=>{if(r.ok)setItems(current=>current.filter(n=>n.id!==v.id))})}}>알림 확인</button></div></article>)}</aside>
}

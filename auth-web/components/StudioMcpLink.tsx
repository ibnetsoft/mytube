'use client'
import {useCallback,useEffect,useState} from 'react'

export default function StudioMcpLink({request,headers}:{request:typeof fetch;headers?:Record<string,string>}){
    const [linked,setLinked]=useState<boolean|null>(null),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false)
    const endpoint='https://studio.airing.work/mcp'
    const refresh=useCallback(async(signal:AbortSignal)=>{
        const res=await request('/api/std/mcp-link',{headers,cache:'no-store',signal})
        if(!res.ok)throw Error('ChatGPT 연결 상태를 불러오지 못했습니다.')
        const data=await res.json()
        if(!signal.aborted)setLinked(data.linked)
    },[request,headers])
    useEffect(()=>{const ctl=new AbortController();refresh(ctl.signal).catch(e=>{if(!ctl.signal.aborted)setNotice(e.message)});return ()=>ctl.abort()},[refresh])
    async function revoke(){
        setBusy(true)
        try{
            const res=await request('/api/std/mcp-link',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({action:'disconnect'})})
            if(!res.ok)throw Error('연결을 해제하지 못했습니다.')
            setLinked(false);setNotice('ChatGPT 연결을 해제했습니다. 저장한 예약은 웹에서 관리할 수 있습니다.')
        }catch(e){setNotice((e as Error).message)}finally{setBusy(false)}
    }
    return <details className="rounded-lg border border-white/15 px-4 py-3"><summary className="cursor-pointer font-semibold">내 ChatGPT 연결{linked===true?' · 연결됨':''}</summary>
        <p className="my-3 text-sm text-slate-300">ChatGPT 플러그인의 ＋ 메뉴에서 ‘Add custom MCP server’를 선택하세요. 아래 주소와 OAuth 인증을 선택한 뒤 AIR Studio에 로그인하면 채팅으로 제작을 예약할 수 있습니다.</p>
        <code className="select-all break-all">{endpoint}</code>
        <div className="mt-3 flex flex-wrap gap-4 text-sm"><a className="underline" href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer">ChatGPT 플러그인 열기</a>{linked&&<button className="underline" disabled={busy} onClick={revoke}>ChatGPT 연결 해제</button>}</div><p role="status" className="text-sm">{notice}</p>
    </details>
}

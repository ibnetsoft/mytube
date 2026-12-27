'use client'
import {useEffect,useState} from 'react'

export default function AuthorizeChatGPT(){
    const [owner,setOwner]=useState(''),[scope,setScope]=useState(''),[error,setError]=useState(''),[login,setLogin]=useState(false),[busy,setBusy]=useState(true)
    async function submit(action:'review'|'allow'|'deny'){
        setBusy(true);setError('')
        try{
            const token=localStorage.getItem('std_session_token')
            const response=await fetch('/api/std/mcp-link',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify({action,expectedOwner:owner,query:location.search.slice(1)})})
            if(response.status===401){setLogin(true);setOwner('');return}
            const data=await response.json()
            if(!response.ok)throw Error(data.error||'연결 요청을 확인해 주세요.')
            setLogin(false)
            if(data.redirect){location.assign(data.redirect);return}
            setOwner(data.owner);setScope(data.scope)
        }catch(e){setOwner('');setError(e instanceof Error?e.message:'연결 요청을 열지 못했습니다.')}
        finally{setBusy(false)}
    }
    useEffect(()=>{void submit('review')},[])
    return <main className="min-h-screen bg-slate-950 p-6 pt-20 text-white"><section className="mx-auto max-w-lg space-y-6 rounded-2xl border border-white/15 bg-slate-900 p-7">
        <h1 className="text-2xl font-bold">ChatGPT에 AIR Studio 연결</h1>
        {owner&&<><p><strong>{owner}</strong> 계정에 다음 권한을 허용합니다.</p><ul className="list-disc space-y-2 pl-5"><li>영상 카테고리, 내 유튜브 채널, 웹 제작 예약과 최근 회차 조회</li>{scope.split(' ').includes('studio.schedule')&&<li>매일 영상 제작과 유튜브 공개 예약 설정·중지, 오늘 회차 제작 시작</li>}</ul><p className="text-sm text-slate-300">새 연결을 승인하면 이 AIR Studio 계정의 기존 ChatGPT 연결을 교체합니다. 웹 자동 제작 설정에서 언제든 해제할 수 있습니다.</p>
        <div className="flex gap-4"><button disabled={busy} className="rounded-lg bg-teal-700 px-5 py-2" onClick={()=>void submit('allow')}>연결 허용</button><button disabled={busy} onClick={()=>void submit('deny')}>취소</button></div></>}
        {login&&<><p>새 탭에서 AIR Studio에 로그인한 뒤 이 화면으로 돌아오세요.</p><a className="underline" href="/std" target="_blank" rel="noreferrer">AIR Studio 로그인</a></>}
        {(login||error)&&<button className="ml-4 underline" disabled={busy} onClick={()=>void submit('review')}>로그인·연결 요청 다시 확인</button>}
        <p role="status">{busy?'계정 확인 중…':error}</p>
    </section></main>
}

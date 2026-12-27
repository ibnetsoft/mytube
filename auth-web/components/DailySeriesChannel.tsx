'use client'
import {useState,useEffect} from 'react'
import type {DailySeries} from '@/lib/dailySeries'
export default function DailySeriesChannel({item,request,headers}:{item:DailySeries;request:typeof fetch;headers?:Record<string,string>}){
    const [accounts,setAccounts]=useState<Record<string,boolean>>({}),[busy,setBusy]=useState(false),[message,setMessage]=useState('')
    const [ledger,setLedger]=useState<{registered:number;lastRelease:string|null}|null>(null)
    useEffect(()=>{const ctl=new AbortController();setMessage('');setLedger(null)
        request('/api/std/daily-series/channel?series='+encodeURIComponent(item.id),{headers,cache:'no-store',signal:ctl.signal}).then(async r=>{
            if(!r.ok)throw Error('채널 연결 상태 조회 실패')
            const data=await r.json();if(!ctl.signal.aborted){setAccounts(data.channels);setLedger(data)}
        }).catch(e=>{if(!ctl.signal.aborted)setMessage(e.message)});return ()=>ctl.abort()
    },[request,headers,item.channel,item.id])
    async function connect(){
        setBusy(true);setMessage('')
        try{
            const r=await request('/api/std/daily-series/channel',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({series:item.id,channel:item.channel})}),b=await r.json()
            if(!r.ok)throw Error(b.error);location.assign(b.url)
        }catch(e){setMessage((e as Error).message);setBusy(false)}
    }
    return <div className="rounded border border-white/15 p-3 text-sm"><strong>{item.name} · 서버 업로드 권한</strong>
        <div className="my-2">{item.channel} · {accounts[item.channel]===true?'연결됨':accounts[item.channel]===false?'연결 필요':'조회 중'}</div>
        {ledger&&ledger.registered>0&&<p className="mb-2">서버에 보관한 기존 등록 회차 {ledger.registered}편 · 마지막 공개일 {ledger.lastRelease}</p>}
        <button type="button" disabled={busy} className="underline" onClick={connect}>{accounts[item.channel]?'채널 다시 연결':'이 예약의 유튜브 채널 연결'}</button>
        <p role="status">{message}</p></div>
}

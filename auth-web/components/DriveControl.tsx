'use client'

import {useState} from 'react'
import type {CenterData} from '@/lib/productionCenter'

const size=(n:number)=>n===0?'0 B':n>=2**30?(n/2**30).toFixed(1)+' GiB':n>=2**20?(n/2**20).toFixed(1)+' MiB':Math.ceil(n/1024)+' KiB'
const stamp=(n:number)=>new Date(n).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const status={off:'자동 정리 꺼짐',idle:'자동 관리 중',unverified:'정리 보류 · 설정 확인 필요',deferred:'정규 작업 우선 · 정리 대기'}
type Props={data:CenterData,stale:boolean,request:typeof fetch,refresh:()=>Promise<void>}

export default function DriveControl({data,stale,request,refresh}:Props){
    const [pending,setPending]=useState(false)
    const [error,setError]=useState('')
    const policy=data.drivePolicy
    const drive=data.snapshot?.drive
    const last=drive?.last
    const applied=!!(policy&&drive&&policy.revision===drive.revision)
    async function update(enabled:boolean){
        setPending(true)
        setError('')
        try {
            const response=await request('/api/admin/production-center',{method:'PUT',headers:{'Content-Type':'application/json'},
                body:JSON.stringify({id:'drive',enabled,revision:policy?.revision??0})})
            if(!response.ok) throw Error()
            await refresh()
        }catch{setError('변경 결과를 확인하지 못했습니다. 새로고침 후 다시 확인하세요.')}
        finally{setPending(false)}
    }
    return <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h3 className="font-bold">제작 PC 저장 공간</h3>
                <p role="status" className="mt-1 text-xs text-slate-300">{stale?'최신 PC 기록 대기':!drive?'드라이브 정보 대기':!policy||drive.state==='unverified'?status.unverified:applied?status[drive.state]:'설정 저장됨 · 다음 PC 동기화 대기'}</p>
            </div>
            <button type="button" disabled={pending||(!policy?.enabled&&stale)} aria-pressed={!!policy?.enabled}
                className="rounded-lg border border-sky-400/40 bg-sky-500/10 px-4 py-2 text-xs font-bold text-sky-200 disabled:opacity-50"
                onClick={()=>void update(!policy?.enabled)}>{pending?'저장 중…':policy?.enabled?'자동 정리 끄기':'자동 정리 켜기'}</button>
        </div>
        {error&&<p role="alert" className="text-amber-200">{error}</p>}
        <div className="grid gap-3 md:grid-cols-3">{drive?.volumes.map(v=>{
            const free=v.free/2**30
            const tone=free<20?'bg-rose-400':free<50?'bg-amber-400':'bg-sky-400'
            return <article key={v.letter} className="rounded-2xl border border-white/10 bg-slate-900 p-4">
                <div className="flex items-center justify-between gap-2"><b>{v.letter} 드라이브</b>
                    <span className="text-xs text-slate-300">{v.letter==='G'?'제작 · 자동 관리':'조회 전용'}</span></div>
                <p className="mt-4 text-xl font-bold tabular-nums">{size(v.free)} <span className="text-xs font-normal text-slate-300">남음</span></p>
                <div className="my-3 h-2 overflow-hidden rounded-full bg-slate-700">
                    <div className={'h-full '+tone} style={{width:(100-100*v.free/v.total)+'%'}}/></div>
                <p className="text-xs text-slate-300">{size(v.total-v.free)} 사용 / 전체 {size(v.total)}</p>
            </article>
        })}</div>
        <article className="rounded-2xl border border-white/10 p-4 text-sm leading-6">
            <h4 className="font-bold text-sky-200">G 드라이브 정리 기준</h4>
            <p className="mt-2 text-slate-200">평소 6시간마다 점검합니다. 여유 공간이 50 GiB 미만이면 한 시간 간격으로 7일 이상 지난 임시 웹 빌드 캐시만 회당 최대 3 GiB까지 정리합니다.</p>
            <p className="mt-2 text-slate-300">20 GiB 미만이면 새 예비 제작을 보류합니다. 정규 제작 일정은 유지합니다. 원본·완성 영상, 검수 기록, 대본, 음성, 작업 폴더는 자동 삭제하지 않습니다.</p>
        </article>
        {last&&<p className="text-xs leading-5 text-slate-300">마지막 점검 {stamp(last.scanned)} · 대상 캐시 {size(last.eligible)} · 제외 {last.skipped}건 {last.partial?'· 일부만 점검됨':''}</p>}
        <h4 className="font-bold">최근 자동 정리 내역</h4>
        {!drive?.history.length&&<p className="text-sm text-slate-400">자동으로 정리한 기록이 없습니다.</p>}
        {drive?.history.map(h=><div key={h.scanned} className="flex flex-wrap justify-between gap-2 border-t border-white/10 pt-3 text-xs">
            <span>{stamp(h.scanned)} · 캐시 파일 {h.count}개</span><b className="text-emerald-300">{size(h.removed)} 정리</b>
        </div>)}
    </div>
}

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
    const uploads=data.snapshot?.uploads
    const uploadPolicy=data.uploadPolicy
    const enabledUploads=!!uploadPolicy?.enabled
    async function update(enabled:boolean,id:'drive'|'uploads'='drive'){
        if(id==='uploads'&&enabled&&!window.confirm('앞으로 업로드가 확인된 회차의 원본과 완성본을 PC에서 영구 삭제합니다. 계속할까요?'))return
        setPending(true)
        setError('')
        try {
            const response=await request('/api/admin/production-center',{method:'PUT',headers:{'Content-Type':'application/json'},
                body:JSON.stringify({id,enabled,revision:(id==='drive'?policy:uploadPolicy)?.revision??0})})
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
                    <span className="text-xs text-slate-300">{v.letter==='G'?'제작 · 자동 관리':v.letter==='D'?'한·일 반전극':'조회 전용'}</span></div>
                <p className="mt-4 text-xl font-bold tabular-nums">{size(v.free)} <span className="text-xs font-normal text-slate-300">남음</span></p>
                <div className="my-3 h-2 overflow-hidden rounded-full bg-slate-700">
                    <div className={'h-full '+tone} style={{width:(100-100*v.free/v.total)+'%'}}/></div>
                <p className="text-xs text-slate-300">{size(v.total-v.free)} 사용 / 전체 {size(v.total)}</p>
            </article>
        })}</div>
        <article className="rounded-2xl border border-white/10 p-4 text-sm leading-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h4 className="font-bold text-sky-200">유튜브 업로드 후 자동 삭제</h4>
                <button type="button" aria-pressed={enabledUploads} disabled={pending||(!enabledUploads&&stale)}
                    onClick={()=>void update(!enabledUploads,'uploads')}
                    className="rounded-lg border border-amber-300/40 bg-amber-400/10 px-4 py-2 text-xs font-bold text-amber-100 disabled:opacity-50">
                    {enabledUploads?'영상 자동 삭제 끄기':'영상 자동 삭제 켜기'}
                </button>
            </div>
            <p className="mt-2 text-slate-200">설정 이후 업로드와 처리 완료가 확인된 회차의 원본·음성·편집 파일·완성 영상을 PC에서 영구 삭제합니다. 예약 공개도 포함합니다.</p>
            <p className="mt-1 text-slate-300">회차 전용 폴더만 정리합니다. 한·일판은 양쪽 등록 후, 결심트래블은 네이버 게시까지 확인한 뒤 정리합니다. 증빙과 공용 자료는 보존합니다.</p>
            <p role="status" className="mt-3 text-xs text-sky-200">
                {stale?'최신 PC 기록 대기':!uploads||uploads.state==='unverified'?'PC 확인 대기':uploadPolicy?.revision!==uploads.revision?'설정 저장됨 · 다음 PC 동기화 대기':
                    uploads.state==='off'?'영상 자동 삭제 꺼짐':uploads.state==='deferred'?'예약 작업 우선 · 정리 대기':'영상 자동 삭제 켜짐'}
                {uploads?.waiting ? ' · 확인 대기 '+uploads.waiting+'건':''}
            </p>
            {uploads?.history.map(h=><div key={h.at} className="mt-2 flex flex-wrap justify-between gap-2 border-t border-white/10 pt-2 text-xs">
                <span>{stamp(h.at)} · 제작 파일 {h.count}개</span><b className="text-emerald-300">{size(h.removed)} 삭제</b>
            </div>)}
        </article>
        <article className="rounded-2xl border border-white/10 p-4 text-sm leading-6">
            <h4 className="font-bold text-sky-200">G 드라이브 캐시 정리 기준</h4>
            <p className="mt-2 text-slate-200">평소 6시간마다 점검합니다. 여유 공간이 50 GiB 미만이면 한 시간 간격으로 7일 이상 지난 임시 웹 빌드 캐시만 회당 최대 3 GiB까지 정리합니다.</p>
            <p className="mt-2 text-slate-300">20 GiB 미만이면 새 예비 제작을 보류합니다. 정규 제작 일정은 유지합니다. 영상 자동 삭제는 위의 별도 설정을 따릅니다.</p>
        </article>
        {last&&<p className="text-xs leading-5 text-slate-300">마지막 점검 {stamp(last.scanned)} · 대상 캐시 {size(last.eligible)} · 제외 {last.skipped}건 {last.partial?'· 일부만 점검됨':''}</p>}
        <h4 className="font-bold">최근 캐시 정리 내역</h4>
        {!drive?.history.length&&<p className="text-sm text-slate-400">자동으로 정리한 기록이 없습니다.</p>}
        {drive?.history.map(h=><div key={h.scanned} className="flex flex-wrap justify-between gap-2 border-t border-white/10 pt-3 text-xs">
            <span>{stamp(h.scanned)} · 캐시 파일 {h.count}개</span><b className="text-emerald-300">{size(h.removed)} 정리</b>
        </div>)}
    </div>
}

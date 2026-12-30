'use client'
import {useCallback,useEffect,useState} from 'react'
import DailyFortunePanel from './DailyFortunePanel'
import {ENGLISH_EDITIONS,ENGLISH_TARGET_DEFAULT,englishDefaults,type EnglishEdition} from '@/lib/englishFortuneContract'
const button='rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold disabled:opacity-40',field='rounded-lg border border-white/15 bg-[#10151e] px-3 py-2 text-sm'
export default function EnglishFortunePanel({headers}:{headers:Record<string,string>}){
    const [edition,setEdition]=useState<EnglishEdition>('tarot_en'),[connection,setConnection]=useState<any>(null),[handle,setHandle]=useState(ENGLISH_TARGET_DEFAULT),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(''),[version,setVersion]=useState(0),[diagnostics,setDiagnostics]=useState<any>(null)
    const api=useCallback(async(path:string,body?:any,which:EnglishEdition='tarot_en')=>{const r=await fetch('/api/std/daily-english-fortune/'+path+'?edition='+which,{method:body?'POST':'GET',headers,body:body?JSON.stringify({...body,edition:which}):undefined}),v=await r.json();if(!r.ok)throw Error(v.error||'영어 운세 설정을 확인하세요.');return v},[headers])
    const refresh=useCallback(async()=>{const state=await api('state');setConnection(state.channels.find((c:any)=>c.id==='youtube'));setDiagnostics(state);return state},[api])
    useEffect(()=>{let active=true;void api('state').then(v=>{if(active){setConnection(v.channels.find((c:any)=>c.id==='youtube'));setDiagnostics(v)}}).catch(e=>{if(active)setError(e.message)});const result=new URLSearchParams(window.location.search).get('english_oauth');if(result)setMessage(result==='connected'?'영어 운세용 채널이 연결됐습니다. ID·핸들을 확인하고 예약을 저장하세요.':'영어 운세 채널 연결에 실패했습니다. 요청한 핸들과 승인 시간을 확인하세요.');return()=>{active=false}},[api])
    async function run(task:()=>Promise<void>){if(busy)return;setBusy(true);setError('');try{await task()}catch(e:any){setError(e.message)}finally{setBusy(false)}}
    const account=connection?.account,connected=!!account?.app_current
    return <section className="space-y-6" aria-label="영어 타로 별자리 자동 게시">
        <h2 className="text-xl font-bold">영어 타로·별자리 · 별도 채널</h2>
        <p className="text-sm text-slate-400">기존 띠별 운세의 채널·설정·이력과 분리됩니다. 영어 타로와 별자리는 이 화면에서 연결한 유튜브 채널을 함께 사용하며 각각 제작·예약합니다.</p>
        {error&&<p role="alert" className="rounded-xl border border-red-400/30 p-3 text-red-200">{error}</p>}{message&&<p role="status" className="rounded-xl border border-teal-400/30 p-3 text-teal-200">{message}</p>}
        <div className="space-y-3 rounded-xl border border-white/10 p-4">
            <label className="grid max-w-md gap-2 text-sm">영어 운세 게시 채널 핸들<input aria-label="영어 운세 채널 핸들" className={field} value={handle} onChange={e=>setHandle(e.target.value.trim())}/></label>
            <p className="text-sm">{connected?`${account.name} · ${account.username} · ${account.id}`:'영어 운세용 유튜브 채널 연결이 필요합니다.'}</p>
            {diagnostics?.oauth_requests?.[0]&&<p className="text-xs text-slate-400">최근 연결 요청: {diagnostics.oauth_requests[0].requested_at} · 유효기한: {diagnostics.oauth_requests[0].expires_at} · 사용: {diagnostics.oauth_requests[0].used?'예':'아니요'} · {diagnostics.oauth_requests[0].expired?'유효기간 경과':'유효기간 내'}{diagnostics.oauth_result?` · 콜백: ${diagnostics.oauth_result.reason} (${diagnostics.oauth_result.at})`:''}</p>}
            <div className="flex flex-wrap gap-3"><button type="button" className={button} disabled={busy||!connection} onClick={()=>void run(async()=>{const r=await api('oauth/start',{handle,expected_app_revision:connection.app?.revision||0});window.location.assign(r.url)})}>{connected?'영어 운세 채널 다시 연결':'영어 운세 유튜브 채널 연결'}</button><button type="button" className={button} disabled={busy} onClick={()=>void run(async()=>{await refresh();setVersion(v=>v+1)})}>연결 상태 새로고침</button></div>
            {connected&&!diagnostics?.retired&&<button type="button" className={button} disabled={busy||account.username?.toLowerCase()!==handle.toLowerCase()} onClick={()=>void run(async()=>{
                const completed:string[]=[]
                for(const which of ENGLISH_EDITIONS){const current=await api('state',undefined,which),a=current.channels.find((c:any)=>c.id==='youtube')?.account;if(!a?.app_current||a.id!==account.id||a.username.toLowerCase()!==handle.toLowerCase())throw Error('영어 운세 연결이 바뀌었습니다. 다시 확인하세요.');await api('configure',{expected_revision:current.revision,settings:{...englishDefaults(which),enabled:true,channels:['youtube']},expected_channel_id:a.id,expected_handle:a.username,expected_account_revision:a.revision},which);completed.push(which);setMessage(completed.map(v=>v==='tarot_en'?'타로':'별자리').join(' · ')+' 매일 20:00 한국 시간 공개 예약 저장 완료')}
                setVersion(v=>v+1)
            })}>두 영상 매일 20:00 공개 예약 시작</button>}
        </div>
        {diagnostics?.retired&&<p className="rounded-xl border border-amber-300/30 p-4 text-sm">사용자 요청으로 타로·별자리 자동 제작과 업로드를 중지했습니다. 영어 말씀 · 매일 게시에서 새 예약을 확인하세요.</p>}
        <div className="flex gap-3"><button type="button" className={button} onClick={()=>setEdition('tarot_en')}>Tarot · 타로</button><button type="button" className={button} onClick={()=>setEdition('horoscope_en')}>Horoscope · 별자리</button></div>
        <DailyFortunePanel key={edition+':'+version} edition={edition} headers={headers}/>
    </section>
}

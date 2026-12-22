'use client'
import {useEffect,useState} from 'react'
/** Authenticate the URL request; never forward account headers to storage. */
export default function ForeignShortsVideo({endpoint,headers,downloadName,landscape=false}:{endpoint:string;headers:Record<string,string>;downloadName?:string;landscape?:boolean}){
 const [source,setSource]=useState(''),[error,setError]=useState(''),[revision,setRevision]=useState(0),key=JSON.stringify(headers)
 useEffect(()=>{
  const controller=new AbortController();setSource('');setError('')
  void fetch(endpoint+'&delivery=url',{headers:JSON.parse(key),cache:'no-store',signal:controller.signal}).then(async r=>{
   const data=await r.json();if(!r.ok||!data.url)throw Error(data.error||'미리보기 재생 주소를 확인하세요.')
   const url=new URL(data.url,window.location.href);if(url.origin!==window.location.origin&&url.protocol!=='https:')throw Error('재생 주소를 확인하세요.')
   if(!controller.signal.aborted)setSource(url.href)
  }).catch(e=>{if(!controller.signal.aborted)setError(e.message)})
  return()=>controller.abort()
 },[endpoint,key,revision])
 async function download(){try{const r=await fetch(endpoint+'&delivery=url&download=1',{headers,cache:'no-store'}),data=await r.json();if(!r.ok||!data.url)throw Error('다운로드 주소를 확인하세요.');const a=document.createElement('a');a.href=data.url;a.download=downloadName||'shorts.mp4';a.rel='noreferrer';a.click()}catch(e){setError((e as Error).message)}}
 return <div className="space-y-2"><video controls preload="metadata" src={source||undefined} onError={()=>setError('재생 주소가 만료되었거나 연결을 확인해야 합니다.')} className={`mx-auto max-h-[600px] w-full ${landscape?'aspect-video max-w-5xl':'max-w-md'} rounded-xl bg-black`}/>{downloadName&&source&&<button type="button" onClick={()=>void download()} className="text-sm text-sky-200 underline">최종 MP4 다운로드</button>}{error&&<p role="alert" className="text-sm text-amber-200">{error} <button type="button" onClick={()=>setRevision(r=>r+1)} className="underline">재생 주소 새로고침</button></p>}</div>
}

'use client'
import {useState} from 'react'
import {chatDisplayText} from '@/lib/stdAiChatDisplay'

export function StdAiChatDelivery({task,api,onChange,onRegistered}:{task:any;api:(path:string,body?:any)=>Promise<any>;onChange:(data:any)=>void;onRegistered:(data:any)=>void}){
 const [pending,setPending]=useState(false),[error,setError]=useState(''),[preview,setPreview]=useState<any>(null)
 if(task.state!=='completed'||!['script_generate','image_generate'].includes(task.mode))return null
 const delivered=task.delivery||{},image=task.mode==='image_generate'
 const href=(p:string,n:number)=>'/std?'+new URLSearchParams({tab:'subtitle_vrew',projectId:p,scene:String(n)})
 const commit=async(info:any)=>{
  setPending(true);setError('')
  try{
   const data=await api('/requests/'+task.id+'/'+(image?'register-image':'register-project'),{expected_attempt:task.attempt,...(image?{expected_revision:info?.revision||null,replace:Boolean(info?.has_image)}:{})})
   onChange(data);setPreview(null)
   const next=data.tasks?.[task.id]?.delivery
   if(next?.project_id)onRegistered(next)
  }catch(e){setError(e instanceof Error?e.message:'등록에 실패했습니다.');setPreview(null)}finally{setPending(false)}
 }
 const prepare=async()=>{
  setPending(true);setError('')
  try{
   const info=await api('/requests/'+task.id+'/delivery')
   if(image&&info.has_image&&!info.registered){setPreview(info);return}
   await commit(info)
  }catch(e){setError(e instanceof Error?e.message:'등록 정보를 확인하지 못했습니다.')}finally{setPending(false)}
 }
 return <section aria-label="웹 프로젝트 등록" className="mt-3 rounded border border-cyan-400/25 p-2 text-xs">
  <p className="mb-2 text-slate-300">{delivered.registered?'웹 프로젝트에 등록된 결과입니다.':image?'이 이미지를 원본 대본의 웹 씬에 연결합니다.':'대본과 완료된 씬 이미지를 새 웹 프로젝트에 등록합니다.'}</p>
  <div className="flex flex-wrap gap-2">
   {!delivered.registered&&<button disabled={pending} onClick={()=>void prepare()} className="rounded bg-cyan-700 px-3 py-2 disabled:opacity-40">{pending?'등록 확인 중…':image?(delivered.project_id?'프로젝트 씬에 이미지 등록':'대본·이미지 프로젝트 등록'):'웹 프로젝트 등록'}</button>}
   {delivered.project_id&&<a href={href(delivered.project_id,delivered.scene_number||1)} target="_blank" rel="noopener noreferrer" className="rounded border border-cyan-400/40 px-3 py-2 text-cyan-200">씬 편집기 열기</a>}
  </div>
  {preview&&<div role="dialog" aria-label="씬 이미지 선택 확인" className="mt-2 rounded bg-slate-900 p-2"><p>씬 {preview.scene_number}의 기존 이미지를 보관하고 이 이미지를 선택할까요?</p><button disabled={pending} onClick={()=>void commit(preview)} className="mr-3 mt-2 rounded bg-cyan-700 px-3 py-1">보관 후 선택</button><button disabled={pending} onClick={()=>setPreview(null)}>취소</button></div>}
  {error&&<p role="alert" className="mt-2 text-amber-200">{chatDisplayText(error)} 다시 등록해도 같은 프로젝트를 확인합니다.</p>}
 </section>
}

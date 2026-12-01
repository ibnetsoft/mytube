'use client'

import { useEffect, useMemo, useReducer } from 'react'
import type { StdPanelComposition } from '@/lib/stdPanelComposition'

export type PanelSceneSource = { image_url:string|null; source_asset_id:string|null; source_fingerprint:string|null; composition:StdPanelComposition|null; revision:string|null; stale_source?:boolean }
type Entry = { abort:AbortController; info?:PanelSceneSource; url?:string; error?:string }
export type PanelSourceRequest = { number:number; key:string }

export function useScenePanelSources(projectId:string, headers:Record<string,string>, requests:PanelSourceRequest[]) {
    const cache=useMemo(()=>new Map<string,Entry>(),[projectId,headers])
    const [,refresh]=useReducer((n:number)=>n+1,0)
    const serialized=JSON.stringify(requests)
    useEffect(()=>{
        const targets:PanelSourceRequest[]=JSON.parse(serialized)
        const keys=new Set(targets.map(r=>r.key))
        for(const [key,entry] of cache) {
            if(keys.has(key))continue
            entry.abort.abort()
            if(entry.url)URL.revokeObjectURL(entry.url)
            cache.delete(key)
        }
        for(const {key,number} of targets) {
            if(cache.has(key))continue
            const entry:Entry={abort:new AbortController()}
            cache.set(key,entry)
            const {signal}=entry.abort
            async function read(){
                const endpoint='/api/std/projects/'+encodeURIComponent(projectId)+'/scene-panels?scene='+number
                const res=await fetch(endpoint,{headers,signal,cache:'no-store'})
                const info=await res.json()
                if(!res.ok)throw Error(info.error||'패널 원화를 조회할 수 없습니다.')
                if(signal.aborted)return
                entry.info=info
                if(!info.image_url && info.source_review_required)throw Error('씬 이미지는 등록되어 있습니다. 원화의 검토 기록과 파일 연결을 확인해 주세요.')
                if(!info.image_url)throw Error('이 씬에 연결된 원화가 없습니다. 이미지를 등록한 뒤 다시 열어 주세요.')
                const url=new URL(info.image_url,window.location.origin)
                if(url.origin!==window.location.origin || !url.pathname.startsWith('/api/std/'))throw Error('씬 원화의 저장 경로를 확인해 주세요.')
                if(info.source_fingerprint)url.searchParams.set('source',info.source_fingerprint)
                let image=await fetch(url,{headers,signal})
                if(!image.ok && url.pathname==='/api/std/assets/gcs-file' && (image.status===413||image.status>=500)) {
                    url.searchParams.set('preview','960')
                    image=await fetch(url,{headers,signal})
                }
                if(!image.ok)throw Error('씬 원화를 불러올 수 없습니다.')
                const blob=await image.blob()
                if(!blob.size || !blob.type.startsWith('image/'))throw Error('이 씬의 원화 파일을 읽을 수 없습니다.')
                if(signal.aborted)return
                entry.info=info; entry.url=URL.createObjectURL(blob)
                refresh()
            }
            void read().catch(e=>{
                if(!signal.aborted){entry.error=e instanceof Error?e.message:'패널 원화 조회 실패';refresh()}
            })
        }
    },[projectId,headers,cache,serialized])
    useEffect(()=>()=>{for(const entry of cache.values()){entry.abort.abort();if(entry.url)URL.revokeObjectURL(entry.url)}cache.clear()},[cache])
    return cache
}

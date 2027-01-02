'use client'
import {useEffect, useState, type ReactNode} from 'react'
import {Sun, Moon, LayoutDashboard,Clapperboard,FolderOpen,CalendarClock,Radio,SlidersHorizontal,MessagesSquare,Settings2,Menu,X,Play,ChevronRight,PanelsTopLeft,PanelsLeftBottom,ShoppingBag,PenTool,FileText} from 'lucide-react'
import ui from './StudioFrame.module.css'

const entries = [
    ['overview','대시보드',LayoutDashboard], ['create','새 영상',Clapperboard], ['shopping_ops','쇼핑쇼츠',ShoppingBag], ['work','내 작업',FolderOpen],
    ['schedule','자동 제작',CalendarClock], ['channels','채널 관리',Radio], ['tools','제작 도구',SlidersHorizontal],
    ['chat','AI 채팅',MessagesSquare], ['account','설정',Settings2],
] as const
export type Section=(typeof entries)[number][0]
export type Destination=Section|'editor'|'template'|'worker'|'suppliers'|'manual'
export const groups={
    schedule:['daily_series','fortune','scripture','english_fortune'],
    channels:['publishing','travel_google'],
    tools:['suppliers'],
    account:['basic','orgchart','history','withdrawal','support','announcements']
}
export type Setting='daily_series'|'fortune'|'scripture'|'english_fortune'|'publishing'|'travel_google'|'suppliers'|'basic'|'orgchart'|'history'|'withdrawal'|'support'|'announcements'
export function initialSetting():Setting {
    if(typeof window==='undefined')return 'basic'
    const q=new URLSearchParams(window.location.search)
    if(q.has('social_oauth'))return 'publishing'
    const id=q.get('settings_tab')
    return id && Object.values(groups).flat().includes(id) ? id as Setting : 'basic'
}
export function sectionFor(id:Setting){
    return (Object.keys(groups) as Array<keyof typeof groups>).find(key=>groups[key].includes(id)) || 'account'
}
const themeKey='air-studio-theme'
export function useStudioTheme(){
    const [theme,setTheme]=useState<'light'|'dark'>('dark')
    useEffect(()=>{
        try {
            if(localStorage.getItem(themeKey)==='light')setTheme('light')
        } catch { /* Storage can be disabled in private browsing. */ }
    },[])
    function toggleTheme(){
        const next=theme==='dark'?'light':'dark'
        setTheme(next)
        try { localStorage.setItem(themeKey,next) } catch { /* Keep the selection in memory. */ }
    }
    return {theme,toggleTheme}
}

export function StudioNav({active,go,account,theme,toggleTheme}:ReturnType<typeof useStudioTheme> & {active:Section;go:(to:Destination)=>void;account:ReactNode}){
    const [expanded,setExpanded]=useState(false)
    const label=theme==='dark'?'라이트 모드로 전환':'다크 모드로 전환'
    const choose=(to:Section)=>{setExpanded(false); go(to)}
    return <aside className={ui.rail} aria-label="제작 공간" data-open={expanded} onKeyDown={e=>{if(e.key==='Escape')setExpanded(false)}}>
        <div className={ui.brandRow}>
            <button type="button" className={ui.brand} onClick={()=>choose('overview')}><i><Play size={17} fill="currentColor"/></i>AIR Studio</button>
            <button type="button" className={ui.theme} onClick={toggleTheme} title={label} aria-label={label}>
                {theme==='dark'?<Sun size={18}/>:<Moon size={18}/>}
            </button>
            <button type="button" className={ui.menu} onClick={()=>setExpanded(v=>!v)} aria-expanded={expanded} aria-controls="studio-menu">
                {entries.find(([id])=>id===active)?.[1]} {expanded?<X size={20}/>:<Menu size={20}/>}
            </button>
        </div>
        <nav id="studio-menu" aria-label="주 메뉴">
            {entries.map(([id,label,Icon])=><button type="button" key={id} aria-current={active===id?'page':undefined} onClick={()=>choose(id)}>
                <Icon size={18} strokeWidth={1.8}/>{label}
            </button>)}
        </nav>
        <div className={ui.account}>{account}</div>
    </aside>
}
export function ToolsHome({go,worker}:{go:(to:Destination)=>void;worker:boolean}){
    const tools=[
        ['manual','토픽 등록','이야기와 참고 자료를 등록하고 제작 방식과 비율을 선택합니다.',FileText],
        ['editor','프로젝트 편집','주제부터 영상과 썸네일까지 선택한 프로젝트를 편집합니다.',PenTool],
        ['template','템플릿','영상에 적용할 자막과 화면 스타일을 관리합니다.',PanelsTopLeft],
        ['suppliers','상품 수집 · 공급처','쇼핑 영상에 사용할 상품과 공급처를 관리합니다.',ShoppingBag],
        ['worker','대본워커','대본 제작 요청과 작업 상태를 확인합니다.',PanelsLeftBottom],
    ] as const
    return <section className={ui.body}>
        <h1>제작 도구</h1><p>프로젝트 편집과 제작에 필요한 도구를 엽니다.</p>
        <div className={ui.toolGrid}>{tools.map(([to,title,description,Icon])=>to==='worker'&&!worker?null:
            <button type="button" key={to} onClick={()=>go(to)}><Icon/><strong>{title}</strong><ChevronRight size={18}/><span>{description}</span></button>)}
            <a href="/std/meme-animation" target="_blank" rel="noreferrer"><Clapperboard/><strong>2D 밈 애니메이션</strong><ChevronRight size={18}/><span>캐릭터의 동작과 자막을 편집하고 영상으로 출력합니다.</span></a>
        </div>
    </section>
}

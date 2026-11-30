'use client'

import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { StdPanelRect, StdScenePanel } from '@/lib/stdPanelComposition'
import { panelDisplayName } from '@/lib/stdPanelComposition'
import { stdUiText } from '@/lib/stdUiText'
import type { SupportedLocale } from '@/lib/i18n'

type RectKind = 'crop' | 'frame'
type Corner = 'nw' | 'ne' | 'sw' | 'se'
type Operation = 'move' | 'draw' | Corner
const corners: Record<Corner, string> = { nw: '왼쪽 위', ne: '오른쪽 위', sw: '왼쪽 아래', se: '오른쪽 아래' }
const handleStyle: Record<Corner, string> = {
    nw: 'left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize',
    ne: 'right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize',
    sw: 'left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize',
    se: 'right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize',
}
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
const minSize = .06

function transformed(r: StdPanelRect, op: Operation, dx: number, dy: number, anchorX: number, anchorY: number): StdPanelRect {
    if (op === 'move') return { ...r, x: clamp(r.x + dx, 0, 1-r.w), y: clamp(r.y + dy, 0, 1-r.h) }
    if (op === 'draw') {
        const endX = clamp(anchorX + dx, 0, 1), endY = clamp(anchorY + dy, 0, 1)
        const w = Math.max(minSize, Math.abs(endX-anchorX)), h = Math.max(minSize, Math.abs(endY-anchorY))
        return { x: clamp(dx < 0 ? anchorX-w : anchorX, 0, 1-w), y: clamp(dy < 0 ? anchorY-h : anchorY, 0, 1-h), w, h }
    }
    const right = r.x + r.w, bottom = r.y + r.h
    const x = op.endsWith('w') ? clamp(r.x + dx, 0, right-minSize) : r.x
    const y = op.startsWith('n') ? clamp(r.y + dy, 0, bottom-minSize) : r.y
    const x2 = op.endsWith('e') ? clamp(right + dx, r.x+minSize, 1) : right
    const y2 = op.startsWith('s') ? clamp(bottom + dy, r.y+minSize, 1) : bottom
    return { x, y, w: x2-x, h: y2-y }
}

type Gesture = {
    pointer: number; id: string; rect: StdPanelRect; op: Operation; startX: number; startY: number
    bounds: DOMRect; anchorX: number; anchorY: number; moved: boolean
}
type Props = {
    kind: RectKind; panels: StdScenePanel[]; selectedId: string; ratio: number; children: ReactNode
    drawing?: boolean; disabled?: boolean; locale?: SupportedLocale; onSelect: (id: string) => void
    onRect: (id: string, rect: StdPanelRect) => void; onDrawn?: () => void
}

export default function StdPanelStage({ kind, panels, selectedId, ratio, children, drawing, disabled, locale='ko', onSelect, onRect, onDrawn }: Props) {
    const ui=(key:string,values?:Record<string,string|number>)=>stdUiText(locale,key,values)
    const gesture = useRef<Gesture | null>(null)
    function down(e: PointerEvent<HTMLDivElement>) {
        if (disabled || gesture.current || !e.isPrimary || e.button !== 0) return
        const button = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-panel]')
        const draw = kind === 'crop' && (drawing || !button)
        if (!draw && !button) return
        const id = draw ? selectedId : button!.dataset.panel!
        const item = panels.find(p => p.id === id)
        const bounds = e.currentTarget.getBoundingClientRect()
        if (!item || !bounds.width || !bounds.height) return
        e.preventDefault()
        onSelect(id)
        if (!draw) button?.focus({ preventScroll: true })
        e.currentTarget.setPointerCapture(e.pointerId)
        gesture.current = {
            pointer: e.pointerId, id, rect: item[kind], op: draw ? 'draw' : (button?.dataset.handle as Corner || 'move'),
            startX: e.clientX, startY: e.clientY, bounds, moved: false,
            anchorX: clamp((e.clientX-bounds.left)/bounds.width,0,1), anchorY: clamp((e.clientY-bounds.top)/bounds.height,0,1),
        }
    }
    function move(e: PointerEvent<HTMLDivElement>) {
        const g = gesture.current
        if (!g || e.pointerId !== g.pointer) return
        const px = e.clientX-g.startX, py = e.clientY-g.startY
        if (!g.moved && Math.hypot(px,py) < 3) return
        g.moved = true
        onRect(g.id, transformed(g.rect, g.op, px/g.bounds.width, py/g.bounds.height, g.anchorX, g.anchorY))
    }
    function finish(e: PointerEvent<HTMLDivElement>, cancel: boolean) {
        const g = gesture.current
        if (!g || e.pointerId !== g.pointer) return
        if (!cancel) move(e)
        gesture.current = null
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
        if (cancel && g.moved) onRect(g.id, g.rect)
        if (!cancel && g.moved && g.op === 'draw') onDrawn?.()
    }
    function arrow(e: KeyboardEvent<HTMLButtonElement>, item: StdScenePanel, op: Operation) {
        const delta: Record<string, [number, number]> = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] }
        if (disabled || !delta[e.key]) return
        e.preventDefault()
        onSelect(item.id)
        const [dx,dy] = delta[e.key], amount = e.shiftKey ? .025 : .005
        onRect(item.id, transformed(item[kind],op,dx*amount,dy*amount,0,0))
    }
    return <div className={'relative isolate mx-auto select-none overflow-hidden rounded bg-white touch-none '+(drawing ? 'cursor-crosshair' : '')}
        style={{ aspectRatio: ratio, width: kind === 'crop' ? 'min(100%, '+(ratio*53)+'dvh)' : '100%' }}
        aria-label={ui(kind === 'crop' ? '원화 자르기 영역' : '패널 배치 화면')} data-edit-stage={kind}
        onPointerDown={down} onPointerMove={move} onPointerUp={e=>finish(e,false)}
        onPointerCancel={e=>finish(e,true)} onLostPointerCapture={e=>finish(e,true)}>
        {children}
        {panels.map((panel,i) => {
            const r = panel[kind], selected = panel.id === selectedId, name=panelDisplayName(panel,ui)
            return <div key={panel.id} data-box-id={panel.id} className={'absolute '+(selected ? 'z-10 outline-2 outline-violet-300' : 'outline-1 outline-teal-300')}
                style={{ left:r.x*100+'%', top:r.y*100+'%', width:r.w*100+'%', height:r.h*100+'%',
                    boxShadow: kind === 'crop' && selected ? '0 0 0 100vmax rgba(8,13,24,.28)' : undefined }}>
                <button type="button" data-panel={panel.id} disabled={disabled} aria-label={ui(kind==='crop'?'{name} 자르기 영역 이동':'{name} 배치 위치 이동',{name})}
                    onClick={()=>onSelect(panel.id)} onKeyDown={e=>arrow(e,panel,'move')}
                    className={'relative block h-full w-full text-left '+(drawing?'cursor-crosshair':'cursor-move')}>
                    <span className={'pointer-events-none absolute left-px top-px px-1 text-[11px] font-bold '+(selected?'bg-violet-200 text-violet-950':'bg-teal-950 text-teal-100')}>{i+1}</span>
                </button>
                {selected && !drawing && (Object.keys(corners) as Corner[]).map(corner =>
                    <button key={corner} type="button" data-panel={panel.id} data-handle={corner} disabled={disabled}
                        aria-label={ui('{name} {corner} 크기 조절',{name,corner:ui(corners[corner])})} onKeyDown={e=>arrow(e,panel,corner)}
                        className={'absolute grid h-5 w-5 place-items-center '+handleStyle[corner]}>
                        <span className="pointer-events-none h-2 w-2 border border-violet-700 bg-violet-100"/>
                    </button>)}
            </div>
        })}
    </div>
}

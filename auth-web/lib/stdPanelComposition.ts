export type StdPanelRect = { x: number; y: number; w: number; h: number }
export type StdScenePanel = { id: string; name: string; nameMode?: 'custom'; crop: StdPanelRect; frame: StdPanelRect; fit: 'contain' | 'cover'; start: number }
export type StdPanelComposition = { version: 1; panels: StdScenePanel[]; caption: string; captionStart: number }

type PanelUi = (key: string, values?: Record<string, string | number>) => string

/** Keep canonical automatic names in saved layouts; labels actually entered by the author are literal. */
export function panelDisplayName(panel: StdScenePanel, ui: PanelUi): string {
    if (panel.nameMode !== 'custom') {
        if (panel.id === 'main' && panel.name === '기본 패널') return ui('기본 패널')
        const number = /^panel-(\d+)$/.exec(panel.id)?.[1]
        if (number && panel.name === '패널 '+number) return ui('패널 {number}', {number})
    }
    return panel.name
}

function record(raw: unknown): Record<string, unknown> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('패널 구성을 확인해 주세요.')
    return raw as Record<string, unknown>
}

function readRect(raw: unknown): StdPanelRect {
    const r = record(raw)
    for (const key of ['x','y','w','h']) {
        const v = r[key]
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) throw Error('패널 영역은 화면 안에 있어야 합니다.')
    }
    const {x,y,w,h} = r as StdPanelRect
    if (w < .06-1e-8 || h < .06-1e-8 || x+w > 1.0000001 || y+h > 1.0000001) throw Error('패널의 위치와 크기를 확인해 주세요.')
    return { x,y,w:Math.min(w,1-x),h:Math.min(h,1-y) }
}

export function parseStdPanelComposition(raw: unknown, duration?: number): StdPanelComposition {
    const value = record(raw)
    if (value.version !== 1 || !Array.isArray(value.panels) || !value.panels.length || value.panels.length > 6) throw Error('패널은 1~6개까지 배치할 수 있습니다.')
    function seconds(v: unknown, checkDuration = true): number {
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 3600 || (checkDuration && duration !== undefined && v >= duration)) {
            throw Error('등장 시간은 씬 시작부터 종료 전까지 지정해 주세요.')
        }
        return v
    }
    const ids = new Set<string>()
    const panels = value.panels.map((p: unknown): StdScenePanel => {
        const {id,name,nameMode,crop,frame,fit,start} = record(p)
        if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(id) || ids.has(id)) throw Error('패널 식별자가 유효하지 않습니다.')
        ids.add(id)
        if (typeof name !== 'string' || !name.trim() || name.length > 64 || (fit !== 'contain' && fit !== 'cover')) throw Error('패널 이름과 프레임 맞춤을 확인해 주세요.')
        return { id, name:name.trim(), ...(nameMode==='custom' ? {nameMode} : {}), crop:readRect(crop), frame:readRect(frame), fit, start:seconds(start) }
    })
    if (typeof value.caption !== 'string' || Array.from(value.caption).length > 48 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value.caption)) throw Error('포인트 자막은 한 줄, 48자까지 입력해 주세요.')
    const caption=value.caption.normalize('NFC').trim()
    return { version:1, panels, caption, captionStart:seconds(value.captionStart,Boolean(caption)) }
}

export function panelSample(start: number, seconds: number | null) {
    const opacity = seconds === null || (start === 0 && seconds >= 0) ? 1 : Math.max(0, Math.min(1, ((seconds ?? 0)-start)/.18))
    return { opacity, offset: .014*(1-opacity) }
}

/** A crop/frame pair in source pixels and canvas pixels, preserving the artwork's pixel aspect. */
export function panelImageRect(panel: StdScenePanel, sourceW: number, sourceH: number, width: number, height: number, offset=0) {
    const c=panel.crop, f=panel.frame
    const cw=c.w*sourceW, ch=c.h*sourceH, fw=f.w*width, fh=f.h*height
    const scale = panel.fit === 'cover' ? Math.max(fw/cw,fh/ch) : Math.min(fw/cw,fh/ch)
    const sw=Math.min(cw,fw/scale), sh=Math.min(ch,fh/scale)
    const dw=sw*scale, dh=sh*scale
    return { sx:c.x*sourceW+(cw-sw)/2, sy:c.y*sourceH+(ch-sh)/2, sw, sh,
        dx:f.x*width+(fw-dw)/2, dy:(f.y+offset)*height+(fh-dh)/2, dw, dh }
}

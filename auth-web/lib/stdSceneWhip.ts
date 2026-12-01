import { sceneMotion, sceneMotionPose, sceneMotionSpeed } from './stdSceneMotion'
import { splitWuxiaMotion, wuxiaMotionSpeed, wuxiaMotionValue } from './stdWuxiaMotion'

export const WHIP_DIRECTIONS = [
    { id:'left_right', label:'좌 → 우' },
    { id:'right_left', label:'우 → 좌' },
    { id:'up_down', label:'위 → 아래' },
    { id:'down_up', label:'아래 → 위' },
] as const
export type WhipDirection = typeof WHIP_DIRECTIONS[number]['id']
export type SceneWhip = { direction: WhipDirection; start: number; seconds: number }
export const NEW_SCENE_WHIP = { start: .33, seconds: .16 } as const
export const SCENE_WHIP_DURATIONS = [.10, .16, .22, .30, .50, .75, 1] as const

export function sceneWhipZoom(scene: unknown, wuxia: boolean): number {
    const motion = wuxia ? splitWuxiaMotion(wuxiaMotionValue(scene)).zoom : sceneMotion(scene, 'none')
    const speed = wuxia ? wuxiaMotionSpeed(scene) : sceneMotionSpeed(scene, 'none')
    return sceneMotionPose(motion === 'zoom_in' ? motion : 'none', 1, 0, 1, speed).scale
}

export function parseSceneWhip(value: unknown): SceneWhip | null {
    if (value === null) return null
    const item = value as Partial<SceneWhip>
    if (!item || !WHIP_DIRECTIONS.some(direction=>direction.id===item.direction) ||
        typeof item.start !== 'number' || !Number.isFinite(item.start) || item.start < .04 || item.start > 3599 ||
        typeof item.seconds !== 'number' || !Number.isFinite(item.seconds) ||
        item.seconds < SCENE_WHIP_DURATIONS[0] || item.seconds > SCENE_WHIP_DURATIONS[SCENE_WHIP_DURATIONS.length - 1])
        throw Error('빠른 화면 이동의 방향, 시작 시점과 이동 시간을 확인해 주세요.')
    return { direction:item.direction!, start:item.start, seconds:item.seconds }
}

/** Require held start and end shots, and snap the move to actual output frames. */
export function freezeSceneWhip(value: SceneWhip, scene: number, duration: number, fps: number, zoomEnd = 1) {
    const startFrame = Math.max(1,Math.round(value.start*fps))
    const moveFrames = Math.max(2,Math.round(value.seconds*fps))
    if (!Number.isFinite(duration) || startFrame+moveFrames+1>=Math.ceil(duration*fps))
        throw Error(scene + '씬에서 이동 전·후 구도를 보여 줄 시간이 부족합니다. 시작을 앞당기거나 이동 시간을 줄여 주세요.')
    return { version:zoomEnd > 1 ? 3 : 2, direction:value.direction, fps, start_frame:startFrame, move_frames:moveFrames,
        ...(zoomEnd > 1 ? { zoom_end:zoomEnd } : {}) }
}

export function whipFraming(width:number,height:number,outWidth:number,outHeight:number,direction:WhipDirection,progress:number,zoomEnd = 1) {
    const horizontal = direction==='left_right' || direction==='right_left'
    const reverse = direction==='right_left' || direction==='down_up'
    // Use the actual surplus of a wide/tall source. For a regular still, crop
    // just enough of the same image to make the move visible and fill the screen.
    const startScale = Math.max(outWidth/width,outHeight/height,
        horizontal ? outWidth*1.20/width : outHeight*1.20/height)
    const t = Math.max(0,Math.min(1,progress))
    const eased = t*t*(3-2*t)
    const zoom = startScale * (1 + (zoomEnd - 1) * eased)
    const position = reverse ? 1-eased : eased
    const spanX=width*zoom/outWidth, spanY=height*zoom/outHeight
    return { width:spanX, height:spanY,
        left:horizontal ? -(spanX-1)*position : (1-spanX)/2,
        top:horizontal ? (1-spanY)/2 : -(spanY-1)*position }
}

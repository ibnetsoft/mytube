export type AiChatContext = {
    project_id: string; project_title: string; view: string; scene_number: number | null
    cut_id: string; scene_text: string; direction: string; can_edit: boolean
    motion_enabled?: boolean
    motion_job?: {state?:string;error?:string;progress?:number}|null
}

export function aiChatContext(project: any, view: string, sceneNumber: number | null, direction: string, canEdit: boolean): AiChatContext | null {
    if (!project?.project?.id) return null
    const scene = project.scenes?.find((item: any) => Number(item.scene_number) === sceneNumber)
    return { project_id: project.project.id, project_title: String(project.project.title || '').slice(0, 200), view,
        scene_number: scene ? sceneNumber : null, cut_id: String(scene?.cut_id || scene?.metadata?.cut_id || '').slice(0, 100),
        scene_text: String(scene?.scene_text || scene?.visual_action || '').slice(0, 2000),
        direction: scene ? direction.slice(0, 3000) : '', can_edit: Boolean(scene && canEdit) }
}

export function appendChatDirection(previous: string, instruction: string) {
    const direction = [previous.trim(), '[AI채팅 수정 요청]\n' + instruction.trim()].filter(Boolean).join('\n\n')
    if (!instruction.trim() || direction.length > 3000) throw Error('기존 지시와 수정 요청이 3,000자를 넘습니다. 요청을 줄이거나 웹에서 지시를 정리해 주세요.')
    return direction
}

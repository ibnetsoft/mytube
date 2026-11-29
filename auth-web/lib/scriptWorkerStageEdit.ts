import { documentDigest, documentNumber, plainDocument } from './scriptWorkerDocument'
const text = (v: any, max = 24000) => typeof v === 'string' && v.trim().length > 0 && v.length <= max
export function validateWorkerStage(index: number, output: any, workflow: any) {
    if (!output || !Array.isArray(output.quality_notes)) throw new Error('단계 결과와 검토 메모를 확인하세요.')
    if (JSON.stringify(plainDocument(output)).length > 1800000) throw new Error('단계 결과가 너무 큽니다.')
    const key = ['scenes','cuts','selections','directions','cues'][index], rows = output[key]
    if (!Array.isArray(rows) || rows.length > (index === 4 ? 120 : 1000) || (!rows.length && index !== 4)) throw new Error('장면별 결과가 필요합니다.')
    const ids = rows.map((r: any) => r[index === 0 ? 'scene_id' : index === 4 ? 'id' : 'cut_id'])
    if (ids.some((id: any) => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) || new Set(ids).size !== ids.length) throw new Error('장면 ID를 중복 없이 입력하세요.')
    for (const r of rows) {
        if (index === 0) {
            if (!text(r.title,200) || !text(r.visual_action) || !Array.isArray(r.spoken_blocks)) throw new Error('제목·화면 설명·발화를 구분하세요.')
            for (const b of r.spoken_blocks) if (!['narration','dialogue'].includes(b.kind) || !text(b.text) || (b.kind === 'dialogue' && !text(b.speaker,100))) throw new Error('대사 화자와 발화 내용을 확인하세요.')
            for (const k of ['sfx','screen_text']) if (r[k] && (!Array.isArray(r[k]) || r[k].some((v: any) => !text(v,4000)))) throw new Error('화면 글자와 효과음 형식을 확인하세요.')
        } else if (index === 1) {
            if (!text(r.image_prompt) || !Array.isArray(r.references) || r.references.some((v: any) => !text(v,500))) throw new Error('이미지 프롬프트와 참조를 확인하세요.')
        } else if (index === 2) {
            if (typeof r.selected !== 'boolean' || !text(r.reason) || typeof r.video_prompt !== 'string' || (r.selected && !text(r.video_prompt))) throw new Error('영상 선택과 프롬프트를 확인하세요.')
        } else if (index === 3) {
            if (!text(r.ae_instruction) || !text(r.timing_note)) throw new Error('AE 지침과 적용 시점을 확인하세요.')
        } else {
            const cuts = workflow.stages[1]?.output?.cuts || []
            if (!cuts.some((c: any) => c.cut_id === r.cut_id) || !text(r.prompt,2000) || !text(r.reason)) throw new Error('효과음 컷과 프롬프트를 확인하세요.')
            for (const [k,low,high] of [['duration_seconds',.5,30],['offset_seconds',0,3600],['volume_db',-60,0]] as const) { const n = documentNumber(r[k]); if (!Number.isFinite(n) || n < low || n > high) throw new Error('효과음 길이·시점·음량을 확인하세요.') }
        }
    }
    if (index === 1) {
        const scenes = workflow.stages[0].output.scenes.map((r: any) => r.scene_id)
        const covered = [...new Set(rows.map((r: any) => r.scene_id))]
        if (covered.length !== scenes.length || covered.some(id => !scenes.includes(id)) || rows.some((r: any,i: number) => i > 0 && scenes.indexOf(r.scene_id) < scenes.indexOf(rows[i-1].scene_id))) throw new Error('확정 대본의 모든 씬을 순서대로 연결하세요.')
    }
    if (index === 2 || index === 3) { const cuts = workflow.stages[1].output.cuts.map((r: any) => r.cut_id); if (JSON.stringify(ids) !== JSON.stringify(cuts)) throw new Error('확정 컷 ID와 순서를 유지하세요.') }
}
export function editWorkerStage(row: any, body: any) {
    const c = row.candidate, w = c?.manual_workflow, index = Number(body.step) - 1
    if (!w || w.contract !== 'script_manual_workflow/v1' || !Number.isInteger(index) || index < 0 || index > 4 || !['save','approve'].includes(body.action)) throw new Error('단계별 대본 작업을 선택하세요.')
    if (row.job_record?.published || ['queued','running','canceled','cancelled'].includes(row.status)) throw new Error('실행 중이거나 종료된 작업은 수정할 수 없습니다.')
    if (w.stages.slice(0,index).some((s: any) => s.status !== 'approved')) throw new Error('앞 단계를 먼저 확정하세요.')
    const stage = w.stages[index]
    if (!stage || !['review','approved'].includes(stage.status)) throw new Error('검토할 단계 결과가 필요합니다.')
    if (body.action === 'save' && JSON.stringify(plainDocument(stage.output)) === JSON.stringify(body.output)) return false
    const old = plainDocument(stage)
    if (body.action === 'save') {
        validateWorkerStage(index,body.output,w)
        body.output.review = {status:'user_edited',passed:null,issues:[],evidence:'유저웹에서 수정한 검토본. 이전 자동 검수는 수정 전 버전에 한정됩니다.'}
        stage.output = body.output; stage.status = 'review'; stage.output_hash = documentDigest(body.output); delete stage.approved_hash
        for (const later of w.stages.slice(index+1)) { later.status = later.output ? 'stale' : 'pending'; delete later.approved_hash }
        for (const entry of Object.values(w.scene_image_prompts || {}) as any[]) if (index === 0) entry.status = 'stale'
    } else {
        validateWorkerStage(index,stage.output,w)
        if (stage.input_hash !== documentDigest(w.stages.slice(0,index).map((s: any) => s.approved_hash))) throw new Error('앞 단계가 변경됐습니다. 현재 단계를 다시 생성하세요.')
        stage.status = 'approved'; stage.approved_hash = documentDigest(stage.output); stage.approved_at = Date.now()/1000
    }
    w.web_stage_history = [...(w.web_stage_history || []),{step:index+1,stage:old,at:Date.now()/1000}].slice(-12)
    w.revision = documentNumber(w.revision || 0)+1
    const scenes = w.stages[0].output.scenes
    c.script = scenes.map((s: any,i: number) => `씬 ${i+1}. ${s.title}\n화면 설명: ${s.visual_action}\n`+(s.spoken_blocks.length?s.spoken_blocks.map((b: any)=>`${b.kind==='narration'?'나레이션':'대사 · '+b.speaker}: ${b.text}`).join('\n'):'무음 장면')+'\n'+(s.sfx||[]).map((v: string)=>`[SFX: ${v}]`).join('\n')).join('\n\n')
    c.structure ||= {}; c.structure.scenes = scenes.map((s: any,i: number)=>({...s,scene_number:i+1,scene_order:i+1,scene_text:s.spoken_blocks.map((b: any)=>b.text).join('\n'),narration:s.spoken_blocks.map((b: any)=>b.text).join('\n')}))
    for (const [i,key] of [[1,'manual_image_prompts'],[2,'manual_video_directions'],[3,'manual_ae_directions']] as const) if (w.stages[i]?.output) c.structure[key]=w.stages[i].output
    if (w.stages[4]?.output) c.structure.sfx_generation_plan={...w.stages[4].output,contract:'elevenlabs_sfx_plan/v1',status:w.stages[4].status}
    row.job_record.candidate_hash = documentDigest(c); row.job_record.updated_at=Date.now()/1000; row.updated_at=row.job_record.updated_at
    row.status='awaiting_approval';row.job_record.status=row.status;row.job_record.stage=`${index+1}/5 ${stage.name} · 유저웹 ${body.action==='save'?'수정 저장':'확정'}`
    return true
}

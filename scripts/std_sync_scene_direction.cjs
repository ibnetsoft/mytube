/* Save chat directions through the same optimistic-locking path as the user web.
   read PROJECT_ID FILE -> edit FILE's direction fields -> save FILE
   A saved instruction is a pending edit, never a claim that a clip was rendered. */
const fs = require('node:fs')
const {load} = require('./std_web_runtime.cjs')
async function main() {
    const [action, arg, file] = process.argv.slice(2)
    const db = load('supabaseAdmin').supabaseAdmin
    if (action === 'read' && arg && file) {
        const [project, scenes] = await Promise.all([
            db.from('std_projects').select('id,employee_email').eq('id',arg).single(),
            db.from('std_project_scenes').select('scene_number,draft:metadata->scene_ae_draft').eq('project_id',arg).order('scene_number'),
        ])
        if (project.error || scenes.error) throw Error('프로젝트 연출을 읽지 못했습니다.')
        const history = await db.rpc('std_scene_ae_history',{p_project_id:arg,p_numbers:scenes.data.map(s=>s.scene_number)})
        if (history.error) throw history.error
        const latest = new Map((history.data?.latest||[]).map(j=>[Number(j.scene_number),j]))
        fs.writeFileSync(file,JSON.stringify({project_id:arg,owner:project.data.employee_email,edits:scenes.data.map(s=>({
            scene:s.scene_number,base:latest.get(s.scene_number)?.id||null,draft_revision:s.draft?.revision||null,
            direction:s.draft?.direction??latest.get(s.scene_number)?.metadata?.direction??'',
        }))},null,2))
        console.log('연출 기준 저장:',file,'· 수정할 씬만 edits에 남기세요.')
    } else if (action === 'save' && arg) {
        const input=JSON.parse(fs.readFileSync(arg,'utf8'))
        const result=await load('stdSceneAeQueue').saveSceneAeDrafts(input.project_id,input.owner,input.edits)
        const saved=await db.from('std_project_scenes').select('scene_number,draft:metadata->scene_ae_draft')
            .eq('project_id',input.project_id).in('scene_number',input.edits.map(e=>e.scene))
        if(saved.error)throw saved.error
        for(const edit of input.edits){const draft=saved.data.find(s=>s.scene_number===edit.scene)?.draft
            if(draft?.direction!==edit.direction.trim()||draft.revision!==result.drafts[edit.scene]?.revision)throw Error('저장 후 연출이 변경되었습니다. 현재 지시를 다시 확인하세요.')}
        fs.writeFileSync(arg+'.receipt.json',JSON.stringify({project_id:input.project_id,stage:'direction_saved',drafts:result.drafts},null,2))
        console.log('유저웹 AE 지시 저장·재조회 확인:',input.edits.map(e=>e.scene).join(', '))
    } else throw Error('사용법: node scripts/std_sync_scene_direction.cjs read PROJECT_ID FILE | save FILE')
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1})

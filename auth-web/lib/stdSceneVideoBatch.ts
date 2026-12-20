import {createHash} from 'node:crypto'
import {NextResponse} from 'next/server'
import {requireStdUser} from '@/lib/stdWeb'
import {supabaseAdmin as db} from '@/lib/supabaseAdmin'
import {scenePanelSource} from '@/lib/stdScenePanelSource'
import {sceneVideoSourceProject,withSceneVideoSourceReviews} from '@/lib/stdSceneVideoSource'
import {canEditWuxiaClip} from '@/lib/stdWuxiaClips'
import {submitPromptRequest} from '@/lib/stdSceneVideoRequests'
import {shortsVideoPromptForScene} from '@/lib/stdShortsProduction'

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const mime='application/vnd.air.scene-video-batch+json'
const reply=(v:unknown,status=200)=>NextResponse.json(v,{status,headers:{'Cache-Control':'private, no-store'}})
const numbers=(items:any[])=>items.map(x=>Number(x.scene_number))

async function prepare(req:Request,id:string,selected:number[]){
    const auth=await requireStdUser(req);if(!auth.ok)return {response:auth.response}
    if(!uuid.test(id)||!selected.length||selected.length>50||new Set(selected).size!==selected.length||selected.some(n=>!Number.isSafeInteger(n)||n<1))
        return {response:reply({error:'서로 다른 씬을 1~50개 선택하세요.'},400)}
    // Materialize only the selected cuts once; never expand the full project per item.
    const project=await db.rpc('std_scene_ae_project',{p_project_id:id,p_owner:auth.requester.email,p_numbers:selected})
    if(project.error)throw Error('read')
    if(!project.data)return {response:reply({error:'프로젝트를 찾을 수 없습니다.'},404)}
    if(!canEditWuxiaClip(project.data.status,false))return {response:reply({error:'편집 가능한 프로젝트에서 영상을 요청하세요.'},409)}
    const [scenes,assets]=await Promise.all([
        db.from('std_project_scenes').select('id,scene_number,scene_title,scene_text,video_prompt,metadata,updated_at').eq('project_id',id).in('scene_number',selected).limit(50),
        db.from('std_project_assets').select('id,project_id,scene_number,asset_type,status,created_at,metadata').eq('project_id',id).in('scene_number',selected)
            .or('asset_type.eq.image,mime_type.eq.application/vnd.air.scene-video-source-review+json').in('status',['uploaded','assigned']).order('created_at',{ascending:false}).limit(5000),
    ])
    if(scenes.error||assets.error)throw Error('read')
    const rows=selected.map(number=>{
        const scene=(scenes.data||[]).find((s:any)=>s.scene_number===number)
        const images=(assets.data||[]).filter((a:any)=>a.scene_number===number).slice(0,100)
        const adapted=scene?sceneVideoSourceProject(withSceneVideoSourceReviews(project.data,images),scene):project.data
        const source=scene&&scenePanelSource(adapted,scene,images)
        return {scene_number:number,scene,images,project:adapted,source,
            error:!scene?'씬을 찾을 수 없습니다.':!source?'이 원화의 사용 검토 기록을 확인해야 합니다.':''}
    })
    return {project:project.data,rows,owner:auth.requester.email,userId:auth.requester.user.id}
}

export async function previewVideoBatch(req:Request,id:string){
    try{
        const selected=(new URL(req.url).searchParams.get('scenes')||'').split(',').filter(Boolean).map(Number)
        const ctx=await prepare(req,id,selected);if(ctx.response)return ctx.response
        return reply({scenes:ctx.rows!.map(row=>({scene_number:row.scene_number,title:row.scene?.scene_title||'',image_url:row.source?.url||'',error:row.error}))})
    }catch{return reply({error:'선택한 씬의 원화를 읽지 못했습니다. 다시 확인해 주세요.'},503)}
}

export async function submitVideoBatch(req:Request,id:string){
    try{
        const body=await req.json(),items=body.scenes
        if(!Array.isArray(items)||!uuid.test(body.batch_id||'')||typeof body.common_instructions!=='string'||body.common_instructions.length>600
            ||![5,8].includes(body.duration)||!['16:9','9:16','1:1'].includes(body.aspect)||!['fixed','follow'].includes(body.camera)
            ||items.some((r:any)=>!r||typeof r.instructions!=='string'||r.instructions.length>500||typeof r.image_url!=='string'||r.image_url.length>4000
                ||r.retry_of!=null&&!uuid.test(r.retry_of)))return reply({error:'선택한 씬과 영상 설정을 확인하세요.'},400)
        const ctx=await prepare(req,id,numbers(items));if(ctx.response)return ctx.response
        const input={common_instructions:body.common_instructions.trim(),duration:body.duration,aspect:body.aspect,camera:body.camera,
            scenes:items.map((r:any)=>({scene_number:Number(r.scene_number),instructions:r.instructions.trim(),image_url:r.image_url,scene_seconds:r.scene_seconds,retry_of:r.retry_of||null}))}
        const fingerprint=createHash('sha256').update(JSON.stringify(input)).digest('hex')
        const previous=await db.from('std_project_assets').select('id,metadata').eq('project_id',id).eq('id',body.batch_id).eq('mime_type',mime).maybeSingle()
        if(previous.error)throw previous.error
        if(previous.data){
            if(previous.data.metadata.fingerprint!==fingerprint)return reply({error:'이미 접수된 묶음입니다. 새 요청 창에서 다시 요청하세요.'},409)
            return reply({batch:{id:body.batch_id,...previous.data.metadata.public},duplicate:true})
        }
        let results:any[]=[]
        const publicState=()=>({phase:results.length===items.length?'submitted':'submitting',total:items.length,input,results})
        const meta=()=>({kind:'scene_video_batch',fingerprint,owner_email:ctx.owner,public:publicState(),results})
        const inserted=await db.from('std_project_assets').insert({id:body.batch_id,project_id:id,scene_number:null,asset_type:'other',status:'assigned',
            mime_type:mime,file_name:`scene-video-batch-${body.batch_id}.json`,metadata:meta()})
        if(inserted.error){
            if(inserted.error.code==='23505')return reply({error:'같은 요청을 접수 중입니다. 영상 작업 목록에서 확인해 주세요.'},409)
            throw inserted.error
        }
        for(const item of input.scenes){
            const row=ctx.rows!.find(r=>r.scene_number===item.scene_number)!
            const instructions=[input.common_instructions,item.instructions].filter(Boolean).join('\n\n')
            if(row.error||!instructions){results.push({scene_number:item.scene_number,error:row.error||'공통 요청 또는 씬별 요청을 입력하세요.'})}
            else{
                const request=new Request(req.url,{method:'POST',headers:req.headers,body:JSON.stringify({...item,instructions,duration:input.duration,aspect:input.aspect,camera:input.camera,
                    existing_prompt:shortsVideoPromptForScene(row.project,item.scene_number)})})
                const response=await submitPromptRequest(request,{params:{projectId:id}},true,{context:{project:ctx.project,scene:row.scene,owner:ctx.owner,userId:ctx.userId},project:row.project,assets:row.images,batchId:body.batch_id})
                const data=await response.json()
                results.push(data.job?{scene_number:item.scene_number,job_id:data.job.id}:{scene_number:item.scene_number,error:data.error||'이 씬의 요청을 확인하지 못했습니다.'})
            }
            const saved=await db.from('std_project_assets').update({metadata:meta(),updated_at:new Date().toISOString()}).eq('id',body.batch_id).eq('project_id',id)
            if(saved.error)throw saved.error
        }
        return reply({batch:{id:body.batch_id,...publicState()}},202)
    }catch{return reply({error:'일부 요청이 접수됐을 수 있습니다. 영상 작업 목록에서 상태를 확인해 주세요.'},503)}
}

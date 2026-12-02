import {NextResponse} from 'next/server'
import {requireStdUser} from '@/lib/stdWeb'
import {supabaseAdmin as db} from '@/lib/supabaseAdmin'
import {sceneVideoSourceProject} from '@/lib/stdSceneVideoSource'
import {scenePanelSource} from '@/lib/stdScenePanelSource'
export const dynamic='force-dynamic'
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
export async function GET(req:Request,{params}:{params:{projectId:string}}){
    const auth=await requireStdUser(req);if(!auth.ok)return auth.response
    const number=Number(new URL(req.url).searchParams.get('scene'))
    if(!/^[a-f0-9-]{36}$/i.test(params.projectId)||!Number.isSafeInteger(number)||number<1)return reply({error:'씬을 확인하세요.'},400)
    try{
        const project=await db.rpc('std_scene_ae_project',{p_project_id:params.projectId,p_owner:auth.requester.email,p_numbers:[number]})
        if(project.error)throw Error('read')
        if(!project.data)return reply({error:'프로젝트를 찾을 수 없습니다.'},404)
        const [scene,assets]=await Promise.all([
            db.from('std_project_scenes').select('id,scene_number,metadata,updated_at').eq('project_id',params.projectId).eq('scene_number',number).maybeSingle(),
            db.from('std_project_assets').select('id,project_id,scene_number,asset_type,status,created_at,metadata').eq('project_id',params.projectId).eq('scene_number',number).or('asset_type.eq.image,mime_type.eq.application/vnd.air.scene-video-source-review+json').in('status',['uploaded','assigned']).order('created_at',{ascending:false}).limit(100),
        ])
        if(scene.error||assets.error)throw Error('read')
        if(!scene.data)return reply({error:'씬을 찾을 수 없습니다.'},404)
        const source=scenePanelSource(sceneVideoSourceProject(project.data,scene.data),scene.data,assets.data||[])
        if(!source)return reply({error:'이 원화의 사용 검토 기록을 확인해야 합니다. 원화 파일의 다운로드 오류와는 다릅니다.',code:'source_review_required'},422)
        return reply({image_url:source.url,source_fingerprint:source.fingerprint})
    }catch{return reply({error:'원화 정보를 읽지 못했습니다. 잠시 후 다시 열어 주세요.'},503)}
}

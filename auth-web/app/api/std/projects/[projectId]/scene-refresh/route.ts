import {NextResponse} from 'next/server'
import {requireStdUser} from '@/lib/stdWeb'
import {supabaseAdmin as db} from '@/lib/supabaseAdmin'
import {scenePanelSource} from '@/lib/stdScenePanelSource'
import {withWuxiaStateClips,wuxiaClipStates} from '@/lib/stdWuxiaClips'
import {sceneVideoSourceProject,withSceneVideoSourceReviews} from '@/lib/stdSceneVideoSource'
export const dynamic='force-dynamic'
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
export async function GET(req:Request,{params}:{params:{projectId:string}}){
    const auth=await requireStdUser(req)
    if(!auth.ok)return auth.response
    const number=Number(new URL(req.url).searchParams.get('scene'))
    if(!/^[a-f0-9-]{36}$/i.test(params.projectId)||!Number.isSafeInteger(number)||number<1)return reply({error:'씬 번호를 확인하세요.'},400)
    try{
        const project=await db.rpc('std_scene_ae_project',{p_project_id:params.projectId,p_owner:auth.requester.email,p_numbers:[number]})
        if(project.error)throw Error('프로젝트를 읽지 못했습니다.')
        if(!project.data)return reply({error:'프로젝트를 찾을 수 없습니다.'},404)
        const [scene,visuals,clips,requests]=await Promise.all([
            db.from('std_project_scenes').select('id,scene_number,metadata,updated_at,video_prompt').eq('project_id',params.projectId).eq('scene_number',number).maybeSingle(),
            db.from('std_project_assets').select('id,project_id,scene_number,asset_type,status,metadata,created_at,updated_at,mime_type,file_name').eq('project_id',params.projectId).eq('scene_number',number).or('asset_type.in.(image,video),mime_type.eq.application/vnd.air.scene-video-source-review+json').in('status',['uploaded','assigned']).order('created_at',{ascending:false}).limit(100),
            db.from('std_project_assets').select('id,project_id,scene_number,asset_type,status,metadata,created_at,updated_at,mime_type,file_name').eq('project_id',params.projectId).eq('scene_number',number).eq('asset_type','other').eq('mime_type','video/mp4').eq('metadata->>kind','wuxia_state_clip').in('status',['uploaded','assigned']).order('created_at',{ascending:false}).limit(50),
            db.from('std_project_assets').select('metadata').eq('project_id',params.projectId).eq('scene_number',number).eq('mime_type','application/vnd.air.scene-video-generation+json').eq('metadata->>state','ready').order('created_at',{ascending:false}).limit(1),
        ])
        if(scene.error||visuals.error||clips.error||requests.error)throw Error('씬 미디어를 읽지 못했습니다.')
        if(!scene.data)return reply({error:'씬을 찾을 수 없습니다.'},404)
        project.data=sceneVideoSourceProject(withSceneVideoSourceReviews(project.data,visuals.data || []),scene.data)
        const assets=[...(visuals.data||[]),...(clips.data||[])]
        const bound=withWuxiaStateClips(project.data,assets)
        const stateIds=wuxiaClipStates(project.data,number).map(s=>s.asset_id)
        const stateClips=bound.project_payload.wuxia_state_clips
        const clip=stateIds.map(id=>stateClips[id]).find(Boolean)
        const video=assets.find(a=>a.asset_type==='video')
        const source=scenePanelSource(project.data,scene.data,visuals.data||[])
        const generated=requests.data?.[0]?.metadata
        const currentPrompt=generated?.input?.scene_revision===scene.data.updated_at?generated?.result?.prompt:null
        return reply({scene:{...scene.data,video_prompt:currentPrompt||scene.data.video_prompt},assets,state_ids:stateIds,state_clips:stateClips,
            reviewed_source_scene:project.data.project_payload?.structure?.scenes?.find((s:any)=>Number(s.scene_number)===number),
            image_url:source?.url||'',video_url:clip?.media_url||(video?`/api/std/projects/${params.projectId}/assets/file?assetId=${encodeURIComponent(video.id)}`:''),
            project_updated_at:project.data.updated_at})
    }catch{return reply({error:'이 씬을 새로고침하지 못했습니다. 다시 눌러 주세요.'},503)}
}

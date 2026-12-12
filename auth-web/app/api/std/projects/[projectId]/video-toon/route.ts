import {NextResponse} from 'next/server'
import {requireStdUser} from '@/lib/stdWeb'
import {toonContext,saveVideoToon,uploadToonAsset} from '@/lib/stdVideoToonServer'
import {toonLibrary,emptyVideoToon,freezeToonScene} from '@/lib/stdVideoToon'
import {selectNarrationAsset} from '@/lib/stdContentIdentity'
import {lipSyncSceneStarts,recordedSceneClockEnd,lipSyncPlan} from '@/lib/stdLipSync'
import {materializeToonCards} from '@/lib/stdVideoToonCards'
import {queueToonPreparation,cancelToonPreparation,preparationJobs,toonPreparationStatus} from '@/lib/stdVideoToonPreparation'
export const dynamic='force-dynamic'
export const maxDuration=120
async function handle(req:Request,id:string,write:boolean){
    const auth=await requireStdUser(req);if(!auth.ok)return auth.response
    try{
        if(!write&&new URL(req.url).searchParams.has('preparation_status'))return NextResponse.json(await toonPreparationStatus(id,auth.requester.email),{headers:{'Cache-Control':'private, no-store'}})
        const ctx=await toonContext(id,auth.requester.email)
        if(write){
            if(req.headers.get('content-type')?.includes('multipart/form-data')){
                const asset=await uploadToonAsset(ctx,await req.formData(),auth.requester.user.id)
                return NextResponse.json({asset},{headers:{'Cache-Control':'private, no-store'}})
            }
            const body=await req.json()
            if(body.action==='prepare')return NextResponse.json(await queueToonPreparation(ctx,Number(body.scene_number),body.direction??'',body.expected_updated_at,auth.requester.user.id))
            if(body.action==='cancel_preparation'){await cancelToonPreparation(ctx,String(body.job_id));return NextResponse.json({canceled:true})}
            const saved=await saveVideoToon(ctx,body.draft,body.expected_updated_at)
            return NextResponse.json(saved,{headers:{'Cache-Control':'private, no-store'}})
        }
        const draft=ctx.project.project_payload?.render_settings?.video_toon||emptyVideoToon()
        const preparations=preparationJobs(ctx.assets).slice(0,20).map(a=>({id:a.id,scene_number:a.scene_number,...Object.fromEntries(['state','progress','error','quality_notes','applied_updated_at'].map(k=>[k,a.metadata[k]]))}))
        const subtitles=ctx.project.project_payload?.subtitles||[]
        let preview:any=null,previewError:string|null=null,audio:any=null,clocks:any[]=[]
        try{
            audio=selectNarrationAsset(ctx.project,ctx.assets)
            // Match the render path's explicit, source-bound recording clock,
            // including its measured silent tail. Never extend the last line.
            lipSyncPlan(ctx.project,ctx.scenes,ctx.assets,true)
            const starts=lipSyncSceneStarts(ctx.project,ctx.scenes,audio,true),timeline=audio.metadata.subtitle_timeline,total=recordedSceneClockEnd(audio,true)
            const rows=subtitles.map((r:any,i:number)=>({...r,start:timeline[i].start,end:timeline[i].end}))
            clocks=ctx.scenes.map((s:any,i:number)=>({number:Number(s.scene_number),start:i===0?0:starts[i],end:starts[i+1]??total}))
            const number=Number(new URL(req.url).searchParams.get('scene')),clock=clocks.find(c=>c.number===number)
            if(clock){preview=freezeToonScene(ctx.project,number,ctx.assets,rows,clock.start,clock.end);if(preview)preview=await materializeToonCards(preview,id,ctx.project.project_payload?.render_settings?.motion?.aspect||'16:9',false)}
        }catch(e){previewError=e instanceof Error?e.message:'확정 음성 시간표를 확인하세요.'}
        return NextResponse.json({updated_at:ctx.project.updated_at,draft,assets:toonLibrary(ctx.assets,id),scenes:ctx.scenes.map(s=>({number:s.scene_number,title:s.scene_title})),subtitles,clocks,preview,preview_error:previewError,audio_id:audio?.id||null,
            preparations,
            versions:ctx.assets.filter(a=>a.metadata?.kind==='video_toon_revision').slice(-30).map(a=>({id:a.id,created_at:a.created_at,draft:a.metadata.draft}))},{headers:{'Cache-Control':'private, no-store'}})
    }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'영상툰 처리 실패'},{status:409})}
}
export const GET=(req:Request,{params}:{params:{projectId:string}})=>handle(req,params.projectId,false)
export const POST=(req:Request,{params}:{params:{projectId:string}})=>handle(req,params.projectId,true)

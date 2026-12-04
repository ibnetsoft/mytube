import {NextResponse} from 'next/server'
import {supabaseAdmin as db} from '@/lib/supabaseAdmin'
import {requireStdUser} from '@/lib/stdWeb'
import {loadStdProjectAssets} from '@/lib/stdProjectAssets'
import {freezeMotionCuts} from '@/lib/stdMotionAutomation'
import {validateSceneRecording} from '@/lib/stdSceneRecordingContract'
import {connectPreparedMotion,isolatedAirMotion,admitMotionJob} from '@/lib/airMotionWorker'

export const dynamic='force-dynamic'
/** Isolated preparation/admission only. Does not enqueue either legacy AE or
 * central jobs; the existing authenticated local jobs/submit handles the test. */
export async function POST(req:Request,{params}:{params:{projectId:string}}){
    if(!isolatedAirMotion(req.url))return NextResponse.json({error:'native_renderer_not_enabled'},{status:409})
    const auth=await requireStdUser(req);if(!auth.ok)return auth.response
    const owner=await db.from('std_projects').select('*').eq('id',params.projectId).eq('employee_email',auth.requester.email).maybeSingle()
    if(owner.error||!owner.data)return NextResponse.json({error:'project_not_found'},{status:404})
    try{
        const body=await req.json(),assets=await loadStdProjectAssets(db,params.projectId,'*'),scenes=await db.from('std_project_scenes').select('*').eq('project_id',params.projectId).order('scene_number')
        if(assets.error||scenes.error)throw Error('Project asset lookup failed')
        const scope=new Set<number>((body.scenes||[]).map(Number));if(!scope.size||scope.size>1000)throw Error('Explicit saved scene selection required')
        const audio=(assets.data||[]).find(a=>a.id===body.recording_id&&a.metadata?.contract==='scene_editor_recording/v1')
        if(!audio)return NextResponse.json({state:'preparation_required',missing:[{asset:'saved_scene_recording',prepare:'선택한 씬의 확정 음성을 기존 씬 저장 기능으로 저장해 주세요. 신규 TTS를 자동 호출하지 않습니다.'}]},{status:409})
        const recording={audio,timeline:audio.metadata.row_timeline,clocks:audio.metadata.scene_clocks};validateSceneRecording(owner.data,scope,recording)
        const frozen=await freezeMotionCuts(owner.data,scenes.data||[],assets.data||[],scope,recording)
        const input={projectId:params.projectId,frozen,scope:{kind:'scene_excerpt' as const,projectOrigin:null},dimensions:body.dimensions,pcm:body.pcm,validation:{project:owner.data,scenes:scenes.data||[],assets:assets.data||[]}}
        const connected=await connectPreparedMotion(input,assets.data||[])
        if(connected.state==='preparation_required')return NextResponse.json(connected,{status:409})
        if(body.job){
            // Existing AE jobs are never reinterpreted or duplicated.
            if((assets.data||[]).some(a=>['wuxia_scene_ae','motion_automation'].includes(a.metadata?.kind)&&['processing','queued','pending'].includes(a.metadata?.state)))throw Error('Existing AE job is active; this is a separate native submission, not a conversion')
            return NextResponse.json({state:'admitted_isolated_only',job:await admitMotionJob(body.job,connected.plan,params.projectId),plan:connected.plan})
        }
        return NextResponse.json(connected)
    }catch(e){return NextResponse.json({error:String(e)},{status:409})}
}

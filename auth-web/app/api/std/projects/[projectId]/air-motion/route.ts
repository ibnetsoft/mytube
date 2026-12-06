import {requireMotionPilotSession} from '@/lib/airMotionPilotSession'
import {NextResponse} from 'next/server'
import {requireMotionPilotOwner,MotionPilotError,motionPilot} from '@/lib/airMotionPilot'
import {supabaseAdmin as db} from '@/lib/supabaseAdmin'
import {requireStdUser} from '@/lib/stdWeb'
import {loadStdProjectAssets} from '@/lib/stdProjectAssets'
import {freezeMotionCuts} from '@/lib/stdMotionAutomation'
import {validateSceneRecording} from '@/lib/stdSceneRecordingContract'
import {connectPreparedMotion,isolatedAirMotion,centralAirMotion,admitMotionJob} from '@/lib/airMotionWorker'

export const dynamic='force-dynamic'
export const maxDuration=300
/** Isolated preparation/admission only. Does not enqueue either legacy AE or
 * central jobs; the existing authenticated local jobs/submit handles the test. */
async function legacyPrepare(req:Request,{params}:{params:{projectId:string}}){
    if(!isolatedAirMotion(req.url))return NextResponse.json({error:'native_renderer_not_enabled'},{status:409})
    let backend:URL;try{backend=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL||'')}catch{return NextResponse.json({error:'isolated_backend_required'},{status:409})}
    if(process.env.AIR_MOTION_ISOLATED_BACKEND!=='local'||!['localhost','127.0.0.1','[::1]'].includes(backend.hostname))return NextResponse.json({error:'isolated_backend_required'},{status:409})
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


async function sceneRequest(req:Request,params:{projectId:string},body:any){
    const {isolatedSceneConfig,createSceneMotionLocal}=await import('@/lib/stdAirMotionLocal')
    const {createSceneMotionService,SceneMotionError}=await import('@/lib/stdAirMotionScene')
    const reply=(value:any,status=200)=>NextResponse.json(value,{status,headers:{'Cache-Control':'private, no-store'}})
    try{
        const cleanupOnly=['cancel','status'].includes(body.action)
        const central=centralAirMotion()||(cleanupOnly&&!!await motionPilot(db,true))
        const config=central?null:await isolatedSceneConfig(req.url) // Isolated mode retains its existing quarantine.
        const origin=req.headers.get('origin');if(origin&&origin!==new URL(req.url).origin)return reply({error:'origin_mismatch'},403)
        const auth=await requireStdUser(req);if(!auth.ok)return auth.response
        if(central){
            const u=new URL(req.url)
            if(req.headers.has('x-impersonate-email')||u.searchParams.has('impersonate')||u.searchParams.has('email'))throw new MotionPilotError('시험 기능은 해당 계정으로 직접 로그인한 경우에만 사용할 수 있습니다.')
            await requireMotionPilotOwner(db,params.projectId,auth.requester.email,auth.requester.user.id,cleanupOnly)
            await requireMotionPilotSession(req,auth.requester)
        }
        const transport=central?(await import('@/lib/stdAirMotionCentral')).createSceneMotionCentral(db,cleanupOnly):createSceneMotionLocal(config!)
        const service=createSceneMotionService(db,transport,freezeMotionCuts)
        const result=await service.handle({projectId:params.projectId,email:auth.requester.email,scene:body.scene,action:body.action,assetId:body.assetId})
        if(body.action==='result'){
            if(transport.playback)return new Response(null,{status:307,headers:{Location:await transport.playback(result.file),'Cache-Control':'private, no-store'}})
            const {readFile}=await import('node:fs/promises'),{createHash}=await import('node:crypto')
            const data=transport.read?await transport.read(result.file):await readFile(result.file);if(createHash('sha256').update(data).digest('hex')!==result.sha256)throw new SceneMotionError('영상 파일이 검증 후 변경되었습니다.')
            return new Response(new Uint8Array(data),{headers:{'Content-Type':'video/mp4','Cache-Control':'private, no-store','Content-Length':String(data.length)}})
        }
        return reply(result)
    }catch(error){return reply({error:error instanceof Error?error.message:'Motion 작업 오류',...(error instanceof SceneMotionError&&error.missing.length?{state:'preparation_required',missing:error.missing}:{})},error instanceof SceneMotionError||error instanceof MotionPilotError?error.status:409)}
}
export async function GET(req:Request,{params}:{params:{projectId:string}}){
    const q=new URL(req.url).searchParams
    const action=q.get('action')||'options'
    if(!['options','status','result'].includes(action))return NextResponse.json({error:'method_not_allowed'},{status:405})
    return sceneRequest(req,params,{action,scene:q.has('scene')?Number(q.get('scene')):undefined,assetId:q.get('asset')||undefined})
}
export async function POST(req:Request,{params}:{params:{projectId:string}}){
    let body:any;try{body=await req.clone().json()}catch{return legacyPrepare(req,{params})}
    if(body&&typeof body==='object'&&!Array.isArray(body)&&body.action){if(Object.keys(body).some(k=>!['scene','action'].includes(k)))return NextResponse.json({error:'server_owned_input_required'},{status:400});return sceneRequest(req,params,body)}
    return legacyPrepare(req,{params})
}

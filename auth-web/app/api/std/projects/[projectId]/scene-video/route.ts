import {readGenerationRequests} from '@/lib/stdSceneVideoStatus'
export const dynamic='force-dynamic'
export const maxDuration=60
type Context={params:{projectId:string}}
export async function GET(req:Request,{params}:Context){
    if(new URL(req.url).searchParams.has('references'))return(await import('@/lib/stdSceneVideoRequests')).readVideoReferenceAssets(req,params.projectId)
    return readGenerationRequests(req,params.projectId)
}
export async function POST(req:Request,ctx:Context){return(await import('@/lib/stdSceneVideoRequests')).submitPromptRequest(req,ctx,true)}
export async function PATCH(req:Request,{params}:Context){return(await import('@/lib/stdSceneVideoRequests')).cancelGenerationRequest(req,params.projectId)}

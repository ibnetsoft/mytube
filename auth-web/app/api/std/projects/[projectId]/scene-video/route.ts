import { readGenerationRequests, submitPromptRequest } from '@/lib/stdSceneVideoRequests'
export const dynamic = 'force-dynamic'
export const maxDuration = 60
type Context = { params: {projectId:string} }
export async function GET(req:Request,{params}:Context){return readGenerationRequests(req,params.projectId)}
export async function POST(req:Request,ctx:Context){return submitPromptRequest(req,ctx,true)}

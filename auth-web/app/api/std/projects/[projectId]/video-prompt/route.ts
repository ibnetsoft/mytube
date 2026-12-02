import { readPromptRequest, submitPromptRequest } from '@/lib/stdSceneVideoRequests'
export const dynamic = 'force-dynamic'
export const maxDuration = 60
export const GET = readPromptRequest
export async function POST(req:Request,ctx:{params:{projectId:string}}){return submitPromptRequest(req,ctx)}

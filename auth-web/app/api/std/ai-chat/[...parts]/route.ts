import {chatApi} from '@/lib/stdAiChatServer'
export const dynamic='force-dynamic'
export const GET=(req:Request,{params}:{params:{parts:string[]}})=>chatApi(req,params.parts)
export const POST=(req:Request,{params}:{params:{parts:string[]}})=>chatApi(req,params.parts)

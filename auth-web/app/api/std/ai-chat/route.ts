import {chatApi} from '@/lib/stdAiChatServer'
export const dynamic='force-dynamic'
export const GET=(req:Request)=>chatApi(req)
export const POST=(req:Request)=>chatApi(req)

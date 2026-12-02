import {previewVideoBatch,submitVideoBatch} from '@/lib/stdSceneVideoBatch'
export const dynamic='force-dynamic'
export const maxDuration=300
type Context={params:{projectId:string}}
export async function GET(req:Request,{params}:Context){return previewVideoBatch(req,params.projectId)}
export async function POST(req:Request,{params}:Context){return submitVideoBatch(req,params.projectId)}

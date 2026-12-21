import {requireSuperAdmin,isAuthResponse} from '../_auth'
import {commerceBody} from '@/lib/stdCommerceIntegration'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {loadAutopilotPolicy,saveAutopilotPolicy} from '@/lib/commerceAutopilotPolicy'
export const dynamic='force-dynamic'
const headers={'Cache-Control':'private, no-store'}
export async function GET(req:Request){const a=await requireSuperAdmin(req);if(isAuthResponse(a))return a;try{return Response.json(await loadAutopilotPolicy(),{headers})}catch{return Response.json({error:'관리자 정책 조회 실패'},{status:503,headers})}}
export async function POST(req:Request){const a=await requireSuperAdmin(req);if(isAuthResponse(a))return a;if(!commerceSameOrigin(req))return Response.json({error:'같은 AIR 화면에서 저장하세요.'},{status:403,headers});try{return Response.json(await saveAutopilotPolicy(await commerceBody(req),a.user.email!),{headers})}catch(e:any){return Response.json({error:e.message},{status:e.status||400,headers})}}

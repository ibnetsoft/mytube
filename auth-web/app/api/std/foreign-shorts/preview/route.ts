import {NextResponse} from 'next/server'
import {requireStdUser} from '@/lib/stdWeb'
import {foreignPreviewUrl} from '@/lib/stdForeignShorts'
export const dynamic='force-dynamic'
export async function GET(req:Request){
 const auth=await requireStdUser(req);if(!auth.ok)return auth.response
 const url=new URL(req.url)
 try{const signed=await foreignPreviewUrl(auth.requester.email.toLowerCase(),url.searchParams.get('job')||'',url.searchParams.get('sha')||'',url.searchParams.get('download')==='1'),headers={'Cache-Control':'private, no-store','Vary':'Authorization, Cookie, x-impersonate-email','Referrer-Policy':'no-referrer'};return url.searchParams.get('delivery')==='url'?NextResponse.json({url:signed},{headers}):NextResponse.redirect(signed,{headers})}
 catch{return NextResponse.json({error:'내 미리보기를 찾지 못했습니다.'},{status:404,headers:{'Cache-Control':'no-store'}})}
}

import { requireAdmin, isAuthResponse } from '../_auth'
import { createHash } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { parseVideoCategory } from '@/lib/videoCategories'
import { listVideoCategories, saveCategory } from '@/lib/videoCategoryStore'
export const dynamic='force-dynamic'
export async function GET(req:Request) {
    const auth=await requireAdmin(req)
    if(isAuthResponse(auth)) return auth
    try { return Response.json({categories:await listVideoCategories()}) }
    catch { return Response.json({error:'영상 카테고리 조회 실패'},{status:502}) }
}
async function save(req:Request) {
    const auth=await requireAdmin(req)
    if(isAuthResponse(auth)) return auth
    const body=await req.json().catch(()=>null)
    const c=parseVideoCategory(body)
    if(!c) return Response.json({error:'이름, 스타일, 길이 또는 입력 항목을 확인하세요.'},{status:400})
    try {
        if(body.upload) {
            if(typeof body.upload!=='string' || body.upload.length>240000 || !/^data:image\/webp;base64,[a-zA-Z0-9+/]+=*$/u.test(body.upload)) return Response.json({error:'카드 이미지를 다시 선택하세요.'},{status:400})
            const bytes=Buffer.from(body.upload.split(',')[1],'base64')
            if(bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP') return Response.json({error:'WebP 이미지 형식 오류'},{status:400})
            c.image=createHash('sha256').update(bytes).digest('hex')
            const {error}=await supabaseAdmin.from('global_settings').upsert({key:'video-card:'+c.image,value:bytes.toString('base64')},{onConflict:'key',ignoreDuplicates:true})
            if(error) throw Error()
        }
        const category=await saveCategory(c,req.method==='PUT',body.revision)
        if(!category) return Response.json({error:'이름이 중복되거나 설정이 변경되었습니다. 목록을 다시 확인하세요.'},{status:409})
        return Response.json({category},{status:req.method==='PUT'?200:201})
    } catch { return Response.json({error:'카테고리 저장 실패'},{status:502}) }
}
export {save as POST,save as PUT}

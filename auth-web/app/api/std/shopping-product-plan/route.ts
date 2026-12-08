import { NextResponse } from 'next/server'
import { requireStdUser } from '@/lib/stdWeb'
import { previewShoppingProduct, publicProductUrl } from '@/lib/shoppingProductSource'
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 40
export async function POST(req: Request) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response
    let value: any
    try {
        const reader=req.body?.getReader(); if(!reader) throw new Error('상품 URL을 입력하세요.')
        const chunks: Uint8Array[]=[]; let size=0
        while(true) { const {done,value:chunk}=await reader.read(); if(done)break; size+=chunk.length; if(size>64000){await reader.cancel();throw new Error('상품 자료 입력 용량을 초과했습니다.')} chunks.push(chunk) }
        value=JSON.parse(Buffer.concat(chunks).toString('utf8'))
        publicProductUrl(value.product_url)
        if(value.details != null && (typeof value.details!=='string' || value.details.length>12000)) throw new Error('추가 상품 설명은 12,000자 이하로 입력하세요.')
    } catch(e) { return NextResponse.json({error:e instanceof Error ? e.message : '상품 입력을 확인하세요.'},{status:400}) }
    try { return NextResponse.json(await previewShoppingProduct(value.product_url,value.details || ''),{headers:{'Cache-Control':'no-store'}}) }
    catch { return NextResponse.json({error:'상품 페이지를 분석하지 못했습니다. 공개 단일 상품 URL인지 확인하고, 접근 제한이 있으면 다른 URL을 사용하세요.'},{status:422}) }
}

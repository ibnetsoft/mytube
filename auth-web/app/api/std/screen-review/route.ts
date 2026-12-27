import { NextResponse } from 'next/server'
import { requireStdUser } from '@/lib/stdWeb'
import { cleanTitle, collectReview } from '@/lib/screenReviewSources'

export const dynamic='force-dynamic'
export const maxDuration=45

export async function GET(req:Request) {
    const auth=await requireStdUser(req)
    if (!auth.ok) return auth.response
    const name=cleanTitle(new URL(req.url).searchParams.get('title'))
    const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
    if (!name) return reply({error:'작품 제목을 100자 이내로 입력하세요.'},400)
    const signal=AbortSignal.any([req.signal,AbortSignal.timeout(35000)])
    try { return reply(await collectReview(name,signal)) }
    catch (e) {
        if (signal.aborted) return reply({error:'작품 조회 시간이 초과됐습니다. 다시 검색하세요.'},504)
        return reply({error:e instanceof Error && /^(제목이|작품 정보)/.test(e.message) ? e.message : '작품 자료를 확인할 수 없습니다.'},404)
    }
}

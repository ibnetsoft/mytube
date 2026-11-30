import { NextResponse } from 'next/server'
import { requireStdUser } from '@/lib/stdWeb'
import { sceneSfxInput, sceneSfxRequest, SceneSfxError } from '@/lib/stdSceneSfxGeneration'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 120
const headers = { 'Cache-Control': 'private, no-store' }
type Context = { params: { projectId: string } }

async function handle(req: Request, { params }: Context, post: boolean) {
    try {
        const auth = await requireStdUser(req)
        if (!auth.ok) return auth.response
        const projectId = params.projectId
        if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(projectId)) throw new SceneSfxError(404, '프로젝트를 찾을 수 없습니다.')
        const scene = new URL(req.url).searchParams.get('scene') || ''
        if (!/^[1-9]\d{0,9}$/.test(scene) || Number(scene) > 2147483647) throw new SceneSfxError(400, '씬 번호를 확인해 주세요.')
        let sound
        if (post) {
            const body = await req.json().catch(() => { throw new SceneSfxError(400, '효과음 요청 형식을 확인해 주세요.') })
            sound = sceneSfxInput(body)
        }
        const { status, body } = await sceneSfxRequest({ projectId, owner: auth.requester.email, number: Number(scene) }, sound)
        return NextResponse.json(body, { status, headers })
    } catch (error) {
        const known = error instanceof SceneSfxError
        return NextResponse.json({ error: known ? error.message : '씬 효과음을 불러올 수 없습니다.' }, { status: known ? error.status : 503, headers })
    }
}

export function GET(req: Request, ctx: Context) { return handle(req, ctx, false) }
export function POST(req: Request, ctx: Context) { return handle(req, ctx, true) }

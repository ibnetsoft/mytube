import { readSelection } from '@/lib/videoCategoryStore'
import { fetchYoutubeSourceDuration } from '@/lib/youtubeSourceDuration'
import { NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { requireStdUser } from '@/lib/stdWeb'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { validateTopicSubmission } from '@/lib/topicSubmission'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(req: Request) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response
    const { data, error } = await supabaseAdmin.from('user_topic_submissions')
        .select('id,title,status,job_id,review_note,created_at,reviewed_at,request_data')
        .eq('owner_email', auth.requester.email.toLowerCase()).order('created_at', { ascending: false }).limit(100)
    if (error) return NextResponse.json({ error: '토픽 목록을 불러오지 못했습니다.' }, { status: 502 })
    const categories = await supabaseAdmin.from('categories').select('id,name').order('name', { ascending: true })
    if (categories.error) return NextResponse.json({ error: '카테고리 목록을 불러오지 못했습니다.' }, { status: 502 })
    const ids = (data || []).map(row => row.job_id).filter(Boolean)
    const jobs = ids.length ? await supabaseAdmin.from('script_worker_jobs').select('id,status,stage:job_record->>stage,error:job_record->>error').in('id', ids) : { data: [], error: null }
    return NextResponse.json({ categories: categories.data || [], items: (data || []).map(row => {
        const job = jobs.data?.find(job => job.id === row.job_id)
        return {
        id: row.id,
        title: row.title,
        status: row.status,
        job_id: row.job_id,
        review_note: row.review_note,
        created_at: row.created_at,
        reviewed_at: row.reviewed_at,
        ae_scene_delivery: 'gcs',
        ...(row.request_data?.content_type === 'shopping_shorts' ? {
            content_type: 'shopping_shorts', product_url: row.request_data.product_url,
            job_stage: typeof job?.stage === 'string' ? job.stage.slice(0, 500) : null,
            job_error: typeof job?.error === 'string' ? job.error.slice(0, 500) : null,
        } : {}),
        job_status: job?.status || null,
    } }) })
}

export async function POST(req: Request) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response
    let payload
    try {
        // Bound the actual stream, including chunked requests without Content-Length.
        const reader = req.body?.getReader()
        if (!reader) throw new Error('입력 내용이 없습니다.')
        const chunks: Uint8Array[] = []; let size = 0
        while (true) {
            const { done, value } = await reader.read()
            if (done) break
            size += value.length
            if (size > 2300000) { await reader.cancel(); throw new Error('등록 용량을 초과했습니다.') }
            chunks.push(value)
        }
        const input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        const selection = input.category_selection
        if (selection) {
            const { category, notes } = await readSelection(selection,'topic')
            if ((input.output_format?.mode==='shorts') !== (category.format==='shorts') || input.shorts_resource) throw Error('카테고리 형식을 확인하세요.')
            input.category=category.name
            input.image_style=selection.style
            if(category.format==='shorts') input.shorts_production={...input.shorts_production,target_seconds:selection.length}
            else input.duration_minutes=selection.length
            payload=validateTopicSubmission(input)
            payload={...payload,requirements:[payload.requirements,notes].filter(Boolean).join('\n'),category_selection:{ name:category.name,format:category.format,revision:category.revision,style:selection.style,length:selection.length,answers:category.form!.fields.map((field,i)=>({label:field.label,value:selection.answers[i]})) }}
        } else payload=validateTopicSubmission(input)
    } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : '입력을 확인하세요.' }, { status: 400 })
    }
    if (payload.output_format?.mode !== 'shorts' && payload.script_style === 'japanese_domestic_drama' && payload.youtube_url) {
        try {
            const settings=await supabaseAdmin.from('global_settings').select('key,value').in('key',['sys_api_youtube','sys_api_youtube_keys'])
            const split=(v:unknown)=>String(v||'').split(/[\s,;]+/).filter(Boolean)
            const keys=[...split(process.env.YOUTUBE_API_KEY),...split(process.env.YOUTUBE_API_KEYS),...(settings.data||[]).flatMap((r:any)=>split(r.value))]
            const source=await fetchYoutubeSourceDuration(payload.youtube_url,keys)
            payload={...payload,...source,duration_seconds:source.source_duration_seconds,duration_minutes:Math.ceil(source.source_duration_seconds/60),duration_mode:'source_video'}
        } catch { return NextResponse.json({error:'원본 YouTube 영상의 실제 길이를 확인하지 못했습니다. 공개 녹화 영상과 API 연결을 확인하세요.'},{status:422}) }
    }
    const key = req.headers.get('idempotency-key') || ''
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) return NextResponse.json({ error: '등록 ID가 올바르지 않습니다.' }, { status: 400 })
    const owner = auth.requester.email.toLowerCase()
    const { error } = await supabaseAdmin.from('user_topic_submissions').insert({ id: key || randomUUID(), owner_email: owner, title: payload.title, request_data: payload })
    if (error?.code === '23505') {
        const existing = await supabaseAdmin.from('user_topic_submissions').select('id').eq('id', key).eq('owner_email', owner).maybeSingle()
        if (existing.data) return NextResponse.json({ id: key })
    }
    if (error) return NextResponse.json({ error: '토픽 저장에 실패했습니다. 다시 시도하세요.' }, { status: 502 })
    return NextResponse.json({ id: key }, { status: 201 })
}

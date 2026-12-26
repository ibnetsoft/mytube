import {supabaseAdmin} from '@/lib/supabaseAdmin'
export async function GET(_req:Request,{params}:{params:{hash:string}}) {
    if(!/^[a-f0-9]{64}$/.test(params.hash)) return new Response(null,{status:404})
    const {data,error}=await supabaseAdmin.from('global_settings').select('value').eq('key','video-card:'+params.hash).maybeSingle()
    if(error || !data) return new Response(null,{status:error?503:404})
    return new Response(new Uint8Array(Buffer.from(data.value,'base64')),{headers:{'Content-Type':'image/webp','Cache-Control':'public, max-age=31536000, immutable','X-Content-Type-Options':'nosniff'}})
}

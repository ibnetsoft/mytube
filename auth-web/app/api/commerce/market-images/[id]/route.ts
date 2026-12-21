import {domesticPublishedPhoto} from '@/lib/domesticMarketImages'
export const dynamic='force-dynamic'
export const maxDuration=60
export async function GET(_req:Request,{params}:{params:{id:string}}){try{const image=await domesticPublishedPhoto(params.id);if(!image)return new Response(null,{status:404});return new Response(new Uint8Array(image.buffer),{headers:{'Content-Type':'image/jpeg','Content-Length':String(image.buffer.length),'Cache-Control':'public, max-age=86400, immutable','X-Content-Type-Options':'nosniff',ETag:'"'+image.sha256+'"'}})}catch{return new Response(null,{status:503})}}

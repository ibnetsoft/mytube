import {createHash} from 'node:crypto'
import sharp from 'sharp'
import {commerceBody,commercePrincipal,commerceConnection} from '@/lib/stdCommerceIntegration'
import {fetchPublicProduct} from '@/lib/shoppingProductSource'
import {uploadGcsBuffer,createGcsSignedReadUrl,getGcsObjectMetadata} from '@/lib/gcsStorage'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
export const dynamic='force-dynamic'
export const maxDuration=60
const headers={'Cache-Control':'private, no-store'},MAX=4*1024*1024
export async function POST(req:Request){
    try{
        const principal=await commercePrincipal(req)
        if(!principal.external&&!commerceSameOrigin(req))return Response.json({error:'동일한 AIR Studio 화면에서 요청하세요.'},{status:403,headers})
        let data:Buffer,mime:string,connectionId:string|undefined,originalUrl:string|undefined
        if(req.headers.get('content-type')?.startsWith('multipart/form-data')){
            const reader=req.body?.getReader();if(!reader)throw Error('사진 파일을 선택하세요.')
            const chunks:Uint8Array[]=[];let size=0
            while(true){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>MAX+64000){await reader.cancel();return Response.json({error:'사진은 4MB 이하로 올려주세요.'},{status:413,headers})}chunks.push(r.value)}
            const form=await new Response(Buffer.concat(chunks),{headers:{'Content-Type':req.headers.get('content-type')!}}).formData()
            connectionId=(await commerceConnection(principal,String(form.get('connection_id')||''))).id
            const file=form.get('file');if(!file||typeof file==='string'||file.size>MAX)throw Error('4MB 이하의 사진 파일을 선택하세요.')
            data=Buffer.from(await file.arrayBuffer());mime=file.type
        }else{
            const body=await commerceBody(req),c=await commerceConnection(principal,body.connection_id);connectionId=c.id
            if(body.action==='refresh'){
                if(!/^upload-[a-f0-9]{64}$/.test(body.id)||!['image/jpeg','image/png','image/webp'].includes(body.mime_type))throw Error('저장된 원본 사진을 확인하세요.')
                const extension=body.mime_type==='image/jpeg'?'jpg':body.mime_type.slice(6),path=`commerce-sources/${c.id}/${body.id.slice(7)}.${extension}`
                const meta=await getGcsObjectMetadata({objectPath:path});if(meta.size>MAX||meta.contentType!==body.mime_type)throw Error('저장된 원본 사진 형식이 다릅니다.')
                return Response.json({id:body.id,sha256:body.id.slice(7),mime_type:body.mime_type,url:await createGcsSignedReadUrl({objectPath:path,expiresInMinutes:7*24*60})},{headers})
            }
            const fetched=await fetchPublicProduct(body.url,'image');data=fetched.raw;mime=fetched.source.content_type.split(';')[0].trim().toLowerCase();originalUrl=fetched.source.final_url
        }
        if(data.length>MAX||!['image/jpeg','image/png','image/webp'].includes(mime))throw Error('JPG·PNG·WebP 사진을 선택하세요.')
        const image=sharp(data,{limitInputPixels:32000000}),meta=await image.metadata()
        if(!meta.width||!meta.height||Math.min(meta.width,meta.height)<256||!['jpeg','png','webp'].includes(meta.format||'')||meta.pages&&meta.pages>1)throw Error('단일 원본 사진은 짧은 변 256px 이상이어야 합니다. 크기·형식을 확인하세요.')
        const actualMime=meta.format==='jpeg'?'image/jpeg':'image/'+meta.format;if(actualMime!==mime)throw Error('사진 파일의 실제 형식이 다릅니다.')
        // Decode all pixels before accepting an original. Keep the original bytes.
        await image.stats()
        const sha=createHash('sha256').update(data).digest('hex')
        if(originalUrl)return Response.json({id:'url-'+sha,sha256:sha,mime_type:mime,url:originalUrl,width:meta.width,height:meta.height},{headers})
        const ext=mime==='image/jpeg'?'jpg':mime.slice(6),path=`commerce-sources/${connectionId}/${sha}.${ext}`
        await uploadGcsBuffer({objectPath:path,buffer:data,contentType:mime})
        return Response.json({id:'upload-'+sha,sha256:sha,mime_type:mime,url:await createGcsSignedReadUrl({objectPath:path,expiresInMinutes:7*24*60}),width:meta.width,height:meta.height},{headers})
    }catch(e:any){return Response.json({error:e.status||/^(사진|상품|저장된|단일|4MB|JPG)/.test(e.message||'')?e.message:'상품 원본 사진을 확인하지 못했습니다.'},{status:e.status||400,headers})}
}

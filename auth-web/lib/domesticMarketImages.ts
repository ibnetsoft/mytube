import {createHash,createHmac} from 'node:crypto'
import sharp from 'sharp'
import {supabaseAdmin} from './supabaseAdmin'
import {fetchPublicProduct} from './shoppingProductSource'
import {uploadGcsBuffer,downloadGcsObject} from './gcsStorage'
import type {CommercePhoto} from './commerceCatalog'

export async function domesticSquarePhoto(photo:CommercePhoto){
    const {raw}=await fetchPublicProduct(photo.url,'image');if(createHash('sha256').update(raw).digest('hex')!==photo.sha256)throw Error('상품 원본 사진이 변경되었습니다.')
    return sharp(raw).rotate().resize({width:1000,height:1000,fit:'contain',background:'#ffffff'}).jpeg({quality:92}).toBuffer()
}
// Naver gallery and detail images have different jobs. Never squeeze a long
// specification sheet into the square gallery rendition used by other markets.
export async function domesticNaverPhotos(photo:CommercePhoto){
    const {raw}=await fetchPublicProduct(photo.url,'image');if(createHash('sha256').update(raw).digest('hex')!==photo.sha256)throw Error('상품 원본 사진이 변경되었습니다.')
    const source=sharp(raw,{limitInputPixels:32000000}).rotate(),square=await source.clone().resize({width:1000,height:1000,fit:'contain',background:'#ffffff'}).jpeg({quality:92}).toBuffer()
    const resized=await source.clone().resize({width:1000,withoutEnlargement:true}).png().toBuffer(),meta=await sharp(resized).metadata(),details:Buffer[]=[]
    if(!meta.width||!meta.height||meta.height>96000)throw Error('상세 이미지 크기를 확인하세요.')
    for(let top=0;top<meta.height;top+=6000){const image=await sharp(resized).extract({left:0,top,width:meta.width,height:Math.min(6000,meta.height-top)}).jpeg({quality:92}).toBuffer();if(image.length>3*1024*1024)throw Error('상세 이미지 파일을 더 작게 나누어 주세요.');details.push(image)}
    return{square,details}
}
// Marketing-only rendition. Created only for an explicitly queued seller listing;
// originals remain private and unchanged. The opaque URL has no expiry/query string.
export async function publishDomesticPhoto(owner:string,photo:CommercePhoto){
    const buffer=await domesticSquarePhoto(photo),sha=createHash('sha256').update(buffer).digest('hex'),secret=process.env.DOMESTIC_MARKET_ENCRYPTION_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY
    if(!secret)throw Error('상품 이미지 연결 설정이 필요합니다.')
    const id=createHmac('sha256',secret).update('domestic-square-v1:'+owner.toLowerCase()+':'+sha).digest('hex'),key='domestic_market_image_v1:'+id
    const objectPath='commerce-market-images/'+id+'/'+sha+'.jpg',stored=await uploadGcsBuffer({objectPath,buffer,contentType:'image/jpeg'})
    const record={kind:'domestic_marketing_rendition',bucket:stored.bucket,object_path:stored.path,sha256:sha,bytes:buffer.length,source_sha256:photo.sha256,dimensions:[1000,1000]}
    const result=await supabaseAdmin.from('global_settings').insert({key,value:JSON.stringify(record),updated_at:new Date().toISOString()});if(result.error&&result.error.code!=='23505')throw Error('등록용 상품 이미지 저장 실패')
    return'https://studio.airing.work/api/commerce/market-images/'+id+'.jpg'
}
export async function domesticPublishedPhoto(id:string){
    if(!/^[a-f0-9]{64}\.jpg$/.test(id))return null
    const row=await supabaseAdmin.from('global_settings').select('value').eq('key','domestic_market_image_v1:'+id.slice(0,-4)).abortSignal(AbortSignal.timeout(10000)).maybeSingle();if(row.error||!row.data)return null
    const record=JSON.parse(row.data.value);if(record.kind!=='domestic_marketing_rendition'||!/^commerce-market-images\/[a-f0-9]{64}\/[a-f0-9]{64}\.jpg$/.test(record.object_path)||record.bytes>3*1024*1024)return null
    const buffer=await downloadGcsObject({bucket:record.bucket,objectPath:record.object_path});if(buffer.length!==record.bytes||createHash('sha256').update(buffer).digest('hex')!==record.sha256)return null
    return{buffer,sha256:record.sha256}
}

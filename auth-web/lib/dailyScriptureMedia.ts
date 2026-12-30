import {fortuneHash,type FortuneContent,type FortuneSettings} from './dailyFortune'
import {renderFortuneVideo} from './dailyFortuneMedia'
import {FortuneMedia} from './dailyFortuneService'
import {renderScriptureImage} from './dailyScriptureArtwork'
import {scriptureMusicWav} from './dailyScriptureMusic'
import type {ScriptureContent} from './dailyScriptureContent'
import {uploadGcsBuffer,downloadGcsObject,getGcsPublicationMetadata} from './gcsStorage'
import {shoppingMp4Info} from './stdShoppingMedia'
export class DailyScriptureMedia extends FortuneMedia{
    async create(owner:string,id:string,base:FortuneContent,settings:FortuneSettings){
        const image=await renderScriptureImage(base as unknown as ScriptureContent),video=await renderFortuneVideo(image.png,settings,undefined,scriptureMusicWav(settings.duration)),info=shoppingMp4Info(video)
        if(info.width!==1080||info.height!==1920||Math.abs(info.duration_seconds-30)>.1)throw Error('말씀 영상 규격을 확인하세요.')
        const upload=async(data:Buffer,ext:string,mime:string)=>{const sha256=fortuneHash(data),stored=await uploadGcsBuffer({objectPath:`daily-fortune/${fortuneHash(owner)}/${id}/${sha256}.${ext}`,data,contentType:mime}),meta=await getGcsPublicationMetadata({bucket:stored.bucket,objectPath:stored.path}),read=await downloadGcsObject({bucket:stored.bucket,objectPath:stored.path});if(meta.size!==data.length||fortuneHash(read)!==sha256)throw Error('저장된 말씀 파일이 원본과 다릅니다.');return{bucket:stored.bucket,path:stored.path,generation:meta.generation,size:data.length,sha256,mime}}
        return{image:await upload(image.png,'png','image/png'),video:await upload(video,'mp4','video/mp4'),layout:image.layout,duration:30,music:'gentle'}
    }
}

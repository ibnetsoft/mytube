import {fortuneHash,type FortuneContent,type FortuneSettings} from './dailyFortune'
import {renderFortuneVideo} from './dailyFortuneMedia'
import {FortuneMedia} from './dailyFortuneService'
import {uploadGcsBuffer,downloadGcsObject,getGcsPublicationMetadata} from './gcsStorage'
import {shoppingMp4Info} from './stdShoppingMedia'
import type {EnglishContent} from './englishFortune'
import {renderEnglishFortuneImage} from './englishFortuneArtwork'
export class EnglishFortuneMedia extends FortuneMedia{
    async create(owner:string,id:string,base:FortuneContent,settings:FortuneSettings){
        const content=base as unknown as EnglishContent,image=await renderEnglishFortuneImage(content),video=await renderFortuneVideo(image.png,settings,image.intro_png?{png:image.intro_png,seconds:5}:undefined),info=shoppingMp4Info(video)
        if(info.width!==1080||info.height!==1920||Math.abs(info.duration_seconds-settings.duration)>.1)throw Error('영어 운세 영상 규격을 확인하세요.')
        const upload=async(data:Buffer,ext:string,mime:string)=>{const sha256=fortuneHash(data),stored=await uploadGcsBuffer({objectPath:`daily-fortune/${fortuneHash(owner)}/${id}/${sha256}.${ext}`,data,contentType:mime}),m=await getGcsPublicationMetadata({bucket:stored.bucket,objectPath:stored.path}),raw=await downloadGcsObject({bucket:stored.bucket,objectPath:stored.path});if(m.size!==data.length||fortuneHash(raw)!==sha256)throw Error('저장된 영어 운세 파일을 확인하지 못했습니다.');return{bucket:stored.bucket,path:stored.path,generation:m.generation,size:data.length,sha256,mime}}
        const png=await upload(image.png,'png','image/png'),mp4=await upload(video,'mp4','video/mp4');return{image:png,video:mp4,layout:image.layout,duration:settings.duration,music:settings.music}
    }
}

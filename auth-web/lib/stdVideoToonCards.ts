import sharp from 'sharp'
import {createHash} from 'node:crypto'
import path from 'node:path'
import {existsSync} from 'node:fs'
import {uploadGcsBuffer} from './gcsStorage'
import {toonMessageGraphics} from './stdVideoToonGraphics'
import type {FrozenToon} from './stdVideoToon'
export async function materializeToonCards(f:FrozenToon,projectId:string,aspect:string,persist:boolean){
    if(f.scene.kind!=='messenger')return f
    const size=aspect==='9:16'?[1080,1920]:[1920,1080]
    const cards=[]
    const relative='public/fonts/NotoSansKR-Bold.ttf',fontfile=existsSync(path.join(process.cwd(),relative))?path.join(process.cwd(),relative):path.join(process.cwd(),'auth-web',relative)
    for(const card of toonMessageGraphics(f,size[0],size[1])){
        const layers=[]
        for(const run of card.runs){
            if(!run.text.trim())continue
            const escaped=run.text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
            const input=await sharp({text:{text:`<span foreground="${run.color}">${escaped}</span>`,font:`Noto Sans KR Bold ${run.size}`,fontfile,rgba:true,dpi:72}}).png().toBuffer()
            layers.push({input,left:Math.round(run.x),top:Math.round(run.y)})
        }
        const png=await sharp(Buffer.from(card.svg.replace(/<text\b[^>]*>[\s\S]*?<\/text>/g,''))).composite(layers).png().toBuffer(),sha256=createHash('sha256').update(png).digest('hex')
        if(persist){const stored=await uploadGcsBuffer({objectPath:`std-video-toon/${projectId}/cards/${sha256}.png`,data:png,contentType:'image/png'});cards.push({at:card.at,sha256,gcs_bucket:stored.bucket,gcs_path:stored.path})}
        else cards.push({at:card.at,sha256,data_url:'data:image/png;base64,'+png.toString('base64')})
    }
    return {...f,cards}
}

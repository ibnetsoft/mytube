/** Freeze editor-sized portrait captions for renderers with older percentage
 * handling. This changes picture line breaks only; words/recording stay bound. */
export function freezePortraitSubtitles(rows:any[],settings:any,width=1080) {
    const value=Number(settings.subtitle_font_size??5)
    const pixels=value>=.1&&value<=20 ? width*Math.min(22,Math.max(13,value*2.8))/440 : value
    if(!Number.isFinite(pixels)||pixels<=0)return {rows,settings:{}}
    const limit=Math.max(4,Math.min(Number(settings.subtitle_max_chars)||20,Math.floor((width*.9-2*pixels*.6)/pixels)))
    const wrap=(text:string)=>text.split('\n').flatMap(paragraph=>{
        const lines:string[]=[],words=paragraph.trim().split(/\s+/u);let line=''
        for(const word of words){
            if(line&&Array.from(line+' '+word).length>limit){lines.push(line);line=''}
            const chars=Array.from(word)
            while(chars.length>limit){if(line){lines.push(line);line=''}lines.push(chars.splice(0,limit).join(''))}
            const tail=chars.join('');if(tail)line+=(line?' ':'')+tail
        }
        if(line)lines.push(line)
        return lines
    }).join('\n')
    return {rows:rows.map(row=>({...row,text:wrap(String(row.text||''))})),settings:{subtitle_font_size:Number(pixels.toFixed(3)),subtitle_portrait_wrap:true,subtitle_layout_contract:'portrait_frozen_pixels_and_lines/v1'}}
}
export function stdRenderWorkerMode(project: any, renderConfig: any): 'gcs_portrait_v1' | 'gcs_api' {
    return renderConfig?.render_settings?.subtitle_layout_contract === 'portrait_frozen_pixels_and_lines/v1'
        && project?.project_payload?.structure?.shopping_video_plan?.contract === 'shopping_shorts_plan/v1'
        ? 'gcs_portrait_v1' : 'gcs_api'
}

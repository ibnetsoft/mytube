import {createHash} from 'crypto'
export const shoppingHash=(value:any)=>createHash('sha256').update(typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value)).digest('hex')
export function shoppingId(run:string,kind:string) {const h=shoppingHash([run,kind]);return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`}
/** Container/file checks, not a perceptual video/audio quality approval. */
export function shoppingMp4Info(bytes:Buffer,expected={width:1080,height:1920}) {
    function boxes(start:number,end:number) {const found:any[]=[];for(let p=start;p+8<=end;){let size=bytes.readUInt32BE(p),header=8;if(size===1){if(p+16>end)throw Error('잘린 MP4입니다.');size=Number(bytes.readBigUInt64BE(p+8));header=16}if(size===0)size=end-p;if(size<header||p+size>end)throw Error('잘린 MP4입니다.');found.push({type:bytes.toString('ascii',p+4,p+8),start:p+header,end:p+size});p+=size}return found}
    const top=boxes(0,bytes.length),moov=top.find(b=>b.type==='moov')
    if(!top.some(b=>b.type==='ftyp')||!top.some(b=>b.type==='mdat'&&b.end>b.start)||!moov)throw Error('실제 MP4 컨테이너를 확인하지 못했습니다.')
    const tracks=boxes(moov.start,moov.end).filter(b=>b.type==='trak').map(trak=>{
        const children=boxes(trak.start,trak.end),tkhd=children.find(b=>b.type==='tkhd'),mdia=children.find(b=>b.type==='mdia')
        if(!tkhd||!mdia)throw Error('MP4 트랙이 불완전합니다.')
        const media=boxes(mdia.start,mdia.end),hdlr=media.find(b=>b.type==='hdlr'),mdhd=media.find(b=>b.type==='mdhd')
        if(!hdlr||!mdhd)throw Error('MP4 시간축이 없습니다.')
        const v=bytes[mdhd.start],offset=mdhd.start+(v===1?20:12),scale=bytes.readUInt32BE(offset)
        const duration=(v===1?Number(bytes.readBigUInt64BE(offset+4)):bytes.readUInt32BE(offset+4))/scale
        return {kind:bytes.toString('ascii',hdlr.start+8,hdlr.start+12),duration,width:bytes.readUInt32BE(tkhd.end-8)/65536,height:bytes.readUInt32BE(tkhd.end-4)/65536}
    })
    const video=tracks.find(t=>t.kind==='vide'),audio=tracks.find(t=>t.kind==='soun')
    if(!video||!audio||video.width!==expected.width||video.height!==expected.height||!Number.isFinite(video.duration)||video.duration<=0||Math.abs(video.duration-audio.duration)>.6)throw Error('영상 규격·음성 트랙 또는 길이를 확인하세요.')
    return {width:video.width,height:video.height,duration_seconds:video.duration,audio_duration_seconds:audio.duration,tracks:tracks.length}
}

export function shoppingSource(project:any,scenes:any[]) {
    const p=project.project_payload||{}
    return shoppingHash({script:p.script,subtitles:p.subtitles,structure:p.structure,render_settings:p.render_settings,cover:p.shorts_cover_design,
        audio:project.progress_payload?.tts_asset_id,scenes:scenes.map(s=>[s.id,s.scene_number,s.updated_at,s.generated_image_url,s.generated_video_url,s.metadata])})
}

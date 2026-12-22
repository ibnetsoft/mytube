/** Read actual MP4 tracks; independent of a shopping or rendering queue. */
export function foreignMp4Info(bytes:Buffer,layout:string){
 function boxes(start:number,end:number){const out:any[]=[];for(let p=start;p+8<=end;){let size=bytes.readUInt32BE(p),header=8;if(size===1){if(p+16>end)throw Error('잘린 MP4입니다.');size=Number(bytes.readBigUInt64BE(p+8));header=16}if(size===0)size=end-p;if(!Number.isSafeInteger(size)||size<header||p+size>end)throw Error('잘린 MP4입니다.');out.push({type:bytes.toString('ascii',p+4,p+8),start:p+header,end:p+size});p+=size}return out}
 const top=boxes(0,bytes.length),moov=top.find(b=>b.type==='moov')
 if(!moov||!top.some(b=>b.type==='ftyp')||!top.some(b=>b.type==='mdat'&&b.end>b.start))throw Error('실제 MP4 파일을 확인하세요.')
 const tracks=boxes(moov.start,moov.end).filter(t=>t.type==='trak').map(t=>{
  const children=boxes(t.start,t.end),tkhd=children.find(b=>b.type==='tkhd'),mdia=children.find(b=>b.type==='mdia');if(!tkhd||!mdia)throw Error('MP4 트랙이 없습니다.')
  const media=boxes(mdia.start,mdia.end),h=media.find(b=>b.type==='hdlr'),d=media.find(b=>b.type==='mdhd');if(!h||!d)throw Error('MP4 시계가 없습니다.')
  const p=d.start+(bytes[d.start]===1?20:12),scale=bytes.readUInt32BE(p),duration=(bytes[d.start]===1?Number(bytes.readBigUInt64BE(p+4)):bytes.readUInt32BE(p+4))/scale
  return {kind:bytes.toString('ascii',h.start+8,h.start+12),width:bytes.readUInt32BE(tkhd.end-8)/65536,height:bytes.readUInt32BE(tkhd.end-4)/65536,duration}
 })
 const v=tracks.find(t=>t.kind==='vide'),a=tracks.find(t=>t.kind==='soun'),height=['square','landscape'].includes(layout)?1080:1920,width=layout==='landscape'?1920:1080
 if(!['portrait','square','square_panel','landscape'].includes(layout)||!v||!a||v.width!==width||v.height!==height||!Number.isFinite(v.duration)||v.duration<=0||Math.abs(v.duration-a.duration)>.15)throw Error('선택 비율·음성 트랙·영상 시계를 확인하세요.')
 return {width:v.width,height:v.height,duration_seconds:v.duration,audio_duration_seconds:a.duration,tracks:tracks.length}
}

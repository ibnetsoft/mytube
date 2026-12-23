import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {getConfiguredElevenLabsKeys} from './elevenLabsKeys'
const sha=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex')

// A durable receipt is written BEFORE the paid call. Unknown outcomes are never resubmitted.
export async function generateNewsMusic(input:{jobId:string;prompt:string;duration:number;binding:string},check:()=>Promise<unknown>){
 if(!/^[a-f0-9-]{36}$/i.test(input.jobId)||!Number.isFinite(input.duration)||input.duration<3||input.duration>600||typeof input.prompt!=='string'||input.prompt.length<20||input.prompt.length>3000)throw Error('뉴스 배경음악 생성 지시를 확인하세요.')
 const home=process.env.AIR_NEWS_OUTPUT_ROOT||(process.platform==='win32'?'G:/WorkData/TestOutputs/AIRStudioNews':undefined)
 if(!home)throw Error('뉴스 작업자의 음악 저장 위치를 확인하세요.')
 const dir=path.resolve(home,input.jobId,'sound');fs.mkdirSync(dir,{recursive:true})
 const ticket=path.join(dir,'generation.json'),file=path.join(dir,'original.mp3')
 let record:any
 if(fs.existsSync(ticket)){
  record=JSON.parse(fs.readFileSync(ticket,'utf8'))
  if(record.binding!==input.binding)throw Error('뉴스 배경음악의 원본·녹음 연결이 변경되었습니다.')
  if(record.state!=='received'||!fs.existsSync(file)||sha(fs.readFileSync(file))!==record.sha256)throw Error('뉴스 음악 생성 응답이 불명확합니다. 영수증을 보존했으며 중복 생성하지 않았습니다.')
  await check();return {bytes:fs.readFileSync(file),record}
 }
 const keys=await getConfiguredElevenLabsKeys();if(!keys.length)throw Error('뉴스 ElevenLabs 음악 연결 설정이 없습니다.')
 await check()
 record={state:'requesting',binding:input.binding,provider:'elevenlabs',model_id:'music_v2_5',duration_seconds:input.duration,prompt:input.prompt,requested_at:new Date().toISOString()}
 fs.writeFileSync(ticket,JSON.stringify(record),{flag:'wx'})
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),480000)
 const watch=setInterval(()=>{void check().catch(()=>controller.abort())},10000)
 try{
  const response=await fetch('https://api.elevenlabs.io/v1/music?output_format=mp3_48000_192',{method:'POST',headers:{'xi-api-key':keys[0],'content-type':'application/json'},body:JSON.stringify({model_id:record.model_id,prompt:input.prompt,music_length_ms:Math.round(input.duration*1000),force_instrumental:true}),signal:controller.signal})
  if(!response.ok){record.state='rejected';record.http_status=response.status;throw Error('뉴스 ElevenLabs 음악 생성 응답 오류: '+response.status)}
  const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length<1000||bytes.length>40_000_000||!response.headers.get('content-type')?.startsWith('audio/'))throw Error('뉴스 음악의 실제 응답 형식을 확인하세요.')
  fs.writeFileSync(file+'.tmp',bytes);fs.renameSync(file+'.tmp',file)
  record={...record,state:'received',sha256:sha(bytes),bytes:bytes.length,completed_at:new Date().toISOString(),song_id:response.headers.get('song-id')}
  fs.writeFileSync(ticket,JSON.stringify(record));await check();return {bytes,record}
 }catch(err){if(record.state==='requesting')record.state='response_unknown';fs.writeFileSync(ticket,JSON.stringify(record));throw err}
 finally{clearTimeout(timeout);clearInterval(watch)}
}

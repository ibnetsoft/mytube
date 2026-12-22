export const POLITICAL_SHORTS_CONTRACT = 'political_shorts/v1'
export type PoliticalSettings = {contract:string;topic:string;source_urls:string[];language:'ko'|'ja';target_seconds:number;as_of:string;visual_mode:'public_or_graphics'|'graphics';style:'briefing'|'timeline'|'compare';music:'none';publish:'save_only'}
export function politicalSourceUrl(value:unknown):string {
 if(typeof value!=='string'||value.length>2048||/[\r\n\\]/.test(value))throw Error('공식 자료 주소를 확인하세요.')
 let u:URL;try{u=new URL(value.trim())}catch{throw Error('공식 자료 주소를 확인하세요.')}
 const h=u.hostname.toLowerCase()
 if(u.protocol!=='https:'||u.username||u.password||u.port||!(h.endsWith('.go.kr')||['korea.kr','www.korea.kr'].includes(h)))throw Error('HTTPS 정부·국회 공식 자료 주소를 입력하세요.')
 u.hash='';return u.toString()
}
export function politicalShortsSettings(value:any):PoliticalSettings {
 if(!value||typeof value.topic!=='string'||value.topic.trim().length<2||value.topic.trim().length>200)throw Error('정치 뉴스 주제를 2~200자로 입력하세요.')
 if(!['ko','ja'].includes(value.language)||![30,45,60,90].includes(value.target_seconds))throw Error('출력 언어와 목표 길이를 확인하세요.')
 if(!['public_or_graphics','graphics'].includes(value.visual_mode)||!['briefing','timeline','compare'].includes(value.style))throw Error('화면 제작 방식을 확인하세요.')
 if(typeof value.as_of!=='string'||!/^\d{4}-\d\d-\d\d$/.test(value.as_of)||!Number.isFinite(Date.parse(value.as_of+'T00:00:00Z'))||new Date(value.as_of+'T00:00:00Z').toISOString().slice(0,10)!==value.as_of)throw Error('뉴스 기준일을 확인하세요.')
 const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10)
 if(value.as_of>today)throw Error('미래 날짜를 뉴스 기준일로 사용할 수 없습니다.')
 if(!Array.isArray(value.source_urls)||value.source_urls.length>3)throw Error('참고 공식 자료는 최대 3개입니다.')
 const urls=Array.from(new Set<string>(value.source_urls.filter((s:any)=>s!=='').map(politicalSourceUrl)))
 if(value.publish!=='save_only'||value.music!=='none')throw Error('완성본 저장과 음악 없음 설정을 확인하세요.')
 return {contract:POLITICAL_SHORTS_CONTRACT,topic:value.topic.trim(),source_urls:urls,language:value.language,target_seconds:value.target_seconds,as_of:value.as_of,visual_mode:value.visual_mode,style:value.style,music:'none',publish:'save_only'}
}

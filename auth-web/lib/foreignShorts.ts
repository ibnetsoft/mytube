export const FOREIGN_SHORTS_CONTRACT = 'foreign_shorts/v1'
export type ForeignShortsSettings = {contract:typeof FOREIGN_SHORTS_CONTRACT;source_url:string;source_kind:'video'|'channel';language:'ko'|'ja';target_seconds:number;video_count:number;framing:'contain'|'center_crop';original_audio:'mute';publish:'save_only'}
export function youtubeSource(value:unknown) {
    if(typeof value!=='string'||value.length>2048||/[\r\n\\]/.test(value))throw Error('YouTube 채널 또는 영상 URL을 입력하세요.')
    let u:URL;try{u=new URL(value.trim())}catch{throw Error('YouTube URL을 확인하세요.')}
    if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port||!['youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(u.hostname.toLowerCase()))throw Error('YouTube 채널 또는 영상 URL을 입력하세요.')
    let p:string[];try{p=u.pathname.split('/').filter(Boolean).map(decodeURIComponent)}catch{throw Error('YouTube URL의 문자 인코딩을 확인하세요.')}
    const id=u.hostname==='youtu.be'&&p.length===1?p[0]:u.pathname==='/watch'?u.searchParams.get('v'):p.length===2&&['shorts','embed','live'].includes(p[0])?p[1]:null
    if(id&&/^[\w-]{11}$/.test(id))return {url:`https://www.youtube.com/watch?v=${id}`,kind:'video' as const,video_id:id}
    if(u.hostname!=='youtu.be'&&p.length>=1&&p.length<=3){
        const channel=p[0].startsWith('@')&&/^@[\p{L}\p{N}_.-]{1,100}$/u.test(p[0])?p[0]:p[0]==='channel'&&/^UC[\w-]{22}$/.test(p[1]||'')?`channel/${p[1]}`:null
        const suffix=p[0].startsWith('@')?p[1]:p[2]
        if(channel&&(!suffix||['videos','shorts','featured'].includes(suffix)))return {url:`https://www.youtube.com/${channel}/videos`,kind:'channel' as const,video_id:null}
    }
    throw Error('영상 주소 또는 @채널·channel/UC 주소를 입력하세요.')
}
export function foreignShortsSettings(value:any):ForeignShortsSettings {
    if(!value||value.contract!==FOREIGN_SHORTS_CONTRACT)throw Error('해외 영상 재편집 설정을 확인하세요.')
    const source=youtubeSource(value.source_url)
    if(!['ko','ja'].includes(value.language))throw Error('한국어 또는 일본어를 선택하세요.')
    if(!Number.isInteger(value.target_seconds)||value.target_seconds<15||value.target_seconds>180)throw Error('목표 길이는 15~180초입니다.')
    if(!Number.isInteger(value.video_count)||value.video_count<1||value.video_count>5)throw Error('채널 영상은 한 번에 1~5개를 선택하세요.')
    if(!['contain','center_crop'].includes(value.framing)||value.original_audio!=='mute'||value.publish!=='save_only')throw Error('화면 배치·원본 음성·저장 설정을 확인하세요.')
    return {contract:FOREIGN_SHORTS_CONTRACT,source_url:source.url,source_kind:source.kind,language:value.language,target_seconds:value.target_seconds,video_count:source.kind==='video'?1:value.video_count,framing:value.framing,original_audio:'mute',publish:'save_only'}
}

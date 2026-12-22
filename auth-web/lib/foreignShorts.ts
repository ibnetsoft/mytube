import catalog from './foreignShortsTemplates.json'
export const FOREIGN_SHORTS_CONTRACT = 'foreign_shorts/v1'
export const FOREIGN_SHORTS_V2 = 'foreign_shorts/v2'
export const FOREIGN_SHORTS_TEMPLATES = catalog
export type ForeignStyle={template_id:string;narration:'on'|'off';original_audio:'keep'|'duck'|'mute';layout:'portrait'|'square'|'square_panel';framing:'contain'|'center_crop';caption_mode:'context'|'translate'|'none'}
export type ForeignShortsSettings = {contract:string;source_url:string;source_kind:'video'|'channel';language:'ko'|'ja';target_seconds:number;video_count:number;framing:'contain'|'center_crop';original_audio:'keep'|'duck'|'mute';publish:'save_only';template_id?:string;narration?:'on'|'off';layout?:'portrait'|'square'|'square_panel';caption_mode?:'context'|'translate'|'none';source_snapshot_id?:string|null}
export function templateStyle(id:string):ForeignStyle {
 const t=catalog.find(t=>t.id===id);if(!t)throw Error('편집 템플릿을 확인하세요.')
 return {template_id:t.id,narration:t.narration as ForeignStyle['narration'],original_audio:t.original_audio as ForeignStyle['original_audio'],layout:t.layout as ForeignStyle['layout'],framing:'contain',caption_mode:t.caption_mode as ForeignStyle['caption_mode']}
}
export function foreignStyle(value:any):ForeignStyle {
 if(!catalog.some(t=>t.id===value?.template_id)||!['on','off'].includes(value.narration)||!['keep','duck','mute'].includes(value.original_audio)||!['portrait','square','square_panel'].includes(value.layout)||!['contain','center_crop'].includes(value.framing)||!['context','translate','none'].includes(value.caption_mode))throw Error('템플릿·음성·화면 설정을 확인하세요.')
 if(value.narration==='off'&&value.original_audio==='duck')throw Error('원음 낮추기는 내레이션을 사용할 때 선택하세요.')
 if(value.narration==='on'&&value.caption_mode==='translate')throw Error('원문 번역 자막은 내레이션 끄기와 함께 선택하세요. 내레이션에는 설명 자막을 선택할 수 있습니다.')
 return {template_id:value.template_id,narration:value.narration,original_audio:value.original_audio,layout:value.layout,framing:value.framing,caption_mode:value.caption_mode}
}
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
    if(!value||![FOREIGN_SHORTS_CONTRACT,FOREIGN_SHORTS_V2].includes(value.contract))throw Error('해외 영상 재편집 설정을 확인하세요.')
    const source=youtubeSource(value.source_url)
    if(!['ko','ja'].includes(value.language))throw Error('한국어 또는 일본어를 선택하세요.')
    if(!Number.isInteger(value.target_seconds)||value.target_seconds<15||value.target_seconds>180)throw Error('목표 길이는 15~180초입니다.')
    if(!Number.isInteger(value.video_count)||value.video_count<1||value.video_count>5)throw Error('채널 영상은 한 번에 1~5개를 선택하세요.')
    if(value.contract===FOREIGN_SHORTS_V2){
     const style=foreignStyle(value)
     if(value.publish!=='save_only'||value.source_snapshot_id!==null&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value.source_snapshot_id||''))throw Error('분석 원본 연결과 저장 설정을 확인하세요.')
     return {contract:FOREIGN_SHORTS_V2,source_url:source.url,source_kind:source.kind,language:value.language,target_seconds:value.target_seconds,video_count:source.kind==='video'?1:value.video_count,...style,source_snapshot_id:value.source_snapshot_id,publish:'save_only'}
    }
    if(!['contain','center_crop'].includes(value.framing)||value.original_audio!=='mute'||value.publish!=='save_only')throw Error('화면 배치·원본 음성·저장 설정을 확인하세요.')
    return {contract:FOREIGN_SHORTS_CONTRACT,source_url:source.url,source_kind:source.kind,language:value.language,target_seconds:value.target_seconds,video_count:source.kind==='video'?1:value.video_count,framing:value.framing,original_audio:'mute',publish:'save_only'}
}

export const NEWS_LONGFORM_CONTRACT = 'news_longform/v1'
export type NewsLongformSettings = {
    contract: typeof NEWS_LONGFORM_CONTRACT; source_urls: string[]; topic: string;
    language: 'ko' | 'ja'; target_seconds: number; as_of: string;
    visual_mode: 'graphics' | 'media_first'; media_source_urls?: string[]; reuse_job_id?: string; style: 'briefing' | 'timeline' | 'compare';
    voice_id?: string; font_scale?: number; edit_profile?: 'smooth_news_v1' | 'subject_news_v1' | 'explainer_news_v1';
    automation?: 'news_auto_v1'; presentation?: 'motion_overlay_v1'; music: 'none' | 'elevenlabs'; publish: 'save_only'; output_format: {version: 1; mode: 'longform'; aspect_ratio: '16:9'};
}

export function newsArticleUrl(value: unknown): string {
    if (typeof value !== 'string' || value.length > 2048 || /[\x00-\x20\x7f\\]/.test(value)) throw Error('공개 뉴스 기사 URL을 입력하세요.')
    let u: URL
    try { u = new URL(value) } catch { throw Error('공개 뉴스 기사 URL을 입력하세요.') }
    const host = u.hostname.toLowerCase().replace(/\.$/, '')
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password || u.port
        || !host.includes('.') || host.includes(':') || /^[\d.]+$/.test(host)
        || host === 'localhost' || /\.(localhost|local|internal|test|invalid)$/.test(host)
        || /(^|\.)(youtube\.com|youtu\.be)$/.test(host)) throw Error('로그인 없이 읽을 수 있는 공개 뉴스 기사 URL을 입력하세요.')
    u.hash = ''; return u.toString()
}

export function newsLongformSettings(value: any, savedSettings=false): NewsLongformSettings {
    if(value?.automation==='news_auto_v1')value={topic:'',language:'ko',target_seconds:120,as_of:new Date(Date.now()+9*3600000).toISOString().slice(0,10),visual_mode:'media_first',style:'compare',voice_id:'aiUUgjHa4mpHf6UenZuf',font_scale:1.5,edit_profile:'explainer_news_v1',music:'elevenlabs',publish:'save_only',output_format:{version:1,mode:'longform',aspect_ratio:'16:9'},...value}
    if(value?.automation!==undefined&&value.automation!=='news_auto_v1')throw Error('뉴스 자동 제작 버전을 확인하세요.')
    if(value?.automation==='news_auto_v1'&&value.presentation===undefined)value={...value,presentation:'motion_overlay_v1'}
    if(value?.presentation!==undefined&&(value.presentation!=='motion_overlay_v1'||value.automation!=='news_auto_v1'))throw Error('뉴스 동영상 정보 오버레이 설정을 확인하세요.')
    if (!value || !Array.isArray(value.source_urls) || value.source_urls.length < 1 || value.source_urls.length > 5) throw Error('뉴스 기사 URL을 1~5개 입력하세요.')
    const source_urls = [...new Set<string>(value.source_urls.map(newsArticleUrl))]
    if (!['ko', 'ja'].includes(value.language) || !Number.isInteger(value.target_seconds) || value.target_seconds < 120 || value.target_seconds > 3600 || value.target_seconds % 60) throw Error('대본 언어와 2~60분 목표 길이를 확인하세요.')
    if (typeof value.topic !== 'string' || value.topic.trim().length > (savedSettings ? 4000 : 200)) throw Error('추가 설명은 200자 이내로 입력하세요.')
    if (!['briefing', 'timeline', 'compare'].includes(value.style) || !['graphics','media_first'].includes(value.visual_mode) || !['none','elevenlabs'].includes(value.music) || value.publish !== 'save_only') throw Error('뉴스 화면 구성·음악·완성본 저장 설정을 확인하세요.')
    if(value.automation==='news_auto_v1'&&(value.visual_mode!=='media_first'||value.edit_profile!=='explainer_news_v1'))throw Error('전체 자동 제작은 실사·정보 그래픽 해설 구성을 사용합니다.')
    if(value.music==='elevenlabs'&&value.automation!=='news_auto_v1')throw Error('자동 배경음악은 전체 자동 제작에서 사용하세요.')
    const media_source_urls=value.media_source_urls===undefined?[]:value.media_source_urls
    if(!Array.isArray(media_source_urls)||media_source_urls.length>5)throw Error('자료화면 참고 URL은 최대 5개입니다.')
    const references=[...new Set<string>(media_source_urls.map(newsArticleUrl))]
    if(value.voice_id!==undefined&&!['FGY2WhTYpPnrIDTdsKH5','aiUUgjHa4mpHf6UenZuf'].includes(value.voice_id))throw Error('지원하는 ElevenLabs 성우를 선택하세요.')
    if(value.font_scale!==undefined&&value.font_scale!==1.5)throw Error('뉴스 글자 확대 설정을 확인하세요.')
    if(value.edit_profile!==undefined&&!['smooth_news_v1','subject_news_v1','explainer_news_v1'].includes(value.edit_profile))throw Error('뉴스 편집 프로필을 확인하세요.')
    if(['subject_news_v1','explainer_news_v1'].includes(value.edit_profile)&&(value.visual_mode!=='media_first'||value.font_scale!==1.5))throw Error('보도 대상 중심 편집은 자료화면 우선·글자 150% 설정을 사용합니다.')
    if(value.reuse_job_id!==undefined&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value.reuse_job_id))throw Error('재편집 원본 작업을 확인하세요.')
    if (!/^\d{4}-\d\d-\d\d$/.test(value.as_of || '') || !Number.isFinite(Date.parse(value.as_of + 'T00:00:00Z')) || new Date(value.as_of + 'T00:00:00Z').toISOString().slice(0,10) !== value.as_of || value.as_of > new Date(Date.now()+9*3600000).toISOString().slice(0,10)) throw Error('뉴스 기준일을 확인하세요.')
    if (value.output_format?.version !== 1 || value.output_format.mode !== 'longform' || value.output_format.aspect_ratio !== '16:9') throw Error('뉴스 롱폼은 가로 16:9로 제작합니다.')
    return {contract: NEWS_LONGFORM_CONTRACT, source_urls, topic: value.topic.trim(), language: value.language, target_seconds: value.target_seconds,
        ...(value.automation?{automation:value.automation}:{}),...(value.presentation?{presentation:value.presentation}:{}),...(value.voice_id?{voice_id:value.voice_id}:{}),...(value.font_scale?{font_scale:value.font_scale}:{}),...(value.edit_profile?{edit_profile:value.edit_profile}:{}), as_of: value.as_of, visual_mode: value.visual_mode, ...(references.length?{media_source_urls:references}:{}),...(value.reuse_job_id?{reuse_job_id:value.reuse_job_id}:{}), style: value.style, music: value.music, publish: 'save_only', output_format: {version:1,mode:'longform',aspect_ratio:'16:9'}}
}

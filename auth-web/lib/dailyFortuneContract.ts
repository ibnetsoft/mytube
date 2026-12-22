/** Browser-safe daily fortune settings. No credentials, renderer or server modules. */
export const FORTUNE_VERSION='daily_fortune/v1'
export const FORTUNE_SIGNS=['쥐띠','소띠','호랑이띠','토끼띠','용띠','뱀띠','말띠','양띠','원숭이띠','닭띠','개띠','돼지띠'] as const
export const FORTUNE_CHANNELS=[
    {id:'youtube',name:'유튜브 쇼츠',help:'배경음이 포함된 세로 영상'},
    {id:'instagram',name:'인스타그램 릴스',help:'배경음이 포함된 세로 영상'},
    {id:'threads',name:'스레드',help:'이미지 또는 배경음이 포함된 세로 영상'},
] as const
export type FortuneChannel=typeof FORTUNE_CHANNELS[number]['id']
export type FortuneSettings={enabled:boolean;time:string;timezone:string;channels:FortuneChannel[];threads_format:'image'|'video';duration:number;music:'gentle'|'none';music_volume:number;privacy:'private'|'unlisted'|'public';caption:string}
export function fortuneDefaults():FortuneSettings{return{enabled:false,time:'06:00',timezone:'Asia/Seoul',channels:[],threads_format:'video',duration:30,music:'gentle',music_volume:.18,privacy:'private',caption:'{date} 오늘의 띠별 운세\n가볍게 참고하는 일반 운세입니다. #띠별운세 #오늘의운세'}}

import {fortuneDefaults,type FortuneSettings} from './dailyFortuneContract'
export const SCRIPTURE_CHANNEL={id:'UCWvTcj3YhGMbIOjmyyQWsLg',handle:'@ksocks-d3z'} as const
export function scriptureDefaults():FortuneSettings{return{...fortuneDefaults(),time:'20:00',timezone:'Asia/Seoul',duration:30,music:'gentle',music_volume:.18,privacy:'public',caption:'{date} Daily Scripture | Psalms & Proverbs\nWorld English Bible · Public Domain. Original peaceful worship instrumental. #DailyScripture #BibleVerse'}}
export const scriptureRetirementKey=(ownerHash:string)=>'air_english_retired_v1:'+ownerHash
export const scriptureTransitionKey=(ownerHash:string)=>'air_scripture_transition_v1:'+ownerHash

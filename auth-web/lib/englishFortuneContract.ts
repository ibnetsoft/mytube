import {fortuneDefaults,type FortuneSettings} from './dailyFortuneContract'
export const ENGLISH_EDITIONS=['tarot_en','horoscope_en'] as const
export type EnglishEdition=typeof ENGLISH_EDITIONS[number]
export const ENGLISH_TARGET_DEFAULT='@ksocks-d3z'
export const STAR_SIGNS=['Aries','Taurus','Gemini','Cancer','Leo','Virgo','Libra','Scorpio','Sagittarius','Capricorn','Aquarius','Pisces'] as const
export function englishDefaults(edition:EnglishEdition):FortuneSettings{return{...fortuneDefaults(),time:'20:00',privacy:'public',caption:edition==='tarot_en'?'{date} Daily Tarot | Pick a Card\nChoose 1, 2 or 3. For entertainment and reflection. #DailyTarot #PickACard':'{date} Daily Horoscope | All 12 Zodiac Signs\nFor entertainment and reflection. #DailyHoroscope #ZodiacSigns'}}
export function englishEdition(value:unknown):EnglishEdition{if(value==='tarot_en'||value==='horoscope_en')return value;throw Error('영어 타로 또는 별자리 종류를 확인하세요.')}

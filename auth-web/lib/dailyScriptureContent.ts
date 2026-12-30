import catalog from './scriptureCatalog.json'
import {fortuneHash,validFortuneDay} from './dailyFortune'
export type ScriptureContent={contract:'daily_scripture/v1';day:string;title:string;translation:string;source_url:string;cards:[{sign:string;text:string;sha256:string}];sha256:string}
function gcd(a:number,b:number):number{return b?gcd(b,a%b):a}
export function scriptureContent(day:string,ownerHash:string,previous:string[]=[]):ScriptureContent{
    if(!validFortuneDay(day)||!/^[a-f0-9]{64}$/.test(ownerHash))throw Error('말씀 날짜·소유 범위를 확인하세요.')
    const index=Math.floor(Date.parse(day+'T00:00:00Z')/86400000),book=index%2===0?'Psalms':'Proverbs',verses=catalog.verses.filter(v=>v.book===book)
    if(verses.length<200)throw Error('매일 다른 말씀 원문 목록을 확인하세요.')
    let step=97;while(gcd(step,verses.length)!==1)step++
    const start=((Math.floor(index/2)*step+parseInt(ownerHash.slice(0,8),16))%verses.length+verses.length)%verses.length
    let verse=verses[start]
    for(let n=0;n<verses.length;n++){const candidate=verses[(start+n)%verses.length];if(!previous.includes(fortuneHash(candidate.text))){verse=candidate;break}}
    const cards:ScriptureContent['cards']=[{sign:verse.reference,text:verse.text,sha256:fortuneHash(verse.text)}],source_url=`https://ebible.org/engwebp/${book==='Psalms'?'PSA':'PRO'}${String(verse.chapter).padStart(3,'0')}.htm`
    const value={contract:'daily_scripture/v1' as const,day,title:'DAILY SCRIPTURE',translation:catalog.translation,source_url,cards}
    return{...value,sha256:fortuneHash(value)}
}

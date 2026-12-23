const chars='영공일이삼사오육칠팔구십백천'
const ones=['','하나','둘','셋','넷','다섯','여섯','일곱','여덟','아홉'],tens=['','열','스물','서른','마흔','쉰','예순','일흔','여든','아흔'],native:Record<string,number>={한:1,두:2,세:3,네:4,스무:20,열한:11,열두:12,열세:13,열네:14}
for(let t=0;t<10;t++)for(let o=0;o<10;o++)if(t||o)native[tens[t]+ones[o]]=10*t+o
function spokenNumber(text:string){for(const [suffix,n] of Object.entries(native).sort((a,b)=>b[0].length-a[0].length)){if(text.endsWith(suffix)){const prefix=text.slice(0,-suffix.length);if(!prefix)return n;if(prefix.endsWith('백')||prefix.endsWith('천'))return number(prefix)+n}}return number(text)}
function number(text:string){let total=0,n=0;const d:Record<string,number>={영:0,공:0,일:1,이:2,삼:3,사:4,오:5,육:6,칠:7,팔:8,구:9},u:Record<string,number>={십:10,백:100,천:1000};for(const c of text){if(c in d)n=d[c];else if(c in u){total+=(n||1)*u[c];n=0}else throw Error('Invalid Korean numeral')}return total+n}
export function newsCaptionText(text:string){
 const monthNumber=(value:string)=>value==='유'?6:value==='시'?10:number(value)
 text=text.replace(new RegExp(`(?<![가-힣])(?:([${chars}]+)년\\s*)?([${chars}]+|유|시)월\\s*([${chars}]+)일`,'g'),(all,y,m,d)=>{const year=y?number(y):2000,month=monthNumber(m),day=number(d),date=new Date(Date.UTC(year,month-1,day));if(year<1000||year>9999||date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==day)return all;return (y?`${year}년 `:'')+`${month}월 ${day}일`})
 text=text.replace(new RegExp(`(?<![가-힣])([${chars}]+)년`,'g'),(all,y)=>{const n=number(y);return n>=1000&&n<=9999?`${n}년`:all})
 text=text.replace(new RegExp(`(?<![가-힣])([${chars}]+|유|시)월(?!\\s*[${chars}]+일)(?=$|[\\s,.!?·]|에|로|부터|까지|은|의|을|과|이|말|초|중)`,'g'),(all,m)=>{const n=monthNumber(m);return n>=1&&n<=12?`${n}월`:all})
 text=text.replace(/(?<![가-힣])([가-힣]{1,16})\s*(미터|셀|개|톤|노트)(?=$|[\s,.!?·]|입니|입니까|로|를|가|의|는|에|이|은|을|과|와|다)/g,(all,n,unit)=>{if(unit==='개'&&'영공일이삼사오육칠팔구'.includes(n))return all;try{return `${spokenNumber(n)}${unit==='미터'?'m':unit}`}catch{return all}})
 const digits:Record<string,string>={영:'0',공:'0',일:'1',이:'2',삼:'3',사:'4',오:'5',육:'6',칠:'7',팔:'8',구:'9'}
 return text.replace(/(?<![가-힣])([공영][공영일이삼사오육칠팔구]{1,4})형/g,(_all,n)=>[...n].map(c=>digits[c]).join('')+'형')
}

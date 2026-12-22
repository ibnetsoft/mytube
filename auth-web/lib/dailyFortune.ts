import {createHash} from 'node:crypto'

import {FORTUNE_VERSION,FORTUNE_SIGNS,FORTUNE_CHANNELS,fortuneDefaults,type FortuneSettings} from './dailyFortuneContract'
export * from './dailyFortuneContract'
export const fortuneHash=(value:unknown)=>createHash('sha256').update(typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value)).digest('hex')
export function fortuneSettings(raw:any):FortuneSettings{
    if(!raw||typeof raw.enabled!=='boolean'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(raw.time||''))throw Error('자동 생성 여부와 매일 게시 시간을 확인하세요.')
    try{new Intl.DateTimeFormat('en',{timeZone:raw.timezone}).format()}catch{throw Error('게시 시간대를 확인하세요.')}
    if(typeof raw.timezone!=='string'||raw.timezone.length>60)throw Error('게시 시간대를 확인하세요.')
    if(!Array.isArray(raw.channels)||new Set(raw.channels).size!==raw.channels.length||raw.channels.some((c:any)=>!FORTUNE_CHANNELS.some(v=>v.id===c)))throw Error('자동 게시 가능한 채널을 선택하세요.')
    if(!['image','video'].includes(raw.threads_format)||![15,30,45,60].includes(raw.duration)||!['gentle','none'].includes(raw.music)||!Number.isFinite(raw.music_volume)||raw.music_volume<0||raw.music_volume>.4||!['private','unlisted','public'].includes(raw.privacy))throw Error('영상 길이·배경음·공개 범위를 확인하세요.')
    if(typeof raw.caption!=='string'||raw.caption.length>300||/[\x00-\x08\x0b-\x1f]/.test(raw.caption)|| (raw.caption.match(/\{[^{}]*\}/g)||[]).some((s:string)=>s!=='{date}'))throw Error('게시 문구는 300자 이내이며 {date}만 사용할 수 있습니다.')
    return{enabled:raw.enabled,time:raw.time,timezone:raw.timezone,channels:[...raw.channels],threads_format:raw.threads_format,duration:raw.duration,music:raw.music,music_volume:raw.music_volume,privacy:raw.privacy,caption:raw.caption.trim()}
}
export function localFortuneDate(now:number,timezone:string){
    const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value]))
    return{day:`${p.year}-${p.month}-${p.day}`,time:`${p.hour}:${p.minute}`,second:Number(p.second)}
}
export function validFortuneDay(day:string){return /^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day+'T00:00:00Z'))&&new Date(day+'T00:00:00Z').toISOString().slice(0,10)===day}
/** Local wall clock conversion; reject a missing DST hour instead of silently shifting it. */
export function fortuneDueAt(day:string,time:string,timezone:string){
    if(!validFortuneDay(day)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw Error('게시 날짜·시간을 확인하세요.')
    const wall=Date.parse(day+'T'+time+':00Z');let guess=wall
    for(let i=0;i<5;i++){const p=localFortuneDate(guess,timezone),offset=Date.parse(p.day+'T'+p.time+':00Z')+p.second*1000-guess;const next=wall-offset;if(Math.abs(next-guess)<1)return next;guess=next}
    const check=localFortuneDate(guess,timezone);if(check.day!==day||check.time!==time)throw Error('선택한 시간대에 존재하지 않는 게시 시각입니다.')
    return guess
}
export function fortuneDatesDue(settings:FortuneSettings,enabledSince:number,now:number){
    if(!settings.enabled)return[]
    const dates=[...new Set([localFortuneDate(now,settings.timezone).day,localFortuneDate(now+10*60000,settings.timezone).day])]
    return dates.flatMap(day=>{try{const due=fortuneDueAt(day,settings.time,settings.timezone);return due>=enabledSince&&now>=due-10*60000&&now<=due+60*60000?[{day,due}]:[]}catch{return[]}})
}

// Original editorial sentence banks, not birth-chart calculations or claims of personal prediction.
// No model API or voice production is invoked by the daily generator.
const banks=[
['작은 기회가 눈에 들어오는 날입니다.','차분한 마음으로 하루를 시작해 보세요.','익숙한 일에서도 새로운 생각을 찾을 수 있습니다.','오늘은 자신의 속도를 살피는 것이 좋습니다.','먼저 순서를 정하면 마음이 한결 편안해집니다.','떠오른 생각을 짧게 기록해 두면 도움이 됩니다.','서로의 다른 방식을 이해하는 여유를 가져 보세요.','해야 할 일을 작은 단계로 나눠 보세요.','미뤄 둔 일을 가볍게 시작하기 좋은 하루입니다.','주변을 정리하며 오늘의 흐름을 살펴보세요.','작은 변화에도 열린 마음을 가져 보세요.','스스로 정한 기준을 다시 돌아보는 날입니다.','새로운 제안은 차분히 살펴보는 것이 좋습니다.','평소 놓쳤던 소소한 즐거움을 찾아보세요.','가까운 곳에서 하루의 작은 힌트를 찾아보세요.','마음에 드는 일에 짧게라도 시간을 내 보세요.','바쁜 순간일수록 잠시 멈춰 순서를 살펴보세요.','잘하고 있는 일부터 하나씩 떠올려 보세요.','오늘의 작은 선택을 소중하게 여겨 보세요.','좋은 생각은 말보다 작은 실천으로 이어 보세요.'],
['일은 우선순위를 정하고 한 가지씩 마무리하면 부담이 줄어듭니다.','새로 시작할 일은 목표를 작게 잡고 필요한 준비부터 적어 보세요.','막힌 일은 순서를 바꾸거나 다른 사람에게 구체적으로 질문해 보세요.','중요한 일정과 전달할 내용을 한 번 더 확인하는 꼼꼼함을 챙기세요.','눈앞의 결과보다 오늘 해낼 수 있는 한 가지에 집중해 보세요.','함께하는 일은 역할과 마감 시간을 분명히 나누면 수월해집니다.','정리한 내용을 공유하고 상대가 이해했는지도 차분히 확인하세요.','새로운 방법이 떠오르면 작은 범위에서 먼저 시도해 보세요.','할 일을 한꺼번에 늘리기보다 진행 중인 일부터 깔끔하게 정리하세요.','약속이 겹친다면 먼저 정한 순서와 지킬 수 있는 범위를 살펴보세요.','배운 내용을 짧게 메모하고 오늘 활용할 수 있는 부분을 찾아보세요.','모든 일을 완벽하게 끝내려 하기보다 꼭 필요한 부분에 힘을 모으세요.','미뤄 둔 연락이나 확인할 사항부터 차분히 챙겨 보는 것이 좋습니다.','시간이 부족하다면 오늘 할 일과 내일 할 일을 나눠 적어 보세요.','다른 사람의 방식을 참고하되 자신의 상황에 맞게 조절해 보세요.','작은 실수가 보여도 서두르지 말고 필요한 부분부터 바로잡으세요.','익숙한 작업도 마지막 확인을 한 번 더 하면 마음이 편안해집니다.','생각이 복잡할 때는 지금 해결할 질문 하나부터 정해 보세요.','성급하게 결론을 내리기보다 선택의 장단점을 짧게 적어 보세요.','약속한 일은 끝까지 챙기고 달라진 상황은 미리 이야기해 주세요.','도움이 필요하다면 원하는 내용과 기한을 구체적으로 전해 보세요.','새 계획은 가능한 범위를 정한 뒤 가까운 일정부터 채워 보세요.','준비한 일이 있다면 작은 부분부터 실행하며 흐름을 살펴보세요.'],
['지출은 필요한 것부터 살피고 예정에 없던 구매는 잠시 생각해 보세요.','사고 싶은 것이 있다면 필요한 이유와 오늘의 예산을 먼저 확인하세요.','작은 소비도 쌓일 수 있으니 사용한 내역을 간단히 정리해 보세요.','할인 문구에 서두르기보다 실제로 사용할 물건인지 살펴보세요.','꼭 필요한 지출과 나중으로 미룰 수 있는 지출을 나눠 보세요.','남과 비교한 소비보다 자신의 생활에 맞는 선택을 해 보세요.','장바구니에 담은 물건은 이미 가진 것과 겹치지 않는지 확인하세요.','예정한 예산 안에서 소소한 즐거움을 챙기는 것도 좋습니다.','구매 전에는 가격뿐 아니라 필요한 조건도 차분히 살펴보세요.','기분에 따라 바로 결정하기보다 하루의 계획을 먼저 돌아보세요.','정기적으로 나가는 비용 중 다시 살펴볼 항목이 있는지 확인하세요.','주변의 추천을 듣더라도 자신에게 필요한 선택인지 생각해 보세요.','물건을 새로 늘리기 전에 지금 가진 것을 활용할 방법도 찾아보세요.','계획에 없던 부탁이나 구매에는 바로 대답하지 않아도 괜찮습니다.','오늘 필요한 것 한 가지를 먼저 정하면 선택이 단순해집니다.','작은 지출을 기록하며 자신이 자주 쓰는 항목을 살펴보세요.','가격을 비교할 때는 배송비와 사용 조건까지 함께 확인해 보세요.','눈에 들어온 물건은 필요한 시기와 보관할 자리도 생각해 보세요.','마음이 급할수록 잠깐 시간을 두고 필요한 소비인지 돌아보세요.'],
['가까운 사람에게 짧은 안부를 먼저 건네면 대화가 한결 편안해집니다.','자신의 의견을 전할 때는 상대의 이야기도 끝까지 들어 보세요.','받은 도움에는 고마움을 표현하고 작은 배려도 지나치지 마세요.','마음에 걸리는 일은 추측보다 차분한 질문으로 풀어 보세요.','부탁을 들어줄 때도 자신의 일정과 여유를 함께 살펴보세요.','다정한 말 한마디로 서로의 수고를 알아주는 시간을 가져 보세요.','혼자 고민하기보다 믿을 만한 사람과 생각을 나눠 보는 것도 좋습니다.','사소한 의견 차이는 잠시 거리를 두고 다른 해법을 찾아보세요.','지키기 어려운 약속은 미리 이야기하고 가능한 대안을 함께 찾아보세요.','솔직하게 말하되 부드러운 표현을 고르면 마음을 전하기 수월합니다.','상대의 마음을 단정하기보다 어떤 생각인지 직접 물어보세요.','함께한 좋은 순간을 떠올리며 가벼운 이야기를 나눠 보세요.','말을 많이 하기보다 공감하는 한마디가 필요한 순간도 있습니다.','바쁘더라도 받은 연락에는 가능한 시간을 알려주는 배려를 챙기세요.','누군가와 비교하기보다 서로의 다른 사정을 이해해 보세요.','작은 오해는 오래 두기보다 편안한 때를 골라 풀어 보세요.','오늘 고마웠던 사람에게 짧은 인사를 전해 보는 것도 좋습니다.'],
['저녁에는 오늘 해낸 일을 돌아보며 작은 성과도 스스로 인정해 주세요.','짧은 휴식으로 생각을 정리하고 남은 일은 내일의 순서로 남겨 두세요.','주변의 기대보다 자신에게 중요한 한 가지를 마음에 남겨 보세요.','마무리할 때는 잘된 점 하나를 찾아 가볍게 적어 보는 것도 좋습니다.','잠깐의 여유를 챙기며 내일을 위한 준비도 무리하지 않는 선에서 해 보세요.','익숙한 공간에서 마음을 정돈하고 편안하게 하루를 마무리하세요.','스스로에게 다정한 말을 건네고 오늘의 작은 노력도 기억해 주세요.','원하는 만큼 진행되지 않았더라도 시작한 자신을 격려해 주세요.','가벼운 정리와 짧은 휴식으로 나만의 속도를 되찾아 보세요.','오늘 고른 작은 선택이 무엇이었는지 차분히 돌아보세요.','필요한 쉼을 미루지 말고 편안한 저녁 시간을 조금 남겨 두세요.','내일 할 일은 짧게 적어 두고 지금의 여유도 챙겨 보세요.','작은 즐거움을 하나 골라 자신에게 선물하는 시간을 가져 보세요.','남과 비교하기보다 어제보다 나아진 부분을 하나 찾아보세요.','정답을 서두르기보다 오늘 느낀 생각을 잠시 정리해 보세요.','오늘 지킨 약속과 고마웠던 순간을 함께 떠올려 보세요.','작게 시작한 일도 의미가 있으니 자신의 수고를 인정해 주세요.','남은 계획은 욕심내지 말고 가능한 순서로 나눠 두세요.','좋았던 대화나 새로운 생각을 짧게 기록하며 하루를 마무리하세요.','긴 계획보다 내일 아침 바로 할 수 있는 일 하나를 정해 보세요.','생각이 많았다면 조용한 시간을 조금 갖고 마음을 정돈해 보세요.','하루의 속도가 달라도 괜찮으니 자신에게 필요한 쉼을 챙기세요.','소소한 성과를 알아주고 오늘의 노력에 고마운 마음을 가져 보세요.','다 해내지 못한 일보다 마무리한 일을 먼저 떠올려 보세요.','새로운 생각이 생겼다면 부담 없이 메모해 두고 쉬어도 괜찮습니다.','자신이 지킬 수 있는 작은 약속 하나로 하루를 마무리해 보세요.','편안한 마음으로 오늘을 돌아보고 내일의 여유도 조금 남겨 두세요.','중요한 것을 하나 챙겼다면 그만으로도 충분한 날이 있습니다.','마음에 남은 일을 짧게 적으며 생각을 가볍게 정리해 보세요.']
]
export type FortuneCard={sign:typeof FORTUNE_SIGNS[number];text:string;sha256:string}
export type FortuneContent={contract:typeof FORTUNE_VERSION;day:string;title:string;cards:FortuneCard[];sha256:string}
export function fortuneContent(day:string,seed:string,previous:string[]=[]):FortuneContent{
    if(!validFortuneDay(day))throw Error('운세 날짜를 확인하세요.')
    const used=new Set(previous),cards:FortuneCard[]=[]
    for(let i=0;i<12;i++){
        let text='',digest=''
        for(let attempt=0;attempt<64;attempt++){
            text=banks.map((bank,k)=>bank[(parseInt(fortuneHash([day,seed,k,attempt]).slice(0,8),16)+i)%bank.length]).join(' ')
            digest=fortuneHash(text)
            if(text.length>=125&&text.length<=170&&!used.has(digest))break
            text=''
        }
        if(!text)throw Error('최근 문구와 겹치지 않는 운세를 다시 준비해야 합니다.')
        cards.push({sign:FORTUNE_SIGNS[i],text,sha256:digest});used.add(digest)
    }
    const body:Omit<FortuneContent,'sha256'>={contract:FORTUNE_VERSION,day,title:'오늘의 띠별 운세',cards}
    return{...body,sha256:fortuneHash(body)}
}

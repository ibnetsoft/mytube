// Only public review bodies reach this module. Never return names, quotes or IDs.
export type ReviewBody={id?:unknown;text:unknown}

// Match a complaint, not the mere mention of an amenity or a member of staff.
// Korean clauses are space-normalized. Keep English word boundaries intact.
function combine(patterns:RegExp[]){
    return new RegExp(patterns.map(p=>p.source).join('|'),'g')
}

const topics=[
    {name:'청결·위생',
        ko:combine([
            /더러(?:웠|워|움|운)|더럽|지저분|불결|비위생|불청결|(?:청결|깨끗|깔끔)하(?:지|진|지는)않|안깨끗/,
            /청소.{0,6}?(?:안(?:돼|됐|되|했|함|해|한|하)|(?:되어|돼|되|하)(?:있)?지않|못했|미흡|부족|부실|엉망|제대로못)/,
            /(?:청결|위생|청소).{0,6}?(?:나쁘|나빴|안좋|좋지않|별로|최악|아쉽|아쉬|불량|미흡|엉망|불만|실망)/,
            /(?:머리카락|곰팡이|벌레|바퀴벌레|빈대|먼지|얼룩|오염).{0,7}?(?:있|많|가득|(?<!안)나왔|(?<!안)나오|보였|보임|발견|득실|자욱|남아|묻어|쌓|심|투성이|떨어|굴러|나옴|보이)/,
        ]),
        en:/\b(?:dirty|filthy|unclean|dusty|unhygienic|not (?:very )?clean|poor housekeeping|stained sheets|bed ?bugs?|cockroaches|mou?ld on|hair (?:on|in) the)\b/g},
    {name:'서비스·응대',
        ko:combine([
            /불친절|친절하(?:지|진|지는)않|안친절|무례|불성실|싸가지없/,
            /(?:서비스|응대|태도|대처|대응|안내|답변|연락|직원|사장님|프런트|프론트|가이드|호스트).{0,9}?(?:별로|최악|나쁘|나빴|엉망|불만|아쉽|아쉬|실망|형편없|미흡|느리|느렸|늦|퉁명|무뚝뚝|무시|짜증|불쾌|무성의|안좋|좋지않|안받|안해|안됐|불편했|무응답|답이없)/,
            /(?:문의|요청).{0,8}?(?:무시|답이없|답변이없)/,
        ]),
        en:/\b(?:rude|unfriendly|unhelpful|impolite|dismissive|ignored (?:us|me|our)|(?:bad|terrible|awful|poor|slow) service|staff (?:was|were) not (?:friendly|helpful))\b/g},
    {name:'소음·방음',
        ko:combine([
            /시끄(?:럽|러)|잠을설쳤|소음.{0,7}?(?:심|크|컸|때문|불편|시달|거슬|잠을못)/,
            /방음.{0,6}?(?:안(?:돼|되|됐|됨)|약|별로|최악|나쁨|잘안|부족|안좋|좋지않)/,
            /(?:옆방|윗층|위층|복도).{0,10}?(?:다들리|다들려|그대로들|잠을못)/,
        ]),
        en:/\b(?:noisy|too loud|thin walls|poor soundproofing|could hear (?:everything|the neighbours|the neighbors))\b/g},
    {name:'시설·설비',
        ko:/(?:시설|설비|에어컨|난방|온수|수압|샤워기|세면대|변기|배수|엘리베이터|냉장고|와이파이).{0,12}?(?:고장|낡|노후|약했|약해|약하|나오지않|막혀|막혔|안(?:나|돼|되|됐|내려|터|켜|들어|시원)|작동하지않|불량|불편|최악)/g,
        en:/\b(?:broken (?:shower|lift|elevator|heater|ac)|no hot water|poor water pressure|clogged drain|(?:shower|heater|ac) (?:didn't|did not) work)\b/g},
    {name:'악취',
        ko:/악취|(?:냄새|담배쩐내|곰팡이내)(?![^.!?]{0,5}?(?:안나|안났|없|나지않)).{0,7}?(?:심|나서|나요|났|남|지독|가득|때문|불쾌|진동|배어|나더|납니다)/g,
        en:/\b(?:stank|smelly|bad smell|foul odor|smell(?:ed|s)? (?:of smoke|of sewage|bad|awful|musty))\b/g},
    {name:'주차',
        ko:/주차.{0,22}?(?:불편|부족|협소|어려|어렵|힘들|힘듬|복잡|최악|좁|자리없|공간없|할곳이없)/g,
        en:/\b(?:no parking|limited parking|parking (?:was |is )?(?:difficult|terrible|a nightmare))\b/g},
    {name:'예약·환불',
        ko:/이중예약|오버부킹|(?:예약|환불|취소).{0,9}?(?:누락|거부|지연|일방적|오류|실수|안해|안됐|안돼|안되|못받|문제발생)/g,
        en:/\b(?:overbooked|double booked|refused (?:a |the )?refund|lost our reservation)\b/g},
]

// Scope negation and reported concerns to the match. A later positive sentence
// must not erase an earlier complaint about a different aspect.
function negatedOrReported(before:string,after:string){
    if(/(?:전혀안|별로안|하나도안|안)$/.test(before))return true
    if(/^(?:하|했|스러|우|었|이|가|도|은|는|한|함|운|웠|럽|을|할|거|진|지|게|을수){0,4}(?:않|없|아니|아닌|못느|느끼지못|걱정|할까)/.test(after))return true
    if(/^(?:한|했던|은|다는|하다는|했다는|었다는|웠다는)?(?:직원|점|부분|적|경험|느낌|일|문제|사람|경우|곳|불만)(?:은|이|도|을|는)?(?:전혀|하나도|별로)?(?:없|못느|느끼지못)/.test(after))return true
    return /^(?:하|했|다|었|웠|럽|우|울|을|할){0,3}(?:까봐|까걱정|것같았|(?:다는|다고|다는말이|다는얘기가)(?:후기|리뷰|평|글|해서|들|있|하던|했|걱정))/.test(after)
}

function complaints(body:string){
    const found=new Set<string>()
    for(const clause of body.split(/[.!?,;。！？]+|하지만|그런데|반면에|지만|했고|(?<!안)좋(?:았)?고|(?<!불)친절하고|깨끗하고|\b(?:but|however)\b/)){
        const ko=clause.replace(/\s/g,'')
        for(const topic of topics){
            if(found.has(topic.name))continue
            for(const m of ko.matchAll(topic.ko)){
                const at=m.index!
                if(!negatedOrReported(ko.slice(Math.max(0,at-6),at),ko.slice(at+m[0].length,at+m[0].length+32))){
                    found.add(topic.name)
                    break
                }
            }
            for(const m of clause.matchAll(topic.en)){
                const before=clause.slice(Math.max(0,m.index!-55),m.index)
                if(/\b(?:not|never|no|neither|without|wasn't|weren't)(?: (?:very|at all|any|too|a bit))?(?: [a-z]+ (?:or|nor))? $/.test(before))continue
                found.add(topic.name)
                break
            }
        }
    }
    return found
}

export function analyzeReviewBodies(reviews:ReviewBody[]){
    const ids=new Set<string>(),texts=new Set<string>()
    const counts=new Map<string,number>()
    for(const review of reviews){
        if(typeof review.text!=='string')continue
        const body=review.text.normalize('NFKC').toLowerCase().replace(/<[^<>]{1,200}>/g,' ').replace(/[\u200b-\u200d\ufeff]/g,'').replace(/\s+/g,' ').trim()
        const key=body.replace(/[^\p{L}\p{N}]/gu,'')
        const id=typeof review.id==='string'||typeof review.id==='number'?String(review.id).trim():''
        if(!/[가-힣]{2}|[a-z]{3}/.test(body)||texts.has(key)||(id&&ids.has(id)))continue
        if(/^(?:(?:작성된|등록된)?(?:후기|리뷰|내용|코멘트)(?:가|이)?)?(?:없음|없습니다|없어요)$|^(?:null|undefined|none|nocomment|noreview|notavailable)$/.test(key))continue
        if(id)ids.add(id)
        texts.add(key)
        for(const topic of complaints(body))counts.set(topic,(counts.get(topic)||0)+1)
    }
    const repeated=[...counts].filter(([,n])=>n>=2).map(([name,count])=>({name,count}))
    return {analyzed:texts.size,repeated}
}

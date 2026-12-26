import {fortuneHash,validFortuneDay} from './dailyFortune'
import {STAR_SIGNS,type EnglishEdition} from './englishFortuneContract'
export type EnglishCard={sign:string;text:string;sha256:string;number?:number;symbol?:number}
export type EnglishContent={contract:'english_fortune/v1';edition:EnglishEdition;day:string;title:string;cards:EnglishCard[];sha256:string}
// Original reflective copy. Card names are conventional vocabulary; illustrations
// are original geometric symbols, without artwork copied from a commercial deck.
export const TAROT_CARDS=[
 ['The Fool','A fresh perspective can help you take a small first step. Curiosity is useful when it leaves room for preparation.'],
 ['The Magician','Your existing skills may be enough to begin. Bring one useful idea into a practical action instead of waiting for perfect conditions.'],
 ['The High Priestess','A quieter moment can make your own priorities easier to hear. Notice your first impression, then check it against what you actually know.'],
 ['The Empress','Make room for something that restores your energy. Care grows through ordinary attention, a welcoming space and a little patience.'],
 ['The Emperor','A clear boundary can bring more ease to a busy day. Decide what matters, make a simple plan and leave some room to adapt.'],
 ['The Hierophant','A familiar practice may offer a useful starting point. Learn from experience while keeping the freedom to ask your own questions.'],
 ['The Lovers','Choose what fits the values you want to live by. A thoughtful conversation can reveal more than an assumption about another person.'],
 ['The Chariot','Give your effort a clear direction. Progress feels steadier when you choose a manageable goal and notice the pace you can sustain.'],
 ['Strength','A gentle response can be a strong choice. Give yourself a moment before reacting and let patience shape the way you move forward.'],
 ['The Hermit','A little space may help you understand what you need. Step away from the noise long enough to name one honest priority.'],
 ['Wheel of Fortune','Plans can shift, and flexibility is a useful resource. Look for the next workable step rather than trying to control every outcome.'],
 ['Justice','Look at the details with a fair and patient mind. Separate what you know from what you assume before making a choice or giving a reply.'],
 ['The Hanged Man','A pause may offer a different view. Consider an approach you usually overlook and allow a decision to become clearer without forcing it.'],
 ['Death','This card represents transition, not a literal event. Let an unhelpful habit end gently so that a more useful routine has room to grow.'],
 ['Temperance','Balance can begin with a modest adjustment. Blend effort with rest and look for a pace that feels workable rather than extreme.'],
 ['The Devil','Notice a pattern that makes your choices feel smaller. A small boundary or a conscious pause can help you regain a little freedom.'],
 ['The Tower','A changed assumption can open the way to a simpler plan. Ground yourself in the facts and rebuild one practical piece at a time.'],
 ['The Star','Give a hopeful idea a little practical support. A small act of care can make a distant possibility feel more approachable.'],
 ['The Moon','Uncertainty is a reason to slow down, not to invent an answer. Check the details and give your feelings room without treating them as proof.'],
 ['The Sun','Let a simple pleasure bring some warmth to the day. A clear, kind message can make shared work or a conversation feel lighter.'],
 ['Judgement','Reflect on what experience has taught you without turning it into self-criticism. Choose one lesson you can put into practice now.'],
 ['The World','Acknowledge the effort behind a finished step. Enjoy a moment of completion before deciding what you want to carry into the next chapter.'],
] as const
const openings=[
 'Let one clear priority guide your day.','A slower start can lead to a steadier rhythm.','Make space for a useful new perspective.','Give an ordinary task a little extra attention.','A simple plan can bring welcome clarity.','Notice the progress you usually overlook.','Let curiosity lead to a practical question.','Choose a pace that leaves room to listen.','An unfinished detail may deserve a fresh look.','Bring a little warmth to a familiar routine.','Small choices can reflect what matters to you.','A short pause may make the next step clearer.','Keep your expectations kind and realistic.','Let a thoughtful boundary protect your energy.','Start with what is already within your reach.','Give a promising idea a manageable first step.','An open conversation can simplify a concern.','Leave a little room for a pleasant surprise.','Focus on progress you can actually observe.','Make today easier with one small adjustment.',
]
const actions=[
 'Break a large task into two manageable steps.','Check a detail before you commit your time.','Finish a small task before adding another.','Ask a clear question instead of guessing.','Make a short list and choose its first item.','Leave a little space between your commitments.','Try a small version of an idea before expanding it.','Notice which part of a routine could be simpler.','Put a useful thought into a brief note.','Choose a task you can complete with care.','Give a decision a moment of quiet attention.','Review what is needed before taking on more.','Start with a practical step you have postponed.','Keep one promise to yourself small and achievable.','Make your next request specific and considerate.','Revisit a plan with fresh information.','Allow enough time for a final check.','Choose one thing to do with undivided attention.','Sort your thoughts before sharing a conclusion.','Take a short break when your focus starts to fade.','Create a little order in a space you use often.','Set a realistic stopping point for the day.','Make room to learn something from an ordinary task.',
]
const relationships=[
 'Offer a kind word without expecting a perfect response.','Listen for what the other person is actually saying.','Acknowledge a small act of help.','Let a calm question replace an assumption.','Keep your words clear and your tone gentle.','Respect both your own time and someone else\'s.','Share a useful detail that makes cooperation easier.','A brief check-in can bring a little warmth.','Be honest about what you can reasonably offer.','Give a conversation room to unfold at its own pace.','Notice a point of agreement before discussing a difference.','Choose a considerate reply over an immediate one.','Thank someone for an effort you noticed.','Let another perspective add to your understanding.','Keep a boundary clear without making it harsh.','A little patience can make a shared task easier.','Make a small gesture of care that feels natural.','Ask whether help would be welcome before stepping in.','Leave room for a thoughtful second response.',
]
const endings=[
 'Recognize one small thing you did well.','Let a modest success be enough for today.','Leave yourself a little room to rest.','Carry forward what was useful and release the rest.','End the day with a kinder view of your own effort.','Notice a moment worth remembering.','Keep one simple intention for tomorrow.','Give yourself credit for a thoughtful choice.','Let your next step be small, clear and achievable.','Make a little space for something you enjoy.','Appreciate the progress that came from ordinary effort.','Return to what matters most when the day feels crowded.','Save a useful lesson without replaying every detail.','Close a busy day with a moment of quiet.','A gentle reset can be a useful kind of progress.','Allow an unfinished task to wait when it reasonably can.',
]
function pick<T>(bank:readonly T[],value:unknown){return bank[parseInt(fortuneHash(value).slice(0,8),16)%bank.length]}
export function englishContent(edition:EnglishEdition,day:string,seed:string,previous:string[]=[]):EnglishContent{
    if(!validFortuneDay(day))throw Error('영어 운세 날짜를 확인하세요.')
    const used=new Set(previous),chosen=new Set<number>(),cards:EnglishCard[]=[],count=edition==='tarot_en'?3:12
    for(let i=0;i<count;i++){
        let symbol=0
        if(edition==='tarot_en'){for(let n=0;n<100;n++){symbol=pick(Array.from({length:TAROT_CARDS.length},(_,i)=>i),[day,seed,'card',i,n]);if(!chosen.has(symbol))break}if(chosen.has(symbol))throw Error('타로 카드 선택이 겹칩니다.');chosen.add(symbol)}
        const sign=edition==='tarot_en'?TAROT_CARDS[symbol][0]:STAR_SIGNS[i];let text='',sha256=''
        for(let attempt=0;attempt<128;attempt++){
            const key=[edition,day,seed,i,attempt]
            text=edition==='tarot_en'?[TAROT_CARDS[symbol][1],pick(actions,[...key,'action']),pick(relationships,[...key,'people']),pick(endings,[...key,'end'])].join(' '):[pick(openings,[...key,'start']),pick(actions,[...key,'action']),pick(relationships,[...key,'people']),pick(endings,[...key,'end'])].join(' ')
            sha256=fortuneHash(text);if(!used.has(sha256))break;text=''
        }
        if(!text)throw Error('최근 문구와 다른 영어 운세를 준비하지 못했습니다.')
        used.add(sha256);cards.push({sign,text,sha256,...(edition==='tarot_en'?{number:i+1,symbol}:{})})
    }
    const body:Omit<EnglishContent,'sha256'>={contract:'english_fortune/v1',edition,day,title:edition==='tarot_en'?'DAILY TAROT':'DAILY HOROSCOPE',cards}
    return{...body,sha256:fortuneHash(body)}
}

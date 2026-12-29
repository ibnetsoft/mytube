import {analyzeReviewBodies} from './travelComplaints'

export const travelReviewRule='전체 평점과 공개 후기 평균 모두 4.5/5 또는 9.0/10 이상 · 후기 30개 이상 · 점수 확인 불가 시 제외'
export const travelComplaintRule='분석 가능한 후기 본문이 2건 미만이거나 청결·서비스 등 같은 항목의 불만이 2건 이상이면 제외합니다.'

function numberValue(value:unknown):number|null {
    if(typeof value==='number')return Number.isFinite(value)?value:null
    if(typeof value!=='string'||!/^\d+(?:\.\d+)?$/.test(value.trim()))return null
    const n=Number(value)
    return Number.isFinite(n)?n:null
}

// Only product-level reviews count. A hotel's star classification, ratingCount
// (votes without reviews) and advertising copy are never substitutes.
export function evaluateTravelReviews(aggregate:any,individual:any[],tourReviews:{score:unknown;comment:unknown;id:unknown}[]=[]) {
    const maximum=numberValue(aggregate?.bestRating)
    const score=numberValue(aggregate?.ratingValue)
    const total=numberValue(aggregate?.reviewCount)
    const count=total!==null&&Number.isSafeInteger(total)&&total>=0?total:null
    const valid=score!==null&&(maximum===5||maximum===10)&&score>=0&&score<=maximum
    const ratings=individual.map(item=>item?.reviewRating)
    // Do not count the same featured review twice across the two page formats.
    const samples=ratings.length?ratings:tourReviews.map(r=>({ratingValue:r.score,bestRating:5}))
    const {analyzed,repeated}=analyzeReviewBodies([
        ...individual.map(r=>({id:r?.['@id']??r?.reviewId??r?.id,text:r?.reviewBody})),
        ...tourReviews.map(r=>({id:r.id,text:r.comment})),
    ])
    const scores:number[]=[]
    for(const rating of samples){
        if(!rating)continue
        const n=numberValue(rating.ratingValue)
        const scale=rating.bestRating===undefined?maximum:numberValue(rating.bestRating)
        if(n===null||(scale!==5&&scale!==10)||n<0||n>scale)continue
        scores.push(n*(10/scale))
    }
    const sum=scores.reduce((a,b)=>a+b,0)
    const mean=scores.length?sum/scores.length:null
    const summary=[
        valid?'전체 평점 '+score+'/'+maximum:'전체 평점 확인 불가',
        count===null?'후기 수 확인 불가':'후기 '+count.toLocaleString('ko-KR')+'개',
        mean===null?'개별 점수 확인 불가':'공개 후기 '+scores.length+'건 평균 '+Number(mean.toFixed(3))+'/10',
        '본문 분석 '+analyzed+'건',
    ].join(' · ')
    let reason=''
    if(!valid||count===null)reason='전체 평점과 후기 수를 모두 확인할 수 있어야 합니다.'
    else if(score<maximum*0.9||count<30)reason='전체 평점 또는 후기 수가 기준에 미달합니다.'
    else if(mean===null||scores.length!==samples.length||scores.length>count)reason='개별 후기 점수를 확인할 수 없습니다.'
    else if(sum<9*scores.length)reason='공개된 개별 후기의 평균이 기준에 미달합니다.'
    if(analyzed<2)reason+=' 분석할 수 있는 서로 다른 후기 본문이 2건 이상 필요합니다.'
    if(repeated.length)reason+=' 반복 불만 · '+repeated.map(r=>r.name+' '+r.count+'건').join(', ')+'.'
    return {eligible:!reason,analyzed,repeated,summary,message:reason?reason.trim()+' '+summary:summary}
}

export type TravelReviews=ReturnType<typeof evaluateTravelReviews>

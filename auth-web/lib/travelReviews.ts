export const travelReviewRule='전체 평점과 공개 후기 평균 모두 4.5/5 또는 9.0/10 이상 · 후기 30개 이상 · 점수 확인 불가 시 제외'

function numberValue(value:unknown):number|null {
    if(typeof value==='number')return Number.isFinite(value)?value:null
    if(typeof value!=='string'||!/^\d+(?:\.\d+)?$/.test(value.trim()))return null
    const n=Number(value)
    return Number.isFinite(n)?n:null
}

// Only product-level reviews count. A hotel's star classification, ratingCount
// (votes without reviews) and advertising copy are never substitutes.
export function evaluateTravelReviews(aggregate:any,individual:any[],tourScores:unknown[]=[]) {
    const maximum=numberValue(aggregate?.bestRating)
    const score=numberValue(aggregate?.ratingValue)
    const total=numberValue(aggregate?.reviewCount)
    const count=total!==null&&Number.isSafeInteger(total)&&total>=0?total:null
    const valid=score!==null&&(maximum===5||maximum===10)&&score>=0&&score<=maximum
    const ratings=individual.map(item=>item?.reviewRating)
    // Do not count the same featured review twice across the two page formats.
    const samples=ratings.length?ratings:tourScores.map(ratingValue=>({ratingValue,bestRating:5}))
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
    ].join(' · ')
    let reason=''
    if(!valid||count===null)reason='전체 평점과 후기 수를 모두 확인할 수 있어야 합니다.'
    else if(score<maximum*0.9||count<30)reason='전체 평점 또는 후기 수가 기준에 미달합니다.'
    else if(mean===null||scores.length!==samples.length||scores.length>count)reason='개별 후기 점수를 확인할 수 없습니다.'
    else if(sum<9*scores.length)reason='공개된 개별 후기의 평균이 기준에 미달합니다.'
    return {eligible:!reason,summary,message:reason?reason+' '+summary:summary}
}

export type TravelReviews=ReturnType<typeof evaluateTravelReviews>

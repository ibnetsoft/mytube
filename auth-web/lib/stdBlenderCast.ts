import { subtitleDialogueSpeakerName } from './stdDialogueSceneIndex'

export const modelLabels={
    mei_casual:'메이 · 캐주얼',kenji_formal:'켄지 · 정장',emma_casual:'엠마 · 캐주얼',james_formal:'제임스 · 정장',
    sophia_formal:'소피아 · 정장',marcus_formal:'마커스 · 정장',aisha_formal:'아이샤 · 정장',arjun_smart:'아르준 · 세미 정장'
}
export type Actor={role:string,model:keyof typeof modelLabels}
export const modelNames=Object.keys(modelLabels) as Actor['model'][]

export function performanceMode(value:any,cast:Actor[],frames:number){
    const duel=value.duel===true
    if(duel&&(cast.length!==2||frames<24))throw Error('2인 격투는 배역 2명과 1초 이상의 장면이 필요합니다.')
    const cinema=duel||value.cinema===true
    return {cinema,duel,...(cinema&&value.physical===true?{physical:true}:{})}
}

export function speakerFor(row:any){
    if(row.dialogue_kind==='thought'||row.dialogue_kind==='narration')return ''
    return subtitleDialogueSpeakerName(row).normalize('NFC').trim()
}
export function validateCast(input:any,known:Actor[]):Actor[]{
    if(!Array.isArray(input)||!input.length||input.length>3)throw Error('한 장면의 배역은 1~3명으로 지정해 주세요.')
    const cast:Actor[]=[]
    for(const v of input){
        const role=typeof v?.role==='string'?v.role.normalize('NFC').trim():''
        const model=v?.model
        if(!role||role.length>64||!modelNames.includes(model))throw Error('배역 이름과 인물을 확인해 주세요.')
        if(cast.some(a=>a.role===role||a.model===model))throw Error('배역마다 서로 다른 이름과 인물을 선택해 주세요.')
        if(known.some(a=>a.role===role&&a.model!==model))throw Error(`${role} 배역에는 이전 장면과 같은 인물을 선택해 주세요.`)
        cast.push({role,model})
    }
    return cast
}

export function bindLines<T extends {speaker:string,kind:string}>(lines:T[],cast:Actor[],narrate:boolean){
    return lines.map(line=>{
        const name=line.speaker
        if(name&&!cast.some(a=>a.role===name))throw Error(`대사 화자 ‘${name}’와 같은 이름의 배역을 추가해 주세요.`)
        if(!name&&line.kind==='dialogue'&&cast.length!==1)throw Error('여러 배역의 대사는 자막에서 화자를 지정해 주세요.')
        const actor=line.kind==='thought'?'':name||((line.kind==='dialogue'||narrate)?cast[0].role:'')
        return {...line,actor}
    })
}

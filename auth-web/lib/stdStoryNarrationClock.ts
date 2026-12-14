export type StoryClock={numbers:number[];silent:Record<number,number>;leading:number;trailing:number;before:number[];order:number[];actionSeconds?:number[];replyScenes?:number[]}
export function storyNarrationClock(project:any):StoryClock|undefined {
    if(project.project_payload?.structure?.script_style!=='story_animation_2d')return
    const rows=project.project_payload.subtitles||[],scenes=project.project_payload.structure.scenes||[]
    const order=scenes.map((s:any)=>Number(s.scene_number)),numbers=rows.map((r:any)=>Number(r.scene_number))
    if(!numbers.length||rows.some((r:any)=>!String(r.text||'').trim())||order.some((n:number,i:number)=>n!==i+1)||numbers.some((n:number,i:number)=>!order.includes(n)||i>0&&n<numbers[i-1]))throw Error('이야기 음성의 씬·발화 순서를 확인해 주세요.')
    const silent:Record<number,number>={}
    for(const scene of scenes)if(!numbers.includes(Number(scene.scene_number))){
        const seconds=Number(scene.target_duration_seconds??scene.duration_seconds)
        if(!Number.isFinite(seconds)||seconds<=0||seconds>45)throw Error('무음 컷의 확정 행동 시간을 확인해 주세요.')
        silent[Number(scene.scene_number)]=seconds
    }
    const sum=(left:number,right:number)=>order.filter((n:number)=>n>left&&n<right).reduce((v:number,n:number)=>v+(silent[n]||0),0)
    // Only the new one-minute profile with an authored visual action in every scene.
    // Existing projects without explicit budgets continue using the spoken clock.
    const budgets:number[]=scenes.map((s:any)=>Number(s.target_duration_seconds))
    const timed=budgets.every(n=>Number.isFinite(n)&&n>0&&n<=45)
        && Math.abs(budgets.reduce((a,b)=>a+b,0)-60)<.001
        && scenes.every((s:any)=>typeof s.visual_action==='string'&&s.visual_action.trim())
    const replyScenes=numbers.filter((n:number,i:number)=>i>0&&n===numbers[i-1]+1
        &&rows[i].dialogue_kind==='dialogue'&&rows[i-1].dialogue_kind==='dialogue'
        &&rows[i].dialogue_speaker&&rows[i-1].dialogue_speaker
        &&rows[i].dialogue_speaker!==rows[i-1].dialogue_speaker)
    return {numbers,silent,order,...(timed?{actionSeconds:budgets,...(replyScenes.length?{replyScenes}:{})}:{}),leading:sum(0,numbers[0]),trailing:sum(numbers.at(-1)!,order.length+1),before:numbers.map((n:number,i:number)=>i?sum(numbers[i-1],n):0)}
}
export function storySceneStarts(clock:StoryClock,timeline:{start:number;end:number}[],duration:number):number[] {
    const starts:Record<number,number>={};let priorEnd=0
    for(const number of clock.order){
        const first=clock.numbers.indexOf(number),last=clock.numbers.lastIndexOf(number)
        if(first>=0){starts[number]=number===1?0:timeline[first].start;priorEnd=timeline[last].end}
        else{starts[number]=priorEnd;priorEnd+=clock.silent[number]}
    }
    const result=clock.order.map(n=>starts[n])
    if(result.some((t,i)=>!Number.isFinite(t)||t<0||t>=duration||i>0&&t<=result[i-1]))throw Error('무음 컷과 실제 음성의 확정 시계가 맞지 않습니다.')
    return result
}

export function actionTiming(clock:StoryClock, speech:number[], gap:number) {
    const targets=clock.actionSeconds
    if(!targets)return
    if(targets.length!==clock.order.length||speech.length!==clock.numbers.length||
        speech.some(s=>!Number.isFinite(s)||s<=0))throw Error('발화 수와 계획된 장면 구성이 다릅니다.')
    const indices=targets.map(()=>[] as number[])
    clock.numbers.forEach((n,i)=>indices[n-1].push(i))
    // Leave the source head/tail guards intact. Within one scene only the actual
    // spoken gap separates lines. A silent scene always keeps its own budget.
    const minimum=indices.map((ids,i)=>ids.length
        ?ids.reduce((sum,id)=>sum+speech[id],0)+gap*ids.length:targets[i])
    const remaining=60-minimum.reduce((a,b)=>a+b,0)
    const room=targets.map((t,i)=>Math.max(t-minimum[i],0))
    const available=room.reduce((a,b)=>a+b,0)
    const starts:number[]=[],onsets:number[]=[]
    const actions=room.map(s=>available>0?s*Math.max(0,remaining)/available:0)
    const replies=new Set(clock.replyScenes)
    let at=0
    // Center each continuous exchange as one unit. Put action time around
    // the exchange, preserving both bordering silent cuts and the actual voices.
    for(const [i,ids] of indices.entries()){
        starts.push(at)
        const follows=replies.has(i+1),continues=replies.has(i+2)
        let lead=follows?0:actions[i]/2,tail=continues?0:actions[i]/2
        if(!follows)for(let j=i+1;j<actions.length&&replies.has(j+1);j++)lead+=actions[j]/2
        if(!continues)for(let j=i-1;j>=0&&replies.has(j+2);j--)tail+=actions[j]/2
        let cursor=at+gap/2+lead
        for(const id of ids){
            onsets[id]=cursor
            cursor+=speech[id]+gap
        }
        at+=minimum[i]+lead+tail
    }
    // Speech overflow is real time. Never truncate words or accelerate recordings.
    return {starts,onsets,duration:at}
}

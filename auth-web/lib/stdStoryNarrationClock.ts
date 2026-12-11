export type StoryClock={numbers:number[];silent:Record<number,number>;leading:number;trailing:number;before:number[];order:number[]}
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
    return {numbers,silent,order,leading:sum(0,numbers[0]),trailing:sum(numbers.at(-1)!,order.length+1),before:numbers.map((n:number,i:number)=>i?sum(numbers[i-1],n):0)}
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

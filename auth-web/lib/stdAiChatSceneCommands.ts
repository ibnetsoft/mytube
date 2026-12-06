export const SCENE_COMMANDS = ['motion_prepare','motion_render','motion_status','motion_cancel','motion_retry','motion_apply','motion_play','ae_render','ae_status','ae_play'] as const
export type SceneCommand = typeof SCENE_COMMANDS[number]
export type SceneCommandResult = { message:string; state?:string; missing?:{prepare?:string;asset?:string}[]; videoUrl?:string }
export const sceneCommand = (value:unknown):value is SceneCommand => typeof value==='string' && (SCENE_COMMANDS as readonly string[]).includes(value)
export const sceneCommandStateLabel=(state:string)=>({queued:'작업 대기',pending:'작업 대기',preparing:'준비 중',rendering:'렌더링 중',processing:'렌더링 중',verifying:'영상 검증 중',complete:'완료',ready:'완료',failed:'실패',canceled:'취소됨',cancelled:'취소됨',prepared:'준비 완료',preparation_required:'자산 준비 필요'}[state]||'확인 필요')

export async function executeSceneCommand(action:SceneCommand, ports:{ready:boolean;dirty:boolean;motionEnabled:boolean;native:(action:string)=>Promise<any>;nativePlay:()=>Promise<string>;aeRender:()=>Promise<any>;aeRead:()=>Promise<any>;aePlay:(id:string)=>Promise<string>}):Promise<SceneCommandResult> {
    if(!sceneCommand(action))throw Error('지원하지 않는 씬 실행 요청입니다.')
    if(!ports.ready)throw Error('씬 편집기 연결을 확인한 뒤 다시 실행해 주세요.')
    if(ports.dirty&&['motion_prepare','motion_render','motion_retry','motion_apply','ae_render'].includes(action))throw Error('작성 중인 씬 설정을 먼저 작업저장해 주세요. 저장되지 않은 설정으로 제작하지 않습니다.')
    if(action.startsWith('motion_')){
        if(!ports.motionEnabled)throw Error('이 계정·프로젝트에는 Motion 시험 기능이 활성화되어 있지 않습니다.')
        if(action==='motion_play')return {message:'검증된 Motion 결과 영상',videoUrl:await ports.nativePlay()}
        const result=await ports.native(action.slice('motion_'.length))
        if(!result)throw Error('이미 처리 중인 작업입니다. 상태를 확인해 주세요.')
        if(result.error)return {message:result.error,state:result.state||'failed',missing:result.missing}
        const state=result.job?.state||result.state
        if(state==='failed')return {message:result.job?.error||'Motion 작업이 실패했습니다. 씬의 준비 자산과 작업 상태를 확인해 주세요.',state}
        const messages:Partial<Record<SceneCommand,string>>={motion_prepare:'선택한 효과의 준비 자산 확인 완료',motion_render:'Motion 제작 요청을 전달했습니다.',motion_cancel:'Motion 취소 상태를 확인했습니다.',motion_retry:'기존 Motion 작업 재시도를 요청했습니다.',motion_apply:'검증된 Motion 영상을 현재 씬에 적용했습니다.'}
        if(action==='motion_apply'&&!result.asset)throw Error('완료 영상의 씬 적용을 확인하지 못했습니다.')
        return {message:action==='motion_render'&&state==='complete'?'같은 설정의 검증된 완료 결과가 있습니다. 결과 재생 또는 적용을 선택해 주세요.':action==='motion_status'?(state?'Motion 작업 상태: '+sceneCommandStateLabel(state):'등록된 Motion 작업이 없습니다.'):messages[action]||'Motion 상태 확인',state}
    }
    if(action==='ae_render'){
        const result=await ports.aeRender()
        if(!result?.ae_accepted)throw Error(result?.error||result?.message||'AE 작업 접수를 확인하지 못했습니다.')
        return {message:result.message||'기존 AE 제작 작업을 접수했습니다.',state:'queued'}
    }
    const job=await ports.aeRead()
    if(action==='ae_play'){
        if(!job?.clip)throw Error('검증된 AE 결과 영상이 없습니다.')
        return {message:'검증된 AE 결과 영상',videoUrl:await ports.aePlay(job.clip)}
    }
    return {message:job?'AE 작업 상태: '+sceneCommandStateLabel(job.state):'등록된 AE 작업이 없습니다.',state:job?.state}
}

/** Only explicit, single-operation commands execute. Questions, negations and
 * arbitrary prose retain the existing question / reviewed scene-edit workflow. */
export function parseSceneCommand(text:string):{action:SceneCommand;scene?:number}|null {
    if (/[?？]|하지\s*마|말고|않|아니|방법|어떻게|나중|예시|["“”'`]/u.test(text)) return null
    const match=/^(?:(\d+)\s*번?\s*씬(?:을|에서|의)?\s*|현재\s*씬(?:을|에서|의)?\s*)?(AIR\s*Motion\s*Engine|AIR\s*Motion|Motion\s*Engine|Motion|모션\s*엔진|모션|AE|After\s*Effects)(?:으로|로)?\s*(.*?)\s*[.!。]*$/iu.exec(text.trim())
    if (!match) return null
    const native=!/^(AE|After\s*Effects)$/iu.test(match[2])
    const words=match[3].replace(/\s+/g,'').replace(/[.!。]+$/u,'')
    const choices:[SceneCommand,RegExp][] = native ? [
        ['motion_prepare',/^(?:준비자산|자산|준비)(?:확인|검사)(?:해줘|해주세요|해|해줄래)?$/u],
        ['motion_render',/^(?:영상)?(?:제작|만들어|렌더링)(?:해줘|주세요|줘|해주세요|해)?$/u],
        ['motion_status',/^(?:제작|작업)?상태(?:확인|알려줘|확인해줘|확인해주세요)?$/u],
        ['motion_cancel',/^(?:제작|작업)?취소(?:해줘|해주세요|해)?$/u],
        ['motion_retry',/^(?:실패작업|실패)?재시도(?:해줘|해주세요|해)?$/u],
        ['motion_apply',/^(?:결과|영상|결과영상)?(?:씬에)?적용(?:해줘|해주세요|해)?$/u],
        ['motion_play',/^(?:결과|영상|결과영상)?재생(?:해줘|해주세요|해)?$/u],
    ] : [
        ['ae_render',/^(?:영상)?(?:제작|만들어|렌더링)(?:해줘|주세요|줘|해주세요|해)?$/u],
        ['ae_status',/^(?:제작|작업)?상태(?:확인|알려줘|확인해줘|확인해주세요)?$/u],
        ['ae_play',/^(?:결과|영상|결과영상)?재생(?:해줘|해주세요|해)?$/u],
    ]
    const action=choices.find(([,pattern])=>pattern.test(words))?.[0]
    const scene=match[1]===undefined?undefined:Number(match[1])
    if(!action||scene!==undefined&&(!Number.isSafeInteger(scene)||scene<1))return null
    return {action,...(scene===undefined?{}:{scene})}
}

/** Transport retransmission must not repeat a render or apply. The caller owns
 * origin/window/nonce checks and supplies the current editor, never credentials. */
export function sceneCommandRegistry() {
    const entries=new Map<string,{key:string;result:Promise<SceneCommandResult>}>()
    return async(id:string,action:unknown,target:unknown,current:{project_id:string;scene_number:number|null;can_edit:boolean}|null,run:(scene:number,action:SceneCommand)=>Promise<SceneCommandResult>)=>{
        if(typeof id!=='string'||!id||id.length>80||!sceneCommand(action)||!Array.isArray(target)||target.length!==2)throw Error('씬 실행 요청을 확인해 주세요.')
        if(!current?.can_edit||!current.scene_number||target[0]!==current.project_id||target[1]!==current.scene_number)throw Error('웹에서 선택한 프로젝트·씬을 확인해 주세요. 다른 씬은 실행하지 않습니다.')
        if(['motion_status','ae_status','motion_play','ae_play'].includes(action))return run(current.scene_number,action)
        const key=JSON.stringify([action,target]),prior=entries.get(id)
        if(prior){if(prior.key!==key)throw Error('같은 실행 요청의 내용이 변경되었습니다.');return prior.result}
        // Never evict a pending operation: it may still register a real job.
        if(entries.size>=100)throw Error('채팅 실행 요청이 많습니다. 채팅 창을 다시 열어 주세요.')
        const result=Promise.resolve().then(()=>run(current.scene_number!,action));entries.set(id,{key,result});return result
    }
}

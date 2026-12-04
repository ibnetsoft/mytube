import { frameLedger, frameAt, rational, type Time, type FrameLedger } from './airMotionClock'
import { interpolateMotion, normalizeMotionDraft, type MotionScene } from './stdMotionStudio'
import { animationFrame, validateAnimation, type MotionAnimation } from './airMotionAnimation'

export const MOTION_COMPILER = 'air-motion-core/0.3.0'
export type MotionAsset = {id:string;sha256:string;kind:'image'|'psd'|'patch';width:number;height:number;parent?:{id:string;sha256:string}}
export type MotionCut = {sceneId:string;cutId:string;start:Time;end:Time;assetId:string;motion:MotionScene;animation?:MotionAnimation}
export type MotionSnapshot = {
    contract:'air_motion_snapshot/v1';projectId:string
    scope:{kind:'full_project';projectOrigin:'0'}|{kind:'scene_excerpt';projectOrigin:Time|null}
    aspect:'16:9'|'9:16';assets:MotionAsset[];cuts:MotionCut[]
    audio:{assetId:string;sha256:string;contract:'scene_editor_recording/v1'|'final_narration';pcm:{sampleRate:number;sampleCount:number;sha256:string};codecDiagnostics?:{codedSamples?:number;skipSamples?:number;primingSamples?:number;paddingSamples?:number;presentationSeconds?:string}}
    sourceContracts:{contract:string;sha256:string}[];approvedVisualTail?:Time
}
export type MotionPlan = {schema:'air_motion_plan/v1';compiler:typeof MOTION_COMPILER|'air-motion-core/0.1.0'|'air-motion-core/0.2.0';sourceSnapshotHash:string;planHash:string;projectId:string;scope:MotionSnapshot['scope'];assets:MotionAsset[];cuts:MotionCut[];audio:MotionSnapshot['audio'];sourceContracts:MotionSnapshot['sourceContracts'];approvedVisualTail?:Time;fps:{numerator:24;denominator:1};ledger:FrameLedger;coordinateSpace:'source_pixels';operations:{cutId:string;op:'composite'|'source-patch-animation';assetId:string}[];requiredFeatures:string[];profile:{id:'canvas-1080p24-pcm48/v1';width:number;height:number;sampleRate:48000}}
export const canonical=(value:any):string=>{
    if(value===null||typeof value==='string'||typeof value==='boolean')return JSON.stringify(value)
    if(typeof value==='number'&&Number.isFinite(value))return JSON.stringify(value)
    if(Array.isArray(value))return '['+value.map(canonical).join(',')+']'
    if(value&&Object.getPrototypeOf(value)===Object.prototype)return '{'+Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}'
    throw Error('Motion Plan must contain plain JSON data')
}
export async function sha256(bytes:Uint8Array|string) {
    const data=typeof bytes==='string'?new TextEncoder().encode(bytes):bytes
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256',data as BufferSource))].map(n=>n.toString(16).padStart(2,'0')).join('')
}
function keys(value:any,allowed:string[]) {if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!allowed.includes(k)))throw Error('Unsupported Motion Plan field')}
const hash=(s:string)=>{if(!/^[a-f0-9]{64}$/.test(s))throw Error('Missing SHA256')}
const id=(s:string)=>{if(typeof s!=='string'||!s.trim()||s.length>256||/[\u0000-\u001f]/.test(s))throw Error('Invalid identity')}
function validateSnapshot(s:MotionSnapshot) {
    keys(s,['contract','projectId','scope','aspect','assets','cuts','audio','sourceContracts','approvedVisualTail'])
    if(s.contract!=='air_motion_snapshot/v1'||!['16:9','9:16'].includes(s.aspect))throw Error('Invalid snapshot');id(s.projectId)
    keys(s.scope,['kind','projectOrigin'])
    if(s.scope.kind==='full_project'?s.scope.projectOrigin!=='0':s.scope.kind!=='scene_excerpt')throw Error('Explicit project origin required')
    if(s.scope.kind==='scene_excerpt'&&s.scope.projectOrigin!==null)frameAt(s.scope.projectOrigin)
    if(!s.assets.length||s.assets.length>10000||!s.cuts.length||s.cuts.length>10000)throw Error('Invalid asset/cut count')
    const assets=new Map<string,MotionAsset>()
    for(const a of s.assets){keys(a,['id','sha256','kind','width','height','parent']);id(a.id);hash(a.sha256)
        if(assets.has(a.id)||!['image','psd','patch'].includes(a.kind)||![a.width,a.height].every(n=>Number.isSafeInteger(n)&&n>0&&n<=16384))throw Error('Invalid source asset')
        if(a.parent){keys(a.parent,['id','sha256']);id(a.parent.id);hash(a.parent.sha256)}assets.set(a.id,a)}
    for(const a of s.assets)if(a.kind==='patch'&&(!a.parent||assets.get(a.parent.id)?.sha256!==a.parent.sha256||assets.get(a.parent.id)?.kind==='patch'))throw Error('Patch source identity mismatch')
    const cutIds=new Set<string>();let cursor:Time=0
    const ledger=frameLedger([0,...s.cuts.map(c=>c.end)],s.audio.pcm,{numerator:24,denominator:1},s.approvedVisualTail)
    for(const [cutIndex,c] of s.cuts.entries()){keys(c,['sceneId','cutId','start','end','assetId','motion','animation']);id(c.sceneId);id(c.cutId)
        if(cutIds.has(c.cutId)||rational(c.start).n*rational(cursor).d!==rational(cursor).n*rational(c.start).d)throw Error('Noncontiguous or duplicate cut');cutIds.add(c.cutId);cursor=c.end
        const a=assets.get(c.assetId);if(!a||a.kind==='patch'||c.motion.source!==a.kind)throw Error('Unsupported source operation')
        keys(c.motion,['source','fit','direction','keys','effects','transition','layers'])
        if(c.motion.effects.length||c.motion.transition!=='cut')throw Error('Unsupported effects/transition adapter (MOTION-004)')
        for(const k of c.motion.keys)keys(k,['t','x','y','scale','rotation','opacity'])
        for(const l of Object.values(c.motion.layers||{})){keys(l,['depth','keys']);for(const k of l.keys)keys(k,['t','x','y','scale','rotation','opacity'])}
        normalizeMotionDraft({version:1,enabled:true,aspect:s.aspect,fps:24,scenes:{'1':c.motion}})
        if(c.animation){
            if(a.kind==='image'&&c.motion.layers&&Object.keys(c.motion.layers).length)throw Error('PSD parallax/face compatibility requires MOTION-005')
            const numeric=(t:Time)=>{const q=rational(t);return Number(q.n)/Number(q.d)}
            validateAnimation(c.animation,assets,ledger.sceneFrameCounts[cutIndex],s.audio.sha256,numeric(c.start),numeric(c.end))
            if(c.animation.states[0].assetId!==c.assetId)throw Error('Initial source state mismatch')
        }
    }
    keys(s.audio,['assetId','sha256','contract','pcm','codecDiagnostics']);id(s.audio.assetId);hash(s.audio.sha256)
    if(!['scene_editor_recording/v1','final_narration'].includes(s.audio.contract))throw Error('Unsupported audio contract')
    keys(s.audio.pcm,['sampleRate','sampleCount','sha256']);hash(s.audio.pcm.sha256)
    if(s.audio.pcm.sampleRate!==48000)throw Error('Execution profile requires verified 48kHz PCM')
    if(s.audio.codecDiagnostics){keys(s.audio.codecDiagnostics,['codedSamples','skipSamples','primingSamples','paddingSamples','presentationSeconds']);for(const [k,v]of Object.entries(s.audio.codecDiagnostics))if(k!=='presentationSeconds'&&(!Number.isSafeInteger(v)||Number(v)<0))throw Error('Invalid codec diagnostics')}
    const contracts=['scene_editor_recording/v1','ambient_loop/v1','wuxia_native_timeline','editor_face_motion','editor_face_expression','psd_layers/v1','final_narration','frozen_motion_snapshot/v1']
    for(const c of s.sourceContracts){keys(c,['contract','sha256']);if(!contracts.includes(c.contract))throw Error('Unsupported source contract');hash(c.sha256)}
    // Bounded plain JSON, never source code, URLs, credentials or renderer extensions.
    if(canonical(s).length>8_000_000||/\b(?:bearer\s|service_role|api[_-]?key|access_token|javascript:|<script)/i.test(canonical(s)))throw Error('Executable/credential data forbidden')
}
export async function compileMotionPlan(snapshot:MotionSnapshot):Promise<MotionPlan> {
    validateSnapshot(snapshot)
    const s=JSON.parse(canonical(snapshot)) as MotionSnapshot
    const ledger=frameLedger([0,...s.cuts.map(c=>c.end)],s.audio.pcm,{numerator:24,denominator:1},s.approvedVisualTail)
    const {contract:_,aspect,...rest}=s
    const unsigned={...rest,schema:'air_motion_plan/v1' as const,compiler:MOTION_COMPILER as typeof MOTION_COMPILER,sourceSnapshotHash:await sha256(canonical(s)),fps:{numerator:24 as const,denominator:1 as const},ledger,coordinateSpace:'source_pixels' as const,operations:s.cuts.map(c=>({cutId:c.cutId,op:c.animation?'source-patch-animation' as const:'composite' as const,assetId:c.assetId})),requiredFeatures:[...new Set(s.cuts.flatMap(c=>[c.motion.source==='psd'?'psd-raster-mask-camera-depth':'still-camera',...(c.animation?['source-state-schedule',...(c.animation.ambient.length?['prepared-ambient-png']:[]),...c.animation.faces.map(f=>'prepared-'+f.mode),...(c.animation.bindings?.length?['psd-source-bound-layers']:[]),...(c.animation.regions?.length?['prepared-region-mesh']:[]),...([...(c.animation.bindings||[]),...(c.animation.regions||[])].some(p=>p.qualification==='technical_fixture')?['technical-fixture-only']:[])]:[])]))].sort(),profile:{id:'canvas-1080p24-pcm48/v1' as const,width:aspect==='16:9'?1920:1080,height:aspect==='16:9'?1080:1920,sampleRate:48000 as const}}
    return {...unsigned,planHash:await sha256(canonical(unsigned))}
}
export async function validateMotionPlan(plan:MotionPlan) {
    keys(plan,['schema','compiler','sourceSnapshotHash','planHash','projectId','scope','assets','cuts','audio','sourceContracts','approvedVisualTail','fps','ledger','coordinateSpace','operations','requiredFeatures','profile'])
    const expected=await compileMotionPlan({contract:'air_motion_snapshot/v1',projectId:plan.projectId,scope:plan.scope,aspect:plan.profile.width===1920?'16:9':'9:16',assets:plan.assets,cuts:plan.cuts,audio:plan.audio,sourceContracts:plan.sourceContracts,...(plan.approvedVisualTail===undefined?{}:{approvedVisualTail:plan.approvedVisualTail})})
    if(plan.compiler==='air-motion-core/0.2.0'){if(plan.cuts.some(c=>c.animation?.bindings||c.animation?.regions))throw Error('New features require compiler 0.3.0');expected.compiler=plan.compiler;const {planHash:_,...unsigned}=expected;expected.planHash=await sha256(canonical(unsigned))}
    if(plan.compiler==='air-motion-core/0.1.0'&&!plan.cuts.some(c=>c.animation)){expected.compiler=plan.compiler;const {planHash:_,...unsigned}=expected;expected.planHash=await sha256(canonical(unsigned))}
    if(canonical(expected)!==canonical(plan))throw Error('Motion Plan integrity/derived ledger mismatch')
    return plan
}
export function evaluateMotionFrame(plan:MotionPlan,index:number) {
    if(!Number.isSafeInteger(index)||index<0||index>=plan.ledger.frameCount)throw Error('Frame outside ledger')
    const cutIndex=plan.ledger.boundaries.findIndex((end,i)=>i>0&&index<end)-1,cut=plan.cuts[cutIndex],time=index/24
    const numberTime=(t:Time)=>typeof t==='object'?Number(t.numerator)/Number(t.denominator):Number(t)
    const start=numberTime(cut.start),end=numberTime(cut.end),phase=Math.max(0,Math.min(1,(time-start)/(end-start)))
    const animation=cut.animation?animationFrame(cut.animation,index-plan.ledger.boundaries[cutIndex],new Map(plan.assets.map(a=>[a.id,a]))):null
    return {index,time,duration:1/24,cutIndex,cutId:cut.cutId,sceneId:cut.sceneId,assetId:animation?.sourceId||cut.assetId,overlays:animation?.overlays||[],phase,pose:interpolateMotion(cut.motion.keys,phase),layerOrder:'artwork-bottom-to-top' as const,coordinateSpace:plan.coordinateSpace}
}

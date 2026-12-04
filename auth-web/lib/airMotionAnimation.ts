import { validateLayerRegions, type LayerBinding, type RegionPackage } from './airMotionRegions'
import { ambientFrameIndex, validAmbientLoop, type AmbientLoop } from './stdAmbientLoop'
import { faceBoxesOverlap, isFaceBox } from './stdFaceMotion'
import type { MotionAsset } from './airMotionPlan'

export type Span = { start:number; end:number }
export type MotionAmbient = {
    sourceId:string; layerId?:string; contract:'ambient_loop/v1'; role:AmbientLoop['role']; region:number[]; protected_regions:number[][]
    start_ms:number; end_ms:number; phase_ms:number; repeat:boolean; gifSha256:string; provenanceHash:string
    frames:{assetId:string;duration_ms:number}[]
}
export type MotionFace = {
    mode:'mouth'|'blink'|'expression';sourceId:string;layerId?:string;character:string;boxes:number[][];ranges:Span[]
    patches:{pose:string;assetId:string}[];keys:{frame:number;pose:string}[]
    speech?:{row:number;text:string;speaker:string;voiceId:string;kind:'dialogue';start:number;end:number}[]
    audioSha256?:string;receiptHash:string
}
export type MotionAnimation = {version:1;states:{assetId:string;start:number;end:number}[];ambient:MotionAmbient[];faces:MotionFace[];bindings?:LayerBinding[];regions?:RegionPackage[]}
const fields=(v:any,allowed:string[])=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!allowed.includes(k)))throw Error('Unsupported animation field')}
const hash=(s:string)=>{if(!/^[a-f0-9]{64}$/.test(s))throw Error('Invalid animation SHA256')}
const span=(s:Span,count:number)=>{fields(s,['start','end']);if(!Number.isSafeInteger(s.start)||!Number.isSafeInteger(s.end)||s.start<0||s.end<=s.start||s.end>count)throw Error('Invalid animation frame window')}
export function ambientContract(loop:MotionAmbient,assets:Map<string,MotionAsset>):AmbientLoop {
    const source=assets.get(loop.sourceId)!
    return {contract:loop.contract,enabled:true,source_sha256:source?.sha256,width:source?.width,height:source?.height,role:loop.role,region:loop.region,protected_regions:loop.protected_regions,start_ms:loop.start_ms,end_ms:loop.end_ms,phase_ms:loop.phase_ms,repeat:loop.repeat,
        frames:loop.frames.map(f=>({duration_ms:f.duration_ms,sha256:assets.get(f.assetId)?.sha256||'',media_url:'/api/std/prepared-frame',gcs_bucket:'derived-plan',gcs_path:f.assetId}))}
}
export function validateAnimation(a:MotionAnimation,assets:Map<string,MotionAsset>,count:number,audioSha:string,cutStart:number,cutEnd:number) {
    fields(a,['version','states','ambient','faces','bindings','regions'])
    if(a.version!==1||!Array.isArray(a.states)||!a.states.length||a.states.length>10000||!Array.isArray(a.ambient)||a.ambient.length>64||!Array.isArray(a.faces)||a.faces.length>48)throw Error('Invalid animation manifest')
    let cursor=0
    for(const s of a.states){fields(s,['assetId','start','end']);span({start:s.start,end:s.end},count)
        if(s.start!==cursor||!['image','psd'].includes(assets.get(s.assetId)?.kind||''))throw Error('State source/clock mismatch; PSD faces require MOTION-005');cursor=s.end}
    if(cursor!==count)throw Error('State schedule must cover the global cut frame interval')
    for(const s of a.states)if(a.ambient.filter(l=>l.sourceId===s.assetId).length>4)throw Error('At most four ambient loops per source state')
    validateLayerRegions(a.bindings||[],a.regions||[],assets,a.states.map(s=>s.assetId),cutEnd-cutStart)
    const parent=(id:string,sourceId:string,layerId?:string)=>{const patch=assets.get(id),source=assets.get(sourceId),binding=a.bindings?.find(b=>b.sourceId===sourceId&&b.layerId===layerId),reference=binding?assets.get(binding.referenceId):source
        if(!source||source.kind==='psd'&&!binding||source.kind==='image'&&layerId||!reference||!a.states.some(s=>s.assetId===sourceId)||!patch||patch.kind!=='patch'||patch.parent?.id!==reference.id||patch.parent.sha256!==reference.sha256||patch.width!==source.width||patch.height!==source.height)throw Error('Patch parent/source SHA or dimensions mismatch')}
    for(const loop of a.ambient){fields(loop,['sourceId','layerId','contract','role','region','protected_regions','start_ms','end_ms','phase_ms','repeat','gifSha256','provenanceHash','frames']);hash(loop.gifSha256);hash(loop.provenanceHash)
        for(const f of loop.frames){fields(f,['assetId','duration_ms']);parent(f.assetId,loop.sourceId,loop.layerId)}
        if(!validAmbientLoop(ambientContract(loop,assets)))throw Error('Invalid ambient duration, ROI or protected region')
    }
    for(const face of a.faces){fields(face,['mode','sourceId','layerId','character','boxes','ranges','patches','keys','speech','audioSha256','receiptHash']);hash(face.receiptHash)
        const expressionBox=(b:any)=>Array.isArray(b)&&b.length===4&&b.every((n:any)=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1)&&b[2]>b[0]&&b[3]>b[1]&&b[2]-b[0]<=.67&&b[3]-b[1]<=.85
        if(!['mouth','blink','expression'].includes(face.mode)||typeof face.character!=='string'||!face.character.trim()||face.character.length>80||!Array.isArray(face.boxes)||!face.boxes.length||face.boxes.length>24||!face.boxes.every(face.mode==='expression'?expressionBox:isFaceBox)||!Array.isArray(face.ranges)||!face.ranges.length||face.ranges.length>10000)throw Error('Invalid face geometry')
        for(const r of face.ranges){span(r,count);if(!a.states.some(s=>s.assetId===face.sourceId&&s.start<=r.start&&s.end>=r.end))throw Error('Face window crosses a state/video source conflict')}
        if(face.mode==='blink'&&face.boxes.length!==2)throw Error('Both blink eyes are required')
        const poses=face.mode==='mouth'?['closed','half','open']:face.mode==='blink'?['left','right']:['active']
        if(face.patches.length!==poses.length||new Set(face.patches.map(p=>p.pose)).size!==poses.length)throw Error('Missing face poses')
        for(const p of face.patches){fields(p,['pose','assetId']);if(!poses.includes(p.pose))throw Error('Unsupported face pose');parent(p.assetId,face.sourceId,face.layerId)}
        let last=-1
        if(!Array.isArray(face.keys)||face.keys.length>100000)throw Error('Invalid prepared HOLD keys')
        if(face.mode!=='mouth'&&face.keys.length)throw Error('Only mouth operations carry HOLD pose keys')
        for(const k of face.keys){fields(k,['frame','pose']);if(!Number.isSafeInteger(k.frame)||k.frame<0||k.frame>=count||k.frame<=last||!poses.includes(k.pose))throw Error('Invalid prepared HOLD keys');last=k.frame}
        if(face.mode==='mouth'){
            if(face.audioSha256!==audioSha||!face.speech?.length||face.speech.length!==face.ranges.length)throw Error('Mouth audio SHA / speech binding mismatch')
            for(const [i,row] of face.speech.entries()){fields(row,['row','text','speaker','voiceId','kind','start','end']);const r=face.ranges[i]
                if(row.kind!=='dialogue'||row.speaker!==face.character||!Number.isSafeInteger(row.row)||row.row<0||!row.text.trim()||!row.voiceId||![row.start,row.end].every(Number.isFinite)||row.start<cutStart-1e-6||row.end>cutEnd+1e-6||row.end<=row.start||Math.round((row.start-cutStart)*24)!==r.start||Math.min(count,Math.round((row.end-cutStart)*24))!==r.end)throw Error('Mouth character/dialogue row timeline mismatch')}
        }else if(face.speech||face.audioSha256)throw Error('Non-mouth cue cannot carry speech')
    }
    // The existing face box/time disjointness rule is kept, including expressions.
    // Pixel alpha intersections are checked again after decoding prepared PNGs.
    a.faces.forEach((f,i)=>a.faces.slice(i+1).forEach(g=>{
        const ranges=(v:MotionFace)=>v.mode==='mouth'?a.states.filter(s=>s.assetId===v.sourceId):v.ranges
        if(f.sourceId===g.sourceId&&f.layerId===g.layerId&&f.mode==='expression'&&g.mode==='expression'&&f.character===g.character&&f.ranges.some(r=>g.ranges.some(s=>r.start<s.end&&s.start<r.end)))throw Error('Overlapping expressions on the same character')
        if(f.sourceId===g.sourceId&&f.layerId===g.layerId&&f.boxes.some(b=>g.boxes.some(c=>faceBoxesOverlap(b as any,c as any)))&&ranges(f).some(r=>ranges(g).some(s=>r.start<s.end&&s.start<r.end)))throw Error('Overlapping expression/eye/mouth patches need verified compatibility (MOTION-005)')
    }))
}
export function animationFrame(a:MotionAnimation,localFrame:number,assets:Map<string,MotionAsset>) {
    // Project the global integer ledger onto the existing frozen scene frame
    // clock. Do not introduce a second fractional-ms phase at non-grid cuts.
    const localMs=localFrame/24*1000
    const sourceId=a.states.find(s=>localFrame>=s.start&&localFrame<s.end)?.assetId
    if(!sourceId)throw Error('No active source state')
    const overlays:{assetId:string;layerId?:string;kind:string;character?:string;pose?:string;boxes:number[][];ambient?:boolean}[]=[]
    for(const loop of a.ambient)if(loop.sourceId===sourceId){const i=ambientFrameIndex(ambientContract(loop,assets),localMs);if(i!==null)overlays.push({assetId:loop.frames[i].assetId,...(loop.layerId?{layerId:loop.layerId}:{}),kind:loop.role,boxes:[loop.region],ambient:true})}
    for(const face of a.faces)if(face.sourceId===sourceId){const active=face.ranges.some(r=>localFrame>=r.start&&localFrame<r.end)
        // Rest is always closed; narration/other speakers never drive this mouth.
        let pose=face.mode==='mouth'?'closed':'active'
        if(active&&face.mode==='mouth')for(const key of face.keys){if(key.frame>localFrame)break;pose=key.pose}
        if(active||face.mode==='mouth')for(const patch of face.mode==='blink'?face.patches:[face.patches.find(p=>p.pose===pose)!])overlays.push({assetId:patch.assetId,...(face.layerId?{layerId:face.layerId}:{}),kind:face.mode,character:face.character,pose:patch.pose,boxes:face.mode==='blink'?[face.boxes[patch.pose==='left'?0:1]]:face.boxes})
    }
    return {sourceId,overlays}
}

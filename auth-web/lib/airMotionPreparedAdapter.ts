import { matchingFaceMotionReceipt } from './stdFaceMotionFreeze'
import { matchingFaceExpressionReceipt } from './stdFaceExpression'
import { validAmbientLoop, ambientFrameIndex, type AmbientLoop } from './stdAmbientLoop'
import { subtitleDialogueSpeakerName } from './stdDialogueSceneIndex'
import { canonical, sha256, type MotionAsset } from './airMotionPlan'
import type { MotionAnimation, MotionFace } from './airMotionAnimation'
import { assertWuxiaArtUsable } from './stdWuxiaArtQuality'
import type { LayerBinding, RegionPackage } from './airMotionRegions'
import { regionLayerKey } from './stdRegionMotion'

export type PreparedAnimation = {
    assets:MotionAsset[]
    bindings?:LayerBinding[];regions?:RegionPackage[]
    ambient?:{loop:AmbientLoop;gifSha256:string;frameAssetIds:string[]}[]
    motion?:{input:any;receipt:any;audioSha256:string;patches:{pose:string;assetId:string;keys:number[][]}[][]}
    expressions?:{input:any;receipt:any;patches:{assetId:string;boxes:number[][]}[]}
}

/** Only verified preparation data is admitted; file/storage/code strings never enter the Plan. */
export async function preparedAnimation(scene:any,prepared:PreparedAnimation,assets:MotionAsset[],rows:any[],audio:any,count:number):Promise<MotionAnimation> {
    const map=new Map(assets.map(a=>[a.id,a])),timeline=scene.wuxia_timeline
    let states:MotionAnimation['states']=[{assetId:scene.source.id,start:0,end:count}]
    if(timeline){
        if(!/^wuxia_native_timeline\/v[1-6]$/.test(timeline.contract)||timeline.samples.length<count)throw Error('Invalid frozen state frame schedule')
        states=[]
        for(let frame=0;frame<count;frame++){
            const sample=timeline.samples[frame]
            if(sample.video||sample.graphics?.length||Object.keys(sample.effects||{}).length||Object.keys(sample.motion||{}).length||sample.cinematic||sample.transition&&sample.transition.kind!=='none'||sample.mouths?.length)throw Error('Unsupported frozen state effect/video/legacy mouth; explicit adapter required')
            const state=timeline.states.find((s:any)=>s.asset_id===sample.state),source=map.get(sample.state)
            assertWuxiaArtUsable(state)
            if(timeline.anatomy_required&&(!state?.anatomy_approval||state.anatomy_approval.source_sha256!==state.sha256||state.anatomy_approval.decision!=='passed'))throw Error('Frozen state needs source-bound anatomy approval')
            if(!state||state.anatomy_hold||state.clip||!source||source.sha256!==state.sha256)throw Error('Frozen state source SHA / video conflict')
            const previous=states.at(-1);if(previous?.assetId===source.id)previous.end=frame+1;else states.push({assetId:source.id,start:frame,end:frame+1})
            // Frozen ambient choices were already evaluated by wuxiaSceneFrame.
            for(const active of sample.ambient||[]){const loop=state.ambient_loops?.[active.loop];if(!loop||ambientFrameIndex(loop,frame/24*1000)!==active.frame)throw Error('Frozen ambient/global frame selection mismatch')}
        }
    }
    const animation:MotionAnimation={version:1,states,ambient:[],faces:[],...(prepared.bindings?{bindings:prepared.bindings}:{}),...(prepared.regions?{regions:prepared.regions}:{})}
    const loops=timeline?timeline.states.flatMap((s:any)=>(s.ambient_loops||[]).map((loop:any)=>({loop,sourceId:s.asset_id}))):(scene.ambient_loops||[]).map((loop:any)=>({loop,sourceId:scene.source.id}))
    for(const {loop,sourceId} of loops){
        if(!validAmbientLoop(loop)||loop.attack_sprite||loop.sword_aura||map.get(sourceId)?.sha256!==loop.source_sha256)throw Error('Unsupported/invalid frozen ambient source')
        if(!loop.enabled)continue
        const p=prepared.ambient?.find(p=>canonical(p.loop)===canonical(loop))
        if(!p||p.frameAssetIds.length!==loop.frames.length)throw Error('Missing prepared ambient PNGs')
        loop.frames.forEach((f:any,i:number)=>{if(map.get(p.frameAssetIds[i])?.sha256!==f.sha256)throw Error('Prepared ambient frame SHA mismatch')})
        animation.ambient.push({sourceId,contract:loop.contract,role:loop.role,region:loop.region,protected_regions:loop.protected_regions,start_ms:loop.start_ms,end_ms:loop.end_ms,phase_ms:loop.phase_ms,repeat:loop.repeat,gifSha256:p.gifSha256,provenanceHash:await sha256(canonical(loop)),frames:p.frameAssetIds.map((assetId,i)=>({assetId,duration_ms:loop.frames[i].duration_ms}))})
    }
    const m=prepared.motion
    if(m){
        if(!matchingFaceMotionReceipt(m.input,{editor_face_motion:m.receipt})||m.input.fps!==24||m.audioSha256!==audio.metadata.sha256||m.input.cues.length!==m.patches.length||m.receipt.cues.some((c:any)=>c.render_review?.passed!==true))throw Error('Face preparation receipt / audio identity mismatch')
        for(const [i,cue] of m.input.cues.entries()){
            const sourceId=m.input.state_id||scene.source.id,source=map.get(sourceId),receipt=m.receipt.cues[i],patches=m.patches[i]
            if(!source||source.sha256!==m.input.source_sha256||source.sha256!==receipt.source_sha256||patches.length!==receipt.patches.length||patches.some((p,j)=>map.get(p.assetId)?.sha256!==receipt.patches[j]))throw Error('Face preparation source / patch SHA mismatch')
            const face:MotionFace={mode:cue.mode==='editor_mouth_motion'?'mouth':'blink',sourceId,character:cue.character,boxes:cue.boxes,ranges:cue.ranges.map((r:any)=>({start:r.start_frame,end:r.end_frame})),patches:patches.map(({pose,assetId})=>({pose,assetId})),keys:[],receiptHash:await sha256(canonical(receipt))}
            if(face.mode==='mouth'){
                for(const p of patches){let last=-1;for(const k of p.keys){if(!Array.isArray(k)||k.length!==2||!Number.isFinite(k[0])||k[0]<=last||![0,100].includes(k[1]))throw Error('Invalid prepared opacity HOLD key order');last=k[0]}}
                face.audioSha256=m.audioSha256
                face.speech=cue.speech.map((speech:any)=>{
                    const row=rows.find((row:any)=>row.dialogue_kind==='dialogue'&&subtitleDialogueSpeakerName(row)===cue.character&&row.start===speech.start&&row.end===speech.end)
                    const t=audio.metadata.row_timeline?.[row?.editor_row]
                    if(!row||!Number.isSafeInteger(row.editor_row)||t&&(t.text!==row.text||t.voice_id!==row.voice_id||t.speaker!==undefined&&t.speaker!==cue.character))throw Error('Prepared mouth row / speaker / voice mismatch')
                    return {row:row.editor_row,text:row.text,speaker:cue.character,voiceId:row.voice_id,kind:'dialogue' as const,start:row.start,end:row.end}
                })
                let previous=''
                for(let frame=0;frame<count;frame++){
                    const active=face.ranges.some(r=>frame>=r.start&&frame<r.end)
                    const visible=patches.filter(p=>{let opacity=0;for(const key of p.keys){if(!Array.isArray(key)||key.length!==2||![0,100].includes(key[1])||!Number.isFinite(key[0])||key[0]<0)throw Error('Invalid prepared opacity HOLD key');if(Math.round(key[0]*24)<=frame)opacity=key[1]}return opacity===100})
                    if(active&&visible.length!==1)throw Error('Prepared mouth needs one visible pose in every dialogue frame')
                    const pose=active?visible[0].pose:'closed';if(pose!==previous){face.keys.push({frame,pose});previous=pose}
                }
            }
            animation.faces.push(face)
        }
    }
    const e=prepared.expressions
    if(e){
        if(!matchingFaceExpressionReceipt(e.input,{editor_face_expression:e.receipt}))throw Error('Expression preparation receipt mismatch')
        const cues=e.input.version===2?e.input.cues:[e.input],receipts=e.receipt.version===2?e.receipt.cues:[e.receipt]
        if(cues.length!==e.patches.length)throw Error('Missing expression PNG/mask')
        for(const [i,cue]of cues.entries()){
            const sourceId=cue.state_id||scene.source.id,p=e.patches[i]
            if(map.get(sourceId)?.sha256!==cue.source_sha256||map.get(p.assetId)?.sha256!==receipts[i].patch_sha256)throw Error('Expression source/patch SHA mismatch')
            animation.faces.push({mode:'expression',sourceId,character:cue.character,boxes:p.boxes,ranges:[{start:cue.start_frame,end:cue.end_frame}],patches:[{pose:'active',assetId:p.assetId}],keys:[],receiptHash:await sha256(canonical(receipts[i]))})
        }
    }
    return animation
}

/** Existing region package approval is consumed, never manufactured here. */
export async function regionPackageFromReviewed(input:{source:MotionAsset;imageId:string;package:any;motions:RegionPackage['regions'];roleAssets:Record<string,MotionAsset>;protectedBoxes:number[][];backgroundAssetId?:string;layerId?:string}):Promise<RegionPackage>{
    const metadata=input.package?.metadata||input.package,key=regionLayerKey(input.imageId,input.source.sha256,input.motions.map(r=>r.motion),input.backgroundAssetId||'')
    if(metadata?.state!=='approved'||metadata.key!==key||!metadata.result?.files)throw Error('An approved source-bound region layer package is required')
    for(const f of metadata.result.files){if(f.role==='composite')continue;const asset=input.roleAssets[f.role];if(!asset||asset.sha256!==f.sha256)throw Error('Reviewed region package bytes differ')}
    const background=metadata.result.files.find((f:any)=>f.role==='background')
    if(!background||!input.roleAssets.background||background.sha256!==input.roleAssets.background.sha256)throw Error('Reviewed clean plate is missing')
    for(const r of input.motions){const role='region:'+r.motion.id,file=metadata.result.files.find((f:any)=>f.role===role);if(!file||input.roleAssets[role]?.id!==r.assetId||input.roleAssets[role].sha256!==file.sha256)throw Error('Motion region is not bound to the reviewed package layer')}
    return {sourceId:input.source.id,...(input.layerId?{layerId:input.layerId}:{}),plateId:input.roleAssets.background.id,protectedBoxes:input.protectedBoxes,qualification:'reviewed_package',evidenceSha256:await sha256(canonical(metadata)),regions:input.motions}
}

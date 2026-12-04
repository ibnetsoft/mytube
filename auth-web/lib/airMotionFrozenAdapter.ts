import { compileMotionPlan, canonical, sha256, type MotionSnapshot, type MotionAsset } from './airMotionPlan'
import { frameLedger } from './airMotionClock'
import { preparedAnimation, type PreparedAnimation } from './airMotionPreparedAdapter'
import { freezeFaceMotion } from './stdFaceMotionFreeze'
import { lipSyncPlan, reviewedLipSyncAssets } from './stdLipSync'
import { parseFaceExpressionList, freezeFaceExpressionWindows } from './stdFaceExpression'

/** Consume freezeMotionCuts/register snapshot data after its existing validation.
 * Never selects audio, reinterprets a receipt, or silently drops an active effect.
 */
export async function compileFrozenMotionPlan(input:{projectId:string;frozen:any;scope:MotionSnapshot['scope'];dimensions:Record<string,{width:number;height:number}>;pcm:MotionSnapshot['audio']['pcm'];prepared?:Record<string,PreparedAnimation>;validation?:{project:any;scenes:any[];assets:any[]}}) {
    const f=input.frozen,ordered=f.ordered||f.scenes
    if(!Array.isArray(ordered)||!ordered.length||f.motion?.fps!==24||!['16:9','9:16'].includes(f.motion?.aspect))throw Error('Invalid frozen snapshot')
    if(f.sounds?.length||f.sfx_cues?.length||f.editorial_transition_plan||f.settings&&Object.keys(f.settings).length)throw Error('Frozen snapshot needs unsupported mix/overlay adapter (MOTION-004)')
    const assets:MotionAsset[]=[],seen=new Set<string>(),ledger=frameLedger([0,...ordered.map((s:any)=>s.end)],input.pcm)
    for(const p of Object.values(input.prepared||{}))for(const a of p.assets){const existing=assets.find(v=>v.id===a.id);if(existing&&canonical(existing)!==canonical(a))throw Error('Conflicting prepared asset identity');if(!existing){assets.push(a);seen.add(a.id)}}
    const cuts=await Promise.all(ordered.map(async(s:any,index:number)=>{
        const prepared=input.prepared?.[s.cut_id||`${s.number}:${index}`]
        const supported=['number','cut_id','text','title','direction','prepared_direction','creative_reference','preparation','start','end','source','source_kind']
        if(prepared)supported.push('editor_effect_directions','ambient_loops','wuxia_timeline')
        if(Object.keys(s).some(k=>!supported.includes(k)))throw Error('Frozen snapshot needs unsupported adapter (MOTION-004)')
        if((!prepared&&(s.editor_effect_directions?.length||s.ambient_loops?.length||s.wuxia_timeline))||s.still_mouth||s.speech_bubble_plan||s.webtoon||s.preparation||s.native_timeline||s.face_motion)
            throw Error('Frozen snapshot needs unsupported adapter (MOTION-004); use existing AE path')
        if(!['image','psd'].includes(s.source_kind)||!s.source?.id||!input.dimensions[s.source.id])throw Error('Unsupported frozen source')
        if(s.source.project_id!==input.projectId)throw Error('Frozen source project mismatch')
        const original={id:s.source.id,sha256:s.source.metadata?.sha256,kind:s.source_kind,...input.dimensions[s.source.id]}
        if(!seen.has(s.source.id)){assets.push(original);seen.add(s.source.id)}else if(canonical(assets.find(a=>a.id===s.source.id))!==canonical(original))throw Error('Frozen and prepared source identity conflict')
        let animation
        if(prepared){
            const unsupported=(s.editor_effect_directions||[]).filter((d:any)=>!['editor_mouth_motion','editor_eye_blink','face_expression'].includes(d.id))
            if(unsupported.length)throw Error('Unsupported frozen editor effect')
            const motion=freezeFaceMotion(s.editor_effect_directions||[],f.subtitles||[],{number:s.number,start:s.start,end:s.end,fps:24,frames:ledger.sceneFrameCounts[index]})
            if(motion&&(!prepared.motion||canonical(motion.cues)!==canonical(prepared.motion.input.cues)))throw Error('Prepared mouth/blink cues differ from frozen coordinates/times')
            if(prepared.motion&&!motion)throw Error('Prepared face cues are not selected in the frozen snapshot')
            const expressions=freezeFaceExpressionWindows(parseFaceExpressionList((s.editor_effect_directions||[]).find((d:any)=>d.id==='face_expression')),s.end-s.start,24,ledger.sceneFrameCounts[index])
            const expressionInput=prepared.expressions?(prepared.expressions.input.version===2?prepared.expressions.input.cues:[prepared.expressions.input]):[]
            if(expressions.length!==expressionInput.length||expressions.some((face,i)=>{const actual=expressionInput[i];return face.id!==actual.id||face.character!==actual.character||canonical(face.center)!==canonical(actual.center)||face.start_frame!==actual.start_frame||face.end_frame!==actual.end_frame}))throw Error('Prepared expression differs from selected frozen face/time')
            if(motion?.cues.some(c=>c.mode==='editor_mouth_motion')){
                const v=input.validation;if(!v)throw Error('Existing lipSyncPlan validation context required')
                const local=f.audio.metadata.contract==='scene_editor_recording/v1'?{recording:{audio:f.audio,timeline:f.audio.metadata.row_timeline,clocks:f.audio.metadata.scene_clocks},scope:new Set<number>(Object.keys(f.audio.metadata.scene_clocks).map(Number))}:undefined
                const verified=lipSyncPlan(v.project,v.scenes,v.assets,true,local)
                if(verified.some(item=>item.audio_id!==f.audio.id||item.audio.metadata.sha256!==f.audio.metadata.sha256))throw Error('Frozen audio differs from the existing verified narration selection')
                if(local)reviewedLipSyncAssets(v.project,v.scenes,v.assets,local.scope,local.recording,24)
            }
            animation=await preparedAnimation(s,prepared,assets,f.subtitles||[],f.audio,ledger.sceneFrameCounts[index])
        }
        return {sceneId:String(s.number),cutId:s.cut_id||`${s.number}:${index}`,start:s.start,end:s.end,assetId:animation?.states[0].assetId||s.source.id,motion:s.prepared_direction,...(animation?{animation}:{})}
    }))
    const audio=f.audio
    if(audio?.project_id!==input.projectId)throw Error('Frozen audio project mismatch')
    const contract=audio.metadata?.contract==='scene_editor_recording/v1'?'scene_editor_recording/v1':'final_narration'
    return compileMotionPlan({contract:'air_motion_snapshot/v1',projectId:input.projectId,scope:input.scope,aspect:f.motion.aspect,assets,cuts,audio:{assetId:audio.id,sha256:audio.metadata?.sha256,contract,pcm:input.pcm},sourceContracts:[{contract,sha256:await sha256(canonical(audio.metadata))},{contract:'frozen_motion_snapshot/v1',sha256:await sha256(canonical(f))}]})
}

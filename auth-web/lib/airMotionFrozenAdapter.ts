import { compileMotionPlan, canonical, sha256, type MotionSnapshot, type MotionAsset } from './airMotionPlan'

/** Consume freezeMotionCuts/register snapshot data after its existing validation.
 * Never selects audio, reinterprets a receipt, or silently drops an active effect.
 */
export async function compileFrozenMotionPlan(input:{projectId:string;frozen:any;scope:MotionSnapshot['scope'];dimensions:Record<string,{width:number;height:number}>;pcm:MotionSnapshot['audio']['pcm']}) {
    const f=input.frozen,ordered=f.ordered||f.scenes
    if(!Array.isArray(ordered)||!ordered.length||f.motion?.fps!==24||!['16:9','9:16'].includes(f.motion?.aspect))throw Error('Invalid frozen snapshot')
    if(f.sounds?.length||f.sfx_cues?.length||f.editorial_transition_plan||f.settings&&Object.keys(f.settings).length)throw Error('Frozen snapshot needs unsupported mix/overlay adapter (MOTION-004)')
    const assets:MotionAsset[]=[],seen=new Set<string>()
    const cuts=ordered.map((s:any,index:number)=>{
        const supported=['number','cut_id','text','title','direction','prepared_direction','creative_reference','preparation','start','end','source','source_kind']
        if(Object.keys(s).some(k=>!supported.includes(k)))throw Error('Frozen snapshot needs unsupported adapter (MOTION-004)')
        // These contracts remain intact; their execution adapters are deliberately deferred.
        if(s.editor_effect_directions?.length||s.ambient_loops?.length||s.wuxia_timeline||s.still_mouth||s.speech_bubble_plan||s.webtoon||s.preparation||s.native_timeline||s.face_motion)
            throw Error('Frozen snapshot needs unsupported adapter (MOTION-004); use existing AE path')
        if(!['image','psd'].includes(s.source_kind)||!s.source?.id||!input.dimensions[s.source.id])throw Error('Unsupported frozen source')
        if(s.source.project_id!==input.projectId)throw Error('Frozen source project mismatch')
        if(!seen.has(s.source.id)){assets.push({id:s.source.id,sha256:s.source.metadata?.sha256,kind:s.source_kind,...input.dimensions[s.source.id]});seen.add(s.source.id)}
        return {sceneId:String(s.number),cutId:s.cut_id||`${s.number}:${index}`,start:s.start,end:s.end,assetId:s.source.id,motion:s.prepared_direction}
    })
    const audio=f.audio
    if(audio?.project_id!==input.projectId)throw Error('Frozen audio project mismatch')
    const contract=audio.metadata?.contract==='scene_editor_recording/v1'?'scene_editor_recording/v1':'final_narration'
    return compileMotionPlan({contract:'air_motion_snapshot/v1',projectId:input.projectId,scope:input.scope,aspect:f.motion.aspect,assets,cuts,audio:{assetId:audio.id,sha256:audio.metadata?.sha256,contract,pcm:input.pcm},sourceContracts:[{contract,sha256:await sha256(canonical(audio.metadata))},{contract:'frozen_motion_snapshot/v1',sha256:await sha256(canonical(f))}]})
}

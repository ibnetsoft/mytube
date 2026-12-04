import { drawWebMotion, imageArtwork, readWebPsd, type WebArtwork } from './stdWebMotion'
import { evaluateMotionFrame, sha256, validateMotionPlan, type MotionPlan, type MotionAsset } from './airMotionPlan'

/** UI-free boundary: both browser and owned headless Chromium execute this code. */
export async function createMotionCanvasRenderer(plan:MotionPlan,resolve:(asset:MotionAsset)=>Promise<Uint8Array>) {
    // Own a snapshot: UI edits during an export cannot change validated execution.
    plan=structuredClone(plan)
    await validateMotionPlan(plan)
    const canvas=document.createElement('canvas');canvas.width=plan.profile.width;canvas.height=plan.profile.height
    let current:string|undefined,art:WebArtwork|undefined,disposed=false
    return {canvas,async drawFrame(index:number){
        if(disposed)throw Error('Renderer disposed')
        const frame=evaluateMotionFrame(plan,index),asset=plan.assets.find(a=>a.id===frame.assetId)!
        if(current!==asset.id){art=undefined;current=undefined;const bytes=(await resolve(asset)).slice()
            if(await sha256(bytes)!==asset.sha256)throw Error('Source bytes SHA256 mismatch')
            art=asset.kind==='psd'?await readWebPsd(bytes.slice().buffer):await imageArtwork(new Blob([bytes.slice().buffer]))
            if(art.width!==asset.width||art.height!==asset.height)throw Error('Source dimensions mismatch')
            current=asset.id
        }
        const layerIds=new Set(art!.layers.map(l=>l.id))
        if(Object.keys(plan.cuts[frame.cutIndex].motion.layers||{}).some(id=>!layerIds.has(id)))throw Error('Missing PSD layer target')
        const geometry=drawWebMotion(canvas,art!,plan.cuts[frame.cutIndex].motion,frame.phase)
        return {...frame,geometry}
    },dispose(){disposed=true;art=undefined;current=undefined;canvas.width=canvas.height=0}}
}

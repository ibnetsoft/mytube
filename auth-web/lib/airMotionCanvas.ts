import { drawWebMotion, imageArtwork, readWebPsd, type WebArtwork } from './stdWebMotion'
import { evaluateMotionFrame, sha256, validateMotionPlan, type MotionPlan, type MotionAsset } from './airMotionPlan'
import { createLayerComposer } from './airMotionLayerCanvas'

/** UI-free boundary: both browser and owned headless Chromium execute this code. */
export async function createMotionCanvasRenderer(plan:MotionPlan,resolve:(asset:MotionAsset)=>Promise<Uint8Array>) {
    // Own a snapshot: UI edits during an export cannot change validated execution.
    plan=structuredClone(plan)
    await validateMotionPlan(plan)
    const canvas=document.createElement('canvas');canvas.width=plan.profile.width;canvas.height=plan.profile.height
    // Export always reads pixels; pin the backend before Chrome's adaptive
    // GPU-to-CPU promotion can change rounding after many frames.
    canvas.getContext('2d',{willReadFrequently:true})
    const exportCanvas=(source:HTMLCanvasElement)=>{const c=document.createElement('canvas');c.width=source.width;c.height=source.height;c.getContext('2d',{willReadFrequently:true})!.drawImage(source,0,0);return c}
    const composite=document.createElement('canvas'),patches=new Map<string,{canvas:HTMLCanvasElement;validated:Set<string>}>()
    const diagnostics={sourceDecodes:0,sourceCacheHits:0,patchDecodes:0,patchCacheHits:0,staticCompositeBuilds:0,sourceDecodeMs:0,patchDecodeMs:0,roiValidationMs:0}
    let patchBytes=0
    const releasePatches=()=>{for(const p of patches.values())p.canvas.width=p.canvas.height=0;patches.clear();patchBytes=0}
    async function patchFor(overlay:ReturnType<typeof evaluateMotionFrame>['overlays'][number]) {
        const asset=plan.assets.find(a=>a.id===overlay.assetId)!
        let patch=patches.get(asset.id)
        if(!patch){const bytes=(await resolve(asset)).slice()
            diagnostics.patchDecodes++
            if(bytes.length<24||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)||asset.width*asset.height>16_000_000||await sha256(bytes)!==asset.sha256)throw Error('Prepared PNG hash/format/pixel limit mismatch')
            const incoming=asset.width*asset.height*4
            while(patches.size&&(patchBytes+incoming>128*1024*1024||patches.size>=32)){const id=patches.keys().next().value!,old=patches.get(id)!;patchBytes-=old.canvas.width*old.canvas.height*4;old.canvas.width=old.canvas.height=0;patches.delete(id)}
            const decodeStarted=performance.now();const loaded=await imageArtwork(new Blob([bytes.slice().buffer]))
            if(loaded.width!==asset.width||loaded.height!==asset.height)throw Error('Prepared PNG dimensions mismatch')
            patch={canvas:exportCanvas(loaded.layers[0].canvas),validated:new Set()};loaded.layers[0].canvas.width=loaded.layers[0].canvas.height=0;patches.set(asset.id,patch);patchBytes+=asset.width*asset.height*4;diagnostics.patchDecodeMs+=performance.now()-decodeStarted
        }else{diagnostics.patchCacheHits++;patches.delete(asset.id);patches.set(asset.id,patch)}
        const key=JSON.stringify([overlay.boxes,overlay.ambient])
        if(!patch.validated.has(key)){
            const roiStarted=performance.now();const width=asset.width,height=asset.height,boxes=overlay.boxes.map(b=>overlay.ambient?[Math.ceil(b[0]*width),Math.ceil(b[1]*height),Math.floor(b[2]*width),Math.floor(b[3]*height)]:b.map((v,i)=>Math.round(v*(i%2?height:width))))
            const pixels=patch.canvas.getContext('2d')!.getImageData(0,0,width,height).data
            for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(pixels[(y*width+x)*4+3]&&!boxes.some(b=>x>=b[0]&&x<b[2]&&y>=b[1]&&y<b[3]))throw Error('Prepared PNG alpha escaped source ROI / face mask')
            patch.validated.add(key);diagnostics.roiValidationMs+=performance.now()-roiStarted
        }
        while(patches.size>1&&(patchBytes>128*1024*1024||patches.size>32)){const id=patches.keys().next().value!,old=patches.get(id)!;patchBytes-=old.canvas.width*old.canvas.height*4;old.canvas.width=old.canvas.height=0;patches.delete(id)}
        return patch.canvas
    }
    const layerComposer=createLayerComposer(id=>patchFor({assetId:id,kind:'prepared-layer',boxes:[[0,0,1,1]]}),new Map(plan.assets.map(a=>[a.id,a])))
    const artworks=new Map<string,WebArtwork>();let compositeSignature=''
    const artworkBytes=(a:WebArtwork)=>[...new Set(a.layers.flatMap(l=>[l.canvas,l.unmasked,l.mask].filter(Boolean)as HTMLCanvasElement[]))].reduce((n,c)=>n+c.width*c.height*4,0)
    const releaseArtwork=(a:WebArtwork)=>{const unique=new Set(a.layers.flatMap(l=>[l.canvas,l.unmasked,l.mask].filter(Boolean)as HTMLCanvasElement[]));for(const c of unique)c.width=c.height=0}
    let current:string|undefined,art:WebArtwork|undefined,disposed=false
    return {canvas,getStats:()=>({...diagnostics,layerComposition:layerComposer.getStats()}),async drawFrame(index:number){
        if(disposed)throw Error('Renderer disposed')
        const frame=evaluateMotionFrame(plan,index),asset=plan.assets.find(a=>a.id===frame.assetId)!
        if(current!==asset.id){art=artworks.get(asset.id);current=undefined;compositeSignature='';if(!art){diagnostics.sourceDecodes++;const bytes=(await resolve(asset)).slice()
            if(await sha256(bytes)!==asset.sha256)throw Error('Source bytes SHA256 mismatch')
            const decodeStarted=performance.now();art=asset.kind==='psd'?await readWebPsd(bytes.slice().buffer):await imageArtwork(new Blob([bytes.slice().buffer]))
            if(art.width!==asset.width||art.height!==asset.height)throw Error('Source dimensions mismatch')
            if(artworkBytes(art)>256*1024*1024){releaseArtwork(art);throw Error('Source artwork exceeds 256 MiB export cache budget')}
            const original=art;art={...art,layers:art.layers.map(l=>({...l,canvas:exportCanvas(l.canvas),...(l.unmasked?{unmasked:exportCanvas(l.unmasked)}:{}),...(l.mask?{mask:exportCanvas(l.mask)}:{})}))};releaseArtwork(original)
            if(artworkBytes(art)>256*1024*1024){releaseArtwork(art);throw Error('Source artwork exceeds 256 MiB export cache budget')}
            diagnostics.sourceDecodeMs+=performance.now()-decodeStarted;artworks.set(asset.id,art);while(artworks.size>2||[...artworks.values()].reduce((n,a)=>n+artworkBytes(a),0)>256*1024*1024){const key=artworks.keys().next().value!;releaseArtwork(artworks.get(key)!);artworks.delete(key)}
            }else{diagnostics.sourceCacheHits++;artworks.delete(asset.id);artworks.set(asset.id,art)}
            current=asset.id
        }
        const layerIds=new Set(art!.layers.map(l=>l.id))
        if(Object.keys(plan.cuts[frame.cutIndex].motion.layers||{}).some(id=>!layerIds.has(id)))throw Error('Missing PSD layer target')
        let rendered=art!
        const animation=plan.cuts[frame.cutIndex].animation
        if(animation&&(animation.bindings?.length||animation.regions?.length)){
            for(const overlay of frame.overlays)await patchFor(overlay)
            rendered=await layerComposer.compose(art!,asset.id,animation,frame.overlays,(frame.index-plan.ledger.boundaries[frame.cutIndex])/24)
        }else if(frame.overlays.length){
            if(art!.layers.length!==1||asset.kind!=='image')throw Error('Patch / separated PSD compatibility requires MOTION-005')
            if(composite.width!==art!.width||composite.height!==art!.height){composite.width=art!.width;composite.height=art!.height}
            const signature=JSON.stringify([asset.id,frame.overlays.map(o=>o.assetId)])
            if(signature!==compositeSignature){diagnostics.staticCompositeBuilds++;const ctx=composite.getContext('2d')!;ctx.clearRect(0,0,composite.width,composite.height);ctx.drawImage(art!.layers[0].canvas,0,0)
            for(const overlay of frame.overlays)ctx.drawImage(await patchFor(overlay),0,0);compositeSignature=signature}
            rendered={...art!,layers:[{...art!.layers[0],canvas:composite}]}
        }
        const geometry=drawWebMotion(canvas,rendered,plan.cuts[frame.cutIndex].motion,frame.phase)
        return {...frame,geometry}
    },dispose(){disposed=true;art=undefined;current=undefined;layerComposer.dispose();for(const a of artworks.values())releaseArtwork(a);artworks.clear();releasePatches();composite.width=composite.height=canvas.width=canvas.height=0}}
}

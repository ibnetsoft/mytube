import { warpCanvas } from './stdWebMotionAdvanced'
import { regionPoint, type LayerBinding, type RegionPackage } from './airMotionRegions'
import { sha256, type MotionAsset } from './airMotionPlan'
import type { WebArtwork, WebLayer } from './stdWebMotion'
import type { MotionAnimation } from './airMotionAnimation'

type Overlay={assetId:string;layerId?:string;kind:string;boxes:number[][];ambient?:boolean}
const make=(w:number,h:number)=>{const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d',{willReadFrequently:true});return c}
const rgba=(c:HTMLCanvasElement)=>c.getContext('2d')!.getImageData(0,0,c.width,c.height).data
const alpha=(c:HTMLCanvasElement)=>{const d=rgba(c),a=new Uint8Array(c.width*c.height);for(let i=0;i<a.length;i++)a[i]=d[i*4+3];return a}
const pointIn=(polygon:number[][],x:number,y:number)=>{let inside=false;for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){const a=polygon[i],b=polygon[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside}return inside}
export function createLayerComposer(load:(id:string)=>Promise<HTMLCanvasElement>,assets:Map<string,MotionAsset>){
    const verified=new Set<string>(),work=new Map<string,HTMLCanvasElement>(),cropped=new Map<string,{canvas:HTMLCanvasElement;left:number;top:number}>(),signatures=new Map<string,string>(),sources:string[]=[]
    const clear=()=>{for(const c of work.values())c.width=c.height=0;for(const c of cropped.values())c.canvas.width=c.canvas.height=0;work.clear();cropped.clear();verified.clear();signatures.clear()}
    const stats={builds:0,cacheHits:0}
    const budget=()=>{if([...work.values(),...[...cropped.values()].map(v=>v.canvas)].reduce((n,c)=>n+c.width*c.height*4,0)>128*1024*1024)throw Error('Layer composition cache exceeds 128 MiB profile budget')}
    async function bindingProof(binding:LayerBinding,layer:WebLayer){
        const key=JSON.stringify(binding);if(verified.has(key))return
        const raw=layer.unmasked||layer.canvas,[x,y,w,h]=binding.bounds
        if(x!==layer.left||y!==layer.top||w!==raw.width||h!==raw.height||await sha256(new Uint8Array(rgba(raw)))!==binding.rasterSha256)throw Error('PSD target layer raster/bounds changed')
        const mask=layer.mask?alpha(layer.mask):new Uint8Array(w*h).fill(255)
        if(await sha256(mask)!==binding.maskSha256)throw Error('PSD raster mask changed')
        const ref=await load(binding.referenceId),data=rgba(ref),expected=rgba(raw)
        for(let py=0;py<ref.height;py++)for(let px=0;px<ref.width;px++){
            const i=(py*ref.width+px)*4
            if(px<x||py<y||px>=x+w||py>=y+h){if(data[i+3])throw Error('Character reference escaped target layer bounds')}
            else{const j=((py-y)*w+px-x)*4;for(let c=0;c<4;c++)if(data[i+c]!==expected[j+c])throw Error('Face preparation reference is not the bound PSD layer')}
        }
        verified.add(key)
    }
    async function regionProof(p:RegionPackage,reference:HTMLCanvasElement,bounds:number[]){
        const key=JSON.stringify(p);if(verified.has(key))return
        const plate=await load(p.plateId),rest=make(plate.width,plate.height),ctx=rest.getContext('2d')!;ctx.drawImage(plate,0,0)
        for(const r of p.regions){const image=await load(r.assetId),mask=await load(r.maskId),data=rgba(image),a=alpha(mask),w=image.width,h=image.height;let left=w,top=h,right=0,bottom=0
            for(let y=0;y<h;y++)for(let x=0;x<w;x++){
                const i=y*w+x;if(data[i*4+3]!==a[i])throw Error('Region alpha and reviewed mask differ')
                if(!a[i])continue
                if(!pointIn(r.motion.polygon,(x+.5)/w,(y+.5)/h))throw Error('Region mask escaped exact polygon')
                if(p.protectedBoxes.some(b=>x>=b[0]*w&&x<b[2]*w&&y>=b[1]*h&&y<b[3]*h))throw Error('Region mask intersects protected face/body')
                left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x+1);bottom=Math.max(bottom,y+1)
            }
            if(right<=left||bottom<=top)throw Error('Empty prepared region mask')
            const anchor=r.motion.anchor,radius=r.rootRadius*Math.min(w,h)
            if(!a.some((v,i)=>v>0&&Math.hypot(i%w-anchor[0]*w,Math.floor(i/w)-anchor[1]*h)<=radius))throw Error('Region anchor has no prepared root coverage')
            // Conservative swept envelope, including interpolation between mesh vertices.
            const distance=Math.max(...r.motion.polygon.map(v=>Math.hypot((v[0]-r.motion.anchor[0])*w,(v[1]-r.motion.anchor[1])*h))),margin=['rotate','bend','walk'].includes(r.motion.action)?2*distance*Math.sin(Math.min(180,r.motion.amplitude)/2*Math.PI/180)+2:r.motion.amplitude/100*Math.max(w,h)+2
            if(left-margin<bounds[0]||top-margin<bounds[1]||right+margin>bounds[0]+bounds[2]||bottom+margin>bounds[1]+bounds[3])throw Error('Region swept envelope exceeds target layer bounds')
            if(p.protectedBoxes.some(b=>left-margin<b[2]*w&&right+margin>b[0]*w&&top-margin<b[3]*h&&bottom+margin>b[1]*h))throw Error('Region motion envelope intersects protected face/body')
            const regionCanvas=make(right-left,bottom-top);regionCanvas.getContext('2d')!.drawImage(image,-left,-top);cropped.set(r.assetId,{canvas:regionCanvas,left,top});budget();ctx.drawImage(image,0,0)
        }
        const actual=rgba(rest),expected=rgba(reference);if(actual.length!==expected.length)throw Error('Region reference canvas mismatch')
        for(let i=0;i<actual.length;i++)if(Math.abs(actual[i]-expected[i])>1)throw Error('Clean plate and region layers do not reconstruct the approved reference')
        rest.width=rest.height=0;verified.add(key)
    }
    return {getStats:()=>({...stats}),async compose(art:WebArtwork,sourceId:string,a:MotionAnimation,overlays:Overlay[],seconds:number){
        if(!sources.includes(sourceId)){sources.push(sourceId);if(sources.length>2){clear();sources.splice(0,sources.length,sourceId)}}
        const bindings=a.bindings||[],packages=(a.regions||[]).filter(p=>p.sourceId===sourceId),source=assets.get(sourceId)!,layers:WebLayer[]=[]
        for(const layer of art.layers){
            const layerId=source.kind==='psd'?layer.id:undefined,binding=bindings.find(b=>b.sourceId===sourceId&&b.layerId===layerId),selected=overlays.filter(o=>o.layerId===layerId),p=packages.find(p=>p.layerId===layerId),key=sourceId+':'+layer.id
            if(!selected.length&&!p){layers.push(layer);continue}
            if(source.kind==='psd'&&!binding)throw Error('Unverified PSD patch target')
            if(binding)await bindingProof(binding,layer)
            const raw=layer.unmasked||layer.canvas
            let c=work.get(key);if(!c){c=make(raw.width,raw.height);work.set(key,c);budget()}
            const active=p?.regions.some(r=>r.motion.action!=='hold'&&seconds>r.motion.start&&seconds<r.motion.start+r.motion.period*r.motion.cycles)
            const signature=JSON.stringify([selected.map(o=>o.assetId),p,active?seconds:0])
            if(signatures.get(key)!==signature){stats.builds++;const ctx=c.getContext('2d')!;ctx.clearRect(0,0,c.width,c.height)
                const ref=binding?await load(binding.referenceId):raw
                if(p){await regionProof(p,ref,[layer.left,layer.top,raw.width,raw.height]);ctx.drawImage(await load(p.plateId),-layer.left,-layer.top)}else ctx.drawImage(raw,0,0)
                // Faces belong to this character layer; foreground layers still occlude them.
                for(const o of selected.filter(o=>!o.ambient).sort((a,b)=>['expression','blink','mouth'].indexOf(a.kind)-['expression','blink','mouth'].indexOf(b.kind))){
                    const clipped=make(c.width,c.height),cc=clipped.getContext('2d')!;cc.drawImage(await load(o.assetId),-layer.left,-layer.top);cc.globalCompositeOperation='destination-in';cc.drawImage(raw,0,0);ctx.drawImage(clipped,0,0);clipped.width=clipped.height=0
                }
                if(p)for(const [i,r]of p.regions.entries()){
                    const crop=cropped.get(r.assetId)!,result=warpCanvas(crop.canvas,24,24,point=>{const v=regionPoint(p,i,[point[0]+crop.left,point[1]+crop.top],seconds,[art.width,art.height]);return [v[0]-crop.left,v[1]-crop.top]})
                    ctx.drawImage(result.canvas,crop.left+result.left-layer.left,crop.top+result.top-layer.top)
                    if(result.canvas!==crop.canvas)result.canvas.width=result.canvas.height=0
                }
                for(const o of selected.filter(o=>o.ambient))ctx.drawImage(await load(o.assetId),-layer.left,-layer.top)
                if(layer.mask){ctx.globalCompositeOperation='destination-in';ctx.drawImage(layer.mask,0,0);ctx.globalCompositeOperation='source-over'}
                signatures.set(key,signature)
            }else stats.cacheHits++
            layers.push({...layer,canvas:c})
        }
        return {...art,layers}
    },dispose(){clear();sources.length=0}}
}

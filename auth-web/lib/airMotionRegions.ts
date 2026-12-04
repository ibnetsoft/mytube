import { validateRegionMotions, regionTransform, type RegionMotion } from './stdRegionMotion'
import type { MotionAsset } from './airMotionPlan'

export type LayerBinding = {sourceId:string;layerId:string;referenceId:string;bounds:[number,number,number,number];rasterSha256:string;maskSha256:string;qualification:'reviewed_package'|'technical_fixture';evidenceSha256:string}
export type RegionPackage = {sourceId:string;layerId?:string;plateId:string;protectedBoxes:number[][];qualification:'reviewed_package'|'technical_fixture';evidenceSha256:string;regions:{role:'hair'|'cloth';assetId:string;maskId:string;rootRadius:number;motion:RegionMotion}[]}
const fields=(v:any,names:string[])=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!names.includes(k)))throw Error('Unsupported layer/region field')}
const hash=(s:string)=>{if(!/^[a-f0-9]{64}$/.test(s))throw Error('Invalid layer/region SHA256')}
export function validateLayerRegions(bindings:LayerBinding[],packages:RegionPackage[],assets:Map<string,MotionAsset>,stateIds:string[],seconds:number){
    if(!Array.isArray(bindings)||bindings.length>80||!Array.isArray(packages)||packages.length>32)throw Error('Invalid layer/region count')
    const seen=new Set<string>()
    for(const b of bindings){fields(b,['sourceId','layerId','referenceId','bounds','rasterSha256','maskSha256','qualification','evidenceSha256']);hash(b.rasterSha256);hash(b.maskSha256);hash(b.evidenceSha256)
        const source=assets.get(b.sourceId),ref=assets.get(b.referenceId),key=b.sourceId+':'+b.layerId
        if(!source||source.kind!=='psd'||!stateIds.includes(b.sourceId)||!b.layerId||seen.has(key)||!ref||ref.kind!=='image'||ref.width!==source.width||ref.height!==source.height||!['reviewed_package','technical_fixture'].includes(b.qualification)||!Array.isArray(b.bounds)||b.bounds.length!==4||!b.bounds.every(Number.isSafeInteger)||b.bounds[0]<0||b.bounds[1]<0||b.bounds[2]<1||b.bounds[3]<1||b.bounds[0]+b.bounds[2]>source.width||b.bounds[1]+b.bounds[3]>source.height)throw Error('Invalid PSD layer binding/reference')
        seen.add(key)
    }
    const groups=new Set<string>()
    for(const p of packages){fields(p,['sourceId','layerId','plateId','protectedBoxes','qualification','evidenceSha256','regions']);hash(p.evidenceSha256)
        const source=assets.get(p.sourceId),binding=bindings.find(b=>b.sourceId===p.sourceId&&b.layerId===p.layerId),parent=binding?assets.get(binding.referenceId):source,key=p.sourceId+':'+(p.layerId||'image')
        if(!source||!stateIds.includes(p.sourceId)||!parent||source.kind==='psd'&&!binding||source.kind==='image'&&p.layerId||groups.has(key)||!['reviewed_package','technical_fixture'].includes(p.qualification))throw Error('Region source/layer binding conflict')
        groups.add(key)
        const child=(id:string)=>{const a=assets.get(id);if(!a||a.kind!=='patch'||a.parent?.id!==parent.id||a.parent.sha256!==parent.sha256||a.width!==source.width||a.height!==source.height)throw Error('Region source/mask/plate SHA mismatch')}
        child(p.plateId)
        if(!Array.isArray(p.protectedBoxes)||!p.protectedBoxes.length||p.protectedBoxes.length>100||p.protectedBoxes.some(b=>!Array.isArray(b)||b.length!==4||b.some(v=>!Number.isFinite(v)||v<0||v>1)||b[0]>=b[2]||b[1]>=b[3]))throw Error('Face/body protection boxes required')
        if(!Array.isArray(p.regions)||!p.regions.length||p.regions.length>32)throw Error('Prepared region layers required')
        const motions=p.regions.map(r=>r.motion),timeline={duration:seconds,subtitles:motions.map(m=>({id:m.subtitleId,text:'',start:m.start,end:seconds}))}
        const checked=validateRegionMotions(motions,timeline)
        if(checked.some((r,i)=>r.start!==motions[i].start))throw Error('Ambiguous region start cue')
        for(const r of p.regions){fields(r,['role','assetId','maskId','rootRadius','motion']);fields(r.motion,['id','name','polygon','anchor','action','amplitude','period','cycles','subtitleId','start','direction','parentId','restAngle','phaseOffset','walkPart','contour','occluded','replacementAssetId'])
            if(!Number.isFinite(r.motion.start)||r.motion.start<0||r.motion.start+r.motion.period*r.motion.cycles>seconds+.001)throw Error('Region window exceeds the existing scene clock')
            if(!['hair','cloth'].includes(r.role)||!Number.isFinite(r.rootRadius)||r.rootRadius<=0||r.rootRadius>.2||r.motion.contour!=='exact'||r.motion.occluded||r.motion.replacementAssetId)throw Error('Verified exact region/mask required')
            if(r.motion.parentId||['bend','walk'].includes(r.motion.action)||r.motion.restAngle)throw Error('Articulated body/joint deformation requires a separate verified profile')
            child(r.assetId);child(r.maskId)
        }
    }
}
/** Existing region transforms drive only an isolated, prepared texture. */
export function regionPoint(p:RegionPackage,index:number,point:[number,number],time:number,size:[number,number]):[number,number]{
    const region=p.regions[index],r=region.motion,elapsed=time-r.start,total=r.period*r.cycles
    if(elapsed<=0||elapsed>=total)return point
    const anchor:[number,number]=[r.anchor[0]*size[0],r.anchor[1]*size[1]],radius=region.rootRadius*Math.min(...size),distance=Math.hypot(point[0]-anchor[0],point[1]-anchor[1])
    if(distance<=radius)return point
    const maximum=Math.max(...r.polygon.map(q=>Math.hypot(q[0]*size[0]-anchor[0],q[1]*size[1]-anchor[1])))
    const v=Math.max(0,Math.min(1,(distance-radius)/Math.max(1,maximum-radius))),weight=v*v*(3-2*v),ramp=Math.min(r.period/4,total/2),ease=(v:number)=>v*v*(3-2*v),envelope=ease(Math.min(1,elapsed/ramp))*ease(Math.min(1,(total-elapsed)/ramp))
    const translated=['horizontal','vertical','scale'].includes(r.action),motion=translated?{...r,amplitude:r.amplitude*(r.direction||1),direction:1 as const,phaseOffset:0}:r,effective=translated?r.start+((elapsed+(r.phaseOffset||0)*r.period)%r.period):time
    const motions=p.regions.map(item=>item.motion.id===r.id?motion:item.motion),matrix=regionTransform(motions,r.id,effective,size),rest=regionTransform(motions,r.id,0,size),apply=(m:number[])=>[m[0]*point[0]+m[2]*point[1]+m[4],m[1]*point[0]+m[3]*point[1]+m[5]],a=apply(matrix),b=apply(rest)
    return [point[0]+(a[0]-b[0])*weight*envelope,point[1]+(a[1]-b[1])*weight*envelope]
}

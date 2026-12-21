import catalog from './shoppingUgcCatalog.json'
export function shoppingUgcDirection(format:string,category:string){
    if(format!=='ugc_review')return null
    const profile=catalog.profiles[category as keyof typeof catalog.profiles]||catalog.profiles.default
    return{contract:catalog.contract,...profile,speech:catalog.speech,editing:catalog.editing,motion:catalog.motion,disclosure:catalog.disclosure,verified_personal_experience:false}
}
export function ugcRenderDisclosure(project:any,end:number){
    const plan=(project.project_payload?.structure||project.structure||project.pregenerated_structure||{}).shopping_video_plan
    return plan?.format==='ugc_review'&&plan?.ugc?.contract===catalog.contract&&Number.isFinite(end)&&end>0?{shopping_ugc_disclosure:{text:catalog.disclosure,start:0,end}}:{}
}

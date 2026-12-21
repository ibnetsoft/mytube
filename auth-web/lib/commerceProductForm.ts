import {validatedCommerceProduct,type CommercePhoto,type CommerceProduct,type CommerceFact,type CommerceSourceInventory} from './commerceCatalog'
export type CommerceVariantDraft={id:string;sku:string;color:string;size:string;price:string;currency:string;stock:string;other_options?:{name:string;value:string}[];option_order?:string[];source_inventory?:CommerceSourceInventory}
export type CommerceProductDraft={external_id:string;name:string;brand:string;category:string;description:string;reference_url:string;specifications:string;variants:CommerceVariantDraft[];assets:CommercePhoto[];retained_facts?:CommerceFact[]}
export const emptyCommerceDraft=():CommerceProductDraft=>({external_id:'',name:'',brand:'',category:'',description:'',reference_url:'',specifications:'',variants:[{id:'option-1',sku:'',color:'',size:'',price:'',currency:'KRW',stock:''}],assets:[]})
export function commercePhotoHeaders(headers:Record<string,string>){return Object.fromEntries(Object.entries(headers).filter(([key])=>key.toLowerCase()!=='content-type'))}
export function commerceDraftProduct(d:CommerceProductDraft):CommerceProduct{
    const retained=d.retained_facts||[],facts=d.specifications.split('\n').map(s=>s.trim()).filter(Boolean).map((value,i)=>({id:'spec-'+(i+1),field:'specification',value,source:d.reference_url.trim()||'seller_catalog:registration'}));for(const f of facts)while(retained.some(r=>r.id===f.id))f.id='edit-'+f.id
    return validatedCommerceProduct({contract:'commerce_product/v1',external_id:d.external_id,name:d.name,brand:d.brand,category:d.category,description:d.description,facts:[...retained,...facts],
        variants:d.variants.map(v=>{const options=[...(v.color.trim()?[{name:'color',value:v.color.trim()}]:[]),...(v.size.trim()?[{name:'size',value:v.size.trim()}]:[]),...(v.other_options||[])],order=v.option_order||options.map(o=>o.name);options.sort((a,b)=>{const rank=(k:string)=>order.includes(k)?order.indexOf(k):order.length;return rank(a.name)-rank(b.name)});return{id:v.id,sku:v.sku,options,price:v.price.trim()||null,currency:v.price.trim()?v.currency:null,stock:v.stock.trim()===''?null:Number(v.stock),...(v.source_inventory?{source_inventory:v.source_inventory}:{})}}),assets:d.assets})
}
export function commerceProductDraft(p:CommerceProduct):CommerceProductDraft{
    return{external_id:p.external_id,name:p.name,brand:p.brand,category:p.category,description:p.description,reference_url:p.facts.find(f=>f.field==='reference_url')?.value||(p.facts[0]?.source?.startsWith('http')?p.facts[0].source:''),retained_facts:p.facts.filter(f=>f.field!=='specification'),
        specifications:p.facts.filter(f=>f.field==='specification').map(f=>f.value).join('\n'),variants:p.variants.map(v=>({id:v.id,sku:v.sku,color:v.options.find(o=>o.name==='color')?.value||'',size:v.options.find(o=>o.name==='size')?.value||'',price:v.price||'',currency:v.currency||'KRW',stock:v.stock==null?'':String(v.stock),other_options:v.options.filter(o=>!['color','size'].includes(o.name)),option_order:v.options.map(o=>o.name),...(v.source_inventory?{source_inventory:v.source_inventory}:{})})),assets:p.assets}
}
export function sourcePhotoForVariant(photo:any,variantId:string):CommercePhoto{
    return{id:photo.id,url:photo.url,sha256:photo.sha256,mime_type:photo.mime_type,variant_ids:[variantId],role:'front'}
}

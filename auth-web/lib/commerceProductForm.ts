import {validatedCommerceProduct,type CommercePhoto,type CommerceProduct} from './commerceCatalog'
export type CommerceVariantDraft={id:string;sku:string;color:string;size:string;price:string;currency:string;stock:string}
export type CommerceProductDraft={external_id:string;name:string;brand:string;category:string;description:string;reference_url:string;specifications:string;variants:CommerceVariantDraft[];assets:CommercePhoto[]}
export const emptyCommerceDraft=():CommerceProductDraft=>({external_id:'',name:'',brand:'',category:'',description:'',reference_url:'',specifications:'',variants:[{id:'option-1',sku:'',color:'',size:'',price:'',currency:'KRW',stock:''}],assets:[]})
export function commercePhotoHeaders(headers:Record<string,string>){return Object.fromEntries(Object.entries(headers).filter(([key])=>key.toLowerCase()!=='content-type'))}
export function commerceDraftProduct(d:CommerceProductDraft):CommerceProduct{
    const facts=d.specifications.split('\n').map(s=>s.trim()).filter(Boolean).map((value,i)=>({id:'spec-'+(i+1),field:'specification',value,source:d.reference_url.trim()||'seller_catalog:registration'}))
    return validatedCommerceProduct({contract:'commerce_product/v1',external_id:d.external_id,name:d.name,brand:d.brand,category:d.category,description:d.description,facts,
        variants:d.variants.map(v=>({id:v.id,sku:v.sku,options:[...(v.color.trim()?[{name:'color',value:v.color.trim()}]:[]),...(v.size.trim()?[{name:'size',value:v.size.trim()}]:[])],price:v.price.trim()||null,currency:v.price.trim()?v.currency:null,stock:v.stock.trim()===''?null:Number(v.stock)})),assets:d.assets})
}
export function commerceProductDraft(p:CommerceProduct):CommerceProductDraft{
    return{external_id:p.external_id,name:p.name,brand:p.brand,category:p.category,description:p.description,reference_url:p.facts[0]?.source?.startsWith('http')?p.facts[0].source:'',
        specifications:p.facts.filter(f=>f.field==='specification').map(f=>f.value).join('\n'),variants:p.variants.map(v=>({id:v.id,sku:v.sku,color:v.options.find(o=>o.name==='color')?.value||'',size:v.options.find(o=>o.name==='size')?.value||'',price:v.price||'',currency:v.currency||'KRW',stock:v.stock==null?'':String(v.stock)})),assets:p.assets}
}
export function sourcePhotoForVariant(photo:any,variantId:string):CommercePhoto{
    return{id:photo.id,url:photo.url,sha256:photo.sha256,mime_type:photo.mime_type,variant_ids:[variantId],role:'front'}
}

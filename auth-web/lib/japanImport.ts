import {z} from 'zod'
import {commercePublicUrl,validatedCommerceProduct} from './commerceCatalog'
import {classifyCommerceProduct} from './commerceCategoryClassifier'
import {emptyDomesticListing,validatedDomesticListing} from './domesticMarketCatalog'
import type {ExcelProductItem} from './commerceExcel'
import {japanCategory,japanRules,japanExclusion,japanPrice} from './japanCategory'

const entry=z.object({
    asin:z.string().regex(/^[A-Z0-9]{10}$/),title:z.string().trim().min(1).max(500),image:z.string().max(2048),
    brand:z.string().max(160),yen:z.number().int().positive(),rating:z.number().min(0).max(5),reviews:z.number().int().nonnegative(),
    ko:z.string().trim().min(1).max(100),stock:z.number().int().min(1).max(99999999),description:z.string().trim().max(1500),model:z.string().trim().max(50)
})
const batch=z.object({
    rows:z.array(entry).min(1).max(100),confirmed:z.literal(true),rights:z.literal(true),
    profile:z.object({manufacturer:z.string(),origin:z.string(),as_phone:z.string(),as_description:z.string(),
        category_id:z.string(),shipping:z.record(z.string(),z.string()),purchase_tax:z.enum(['INCLUDED','EXCLUDED','NOT_APPLICABLE']),
        notice_type:z.enum(['ETC','WEAR'])})
})
export function japanImport(b:any){
    const {node,url}=japanCategory(b.url),rules=japanRules(b.rules),result=batch.safeParse(b)
    if(!result.success)throw Error('한 번에 1~100개를 선택하고 한국어 상품명, 실제 판매 수량, 관부가세와 판매 조건을 확인하세요.')
    const {rows,profile}=result.data
    if(new Set(rows.map(x=>x.asin)).size!==rows.length)throw Error('중복 ASIN을 제외하세요.')
    const items:ExcelProductItem[]=rows.map((x,i)=>{
        const reason=japanExclusion(x,rules)
        if(reason)throw Error('선택한 상품 확인 필요 · '+x.asin+' · '+reason)
        const image=commercePublicUrl(x.image),external_id='amazon-jp-'+x.asin,{price}=japanPrice(x.yen,rules)
        const facts={reference_url:'https://www.amazon.co.jp/dp/'+x.asin,source_category_url:url,source_title:x.title,source_cost_jpy:String(x.yen),
            source_jp_shipping:String(rules.shipping),source_jp_fee:String(rules.fee),source_jp_margin:String(rules.margin),source_jp_profit:String(rules.minProfit),
            source_krw_per_jpy:String(rules.fx),source_jp_review:'confirmed',source_options_status:'complete',source_detail_theme:'forest',...(x.model?{model:x.model}:{})}
        const product=validatedCommerceProduct({contract:'commerce_product/v1',external_id,name:x.ko,brand:x.brand,category:'',
            description:x.description||[x.ko,x.brand&&'브랜드 · '+x.brand,x.model&&'모델 · '+x.model,'일본 해외구매대행 상품',profile.origin&&'원산지 · '+profile.origin].filter(Boolean).join('\n'),
            facts:Object.entries(facts).map(([field,value])=>({id:'jp-'+field,field,value,source:'seller_confirmed'})),
            variants:[{id:x.asin,sku:x.asin,options:[],price:String(price),currency:'KRW',stock:x.stock}],assets:[]})
        const fields=profile.notice_type==='ETC'?{itemName:x.ko.length<=50?x.ko:'',modelName:x.model,manufacturer:profile.manufacturer,customerServicePhoneNumber:profile.as_phone}:
            {material:'',color:'',size:'',manufacturer:profile.manufacturer,caution:'',packDateText:'',warrantyPolicy:'',afterServiceDirector:profile.as_phone}
        const config=validatedDomesticListing({...emptyDomesticListing('naver',x.ko),...profile,
            notices:Object.entries(fields).map(([name,value])=>({name,value})),certification_required:false,sale_policy_confirmed:true})
        return {external_id,product,photos:[{ref:x.asin,url:image,sha256:null,role:'product_overview',variant_ids:[x.asin]}],
            markets:[{market:'naver',config,account_id:null}],errors:[],warnings:[],source_rows:[{sheet:'Amazon JP',row:i+1}],classification:classifyCommerceProduct(product)}
    })
    return{items,node}
}

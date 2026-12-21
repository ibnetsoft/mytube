import type {CommerceProduct} from './commerceCatalog'
export type InventoryRow={variant_id:string;sku:string;remote_id:string;price:number;stock:number;on_sale:boolean;usable?:boolean}
export type InventorySnapshot={market:'naver'|'coupang';external_id:string;status:string;kind:'single'|'combination'|'items';base_price:number;rows:InventoryRow[]}
export type InventoryDesired={variant_id:string;sku:string;price:number;stock:number}
export type InventoryAction={id:string;kind:'price'|'stock'|'option_batch'|'resume';remote_id:string;before:any;after:any;body?:any}
export function inventoryId(v:any){if(typeof v==='number'&&!Number.isSafeInteger(v))throw Error('마켓 식별 번호가 안전한 정수 범위를 벗어났습니다.');const s=String(v??'');if(!/^\d{1,16}$/.test(s)||BigInt(s)>BigInt(Number.MAX_SAFE_INTEGER))throw Error('마켓 상품·옵션 번호를 확인하세요.');return s}
export function inventoryInt(v:any,max=999999990){if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0||v>max)throw Error('마켓 가격·재고 응답을 확인하세요.');return v}
export function naverInventory(raw:any,external:string,product:CommerceProduct):InventorySnapshot{
    const p=raw.originProduct||raw;if(p.detailAttribute?.sellerCodeInfo?.sellerManagementCode!==product.external_id)throw Error('마켓 상품 관리번호가 원장과 다릅니다.')
    if(raw.originProductNo!==undefined&&inventoryId(raw.originProductNo)!==external)throw Error('원상품 번호가 다릅니다.')
    const info=p.detailAttribute?.optionInfo||{},base=inventoryInt(p.salePrice),options=info.optionCombinations||[]
    if(info.useStockManagement===false)throw Error('마켓에서 재고 관리를 사용하도록 먼저 설정하세요.')
    if(info.optionStandards?.length||info.optionSimple?.length||!Array.isArray(options))throw Error('현재 동기화는 단일·조합형 옵션 상품을 지원합니다.')
    const rows:InventoryRow[]=options.length?options.map((o:any)=>{
        const matches=product.variants.filter(v=>v.sku===o.sellerManagerCode);if(matches.length!==1)throw Error('마켓 SKU가 원장에 없거나 중복됩니다.')
        const v=matches[0];if(v.options.some((x,i)=>o['optionName'+(i+1)]!==x.value))throw Error('마켓 옵션값이 원장과 다릅니다.')
        if(typeof o.price!=='number'||!Number.isSafeInteger(o.price))throw Error('옵션 가격 응답을 확인하세요.')
        return{variant_id:v.id,sku:v.sku,remote_id:inventoryId(o.id),price:inventoryInt(base+o.price),stock:inventoryInt(o.stockQuantity,99999999),on_sale:o.usable!==false&&p.statusType==='SALE',usable:o.usable!==false}
    }):product.variants.length===1&&!product.variants[0].options.length?[{variant_id:product.variants[0].id,sku:product.variants[0].sku,remote_id:external,price:base,stock:inventoryInt(p.stockQuantity,99999999),on_sale:p.statusType==='SALE'}]:[]
    if(rows.length!==product.variants.length||new Set(rows.map(r=>r.variant_id)).size!==rows.length||new Set(rows.map(r=>r.remote_id)).size!==rows.length)throw Error('SKU 추가·삭제 또는 중복은 판매글 설정에서 먼저 확인하세요.')
    return{market:'naver',external_id:external,status:String(p.statusType),kind:options.length?'combination':'single',base_price:base,rows:rows.sort((a,b)=>a.sku.localeCompare(b.sku))}
}
export function inventoryActions(remote:InventorySnapshot,desired:InventoryDesired[],fields:Record<string,{price:boolean;stock:boolean}>){
    const actions:InventoryAction[]=[],targets=remote.rows.map(r=>{const d=desired.find(d=>d.variant_id===r.variant_id);if(!d||d.sku!==r.sku)throw Error('동기화 SKU 연결을 확인하세요.');return{...r,price:fields[r.variant_id]?.price?d.price:r.price,stock:fields[r.variant_id]?.stock?d.stock:r.stock}})
    if(remote.kind==='combination'){
        const changed=targets.some((r,i)=>r.price!==remote.rows[i].price||r.stock!==remote.rows[i].stock)
        if(changed){const base=Math.min(...targets.map(r=>r.price)),optionCombinations=targets.map(r=>({id:Number(r.remote_id),stockQuantity:r.stock,price:r.price-base,usable:r.usable!==false}));actions.push({id:'options',kind:'option_batch',remote_id:remote.external_id,before:remote.rows.map(r=>({remote_id:r.remote_id,price:r.price,stock:r.stock})),after:targets.map(r=>({remote_id:r.remote_id,price:r.price,stock:r.stock})),body:{productSalePrice:{salePrice:base},optionInfo:{optionCombinations,useStockManagement:true}}})}
    }else for(const r of targets){const old=remote.rows.find(v=>v.remote_id===r.remote_id)!;if(r.price!==old.price)actions.push({id:r.remote_id+':price',kind:'price',remote_id:r.remote_id,before:old.price,after:r.price});if(r.stock!==old.stock)actions.push({id:r.remote_id+':stock',kind:'stock',remote_id:r.remote_id,before:old.stock,after:r.stock})}
    // Naver's natural OUTOFSTOCK may resume after restock. Explicit seller suspension is retained.
    if(remote.market==='naver'&&remote.status==='OUTOFSTOCK'&&targets.some(r=>r.stock>0&&fields[r.variant_id]?.stock))actions.push({id:'restock',kind:'resume',remote_id:remote.external_id,before:'OUTOFSTOCK',after:'SALE'})
    return actions
}
export function actionValue(snapshot:InventorySnapshot,a:InventoryAction){if(a.kind==='resume')return snapshot.status;if(a.kind==='option_batch')return snapshot.rows.map(r=>({remote_id:r.remote_id,price:r.price,stock:r.stock}));const r=snapshot.rows.find(r=>r.remote_id===a.remote_id);if(!r)throw Error('마켓 옵션 ID가 변경됐습니다.');return a.kind==='price'?r.price:r.stock}

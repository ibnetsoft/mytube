// Public product state is source data. Parse JSON only; never evaluate a script.
export function uniqloProduct(scripts: string[], url: string) {
    const parsed=new URL(url),match=/^\/kr\/ko\/products\/(E\d+-\d+)\/(\d+)\/?$/.exec(parsed.pathname)
    if(!['store-kr.uniqlo.com','www.uniqlo.com','uniqlo.com'].includes(parsed.hostname)||!match)return null
    const [,id,group]=match,key=`${id}-${group}`,fail='선택한 상품·색상 옵션의 공개 상세 데이터를 확인하지 못했습니다.'
    let state:any=null
    for(const body of scripts.slice(0,32)) {
        const prefix=/(?:^|\n)\s*window\.__PRELOADED_STATE__\s*=\s*/.exec(body)
        if(!prefix||body.length>1500000)continue
        try{const candidate=JSON.parse(body.slice(prefix.index+prefix[0].length).trim().replace(/;$/,'').trim());if(candidate&&typeof candidate==='object'&&!Array.isArray(candidate)){state=candidate;break}}catch{/* Not plain JSON */}
    }
    if(!state)throw Error(fail)
    const p=state.entity?.pdpEntity?.[key]?.product||{}
    if(state.pdp?.product!==key||p.productId!==id||String(p.priceGroup)!==group)throw Error(fail)
    const choice=state.selection?.[id]||{}
    for(const key of ['colorDisplayCode','sizeDisplayCode'])if(parsed.searchParams.getAll(key).length>1)throw Error(fail)
    const colorCode=parsed.searchParams.get('colorDisplayCode')??choice.colorDisplayCode,sizeCode=parsed.searchParams.get('sizeDisplayCode')??choice.sizeDisplayCode
    if(!colorCode||choice.colorDisplayCode!==colorCode||(sizeCode&&choice.sizeDisplayCode!==sizeCode))throw Error(fail)
    const color=p.colors?.find((c:any)=>c.displayCode===colorCode),size=p.sizes?.find((s:any)=>s.displayCode===sizeCode),main=p.images?.main?.[colorCode]
    if(!color||!main?.image||(sizeCode&&!size))throw Error(fail)
    const images=[main.image,...(p.images?.sub||[]).filter((s:any)=>s.colorCode===colorCode&&s.image).map((s:any)=>s.image)].slice(0,8)
    const categories=[p.genderCategory||'',...Object.values(p.breadcrumbs||{}).map((v:any)=>v?.locale||v?.name||'')]
    return {product:{name:p.name,description:p.longDescription,brand:'UNIQLO',model:id,sku:p.l1Ids?.[0]||'',category:categories,material:p.composition,
        color:`${colorCode} ${color.name||''}`,size:size?.name||null,image:images,
        additionalProperty:[['designDetail','디자인'],['washingInformation','세탁 방법']].map(([field,label])=>({name:label,value:p[field]}))},
        source:`public_state:uniqlo.pdpEntity.${key}`,selected_options:{color_code:colorCode,color_name:color.name,size_code:sizeCode,size_name:size?.name||null},
        shared_detail_images:(p.images?.sub||[]).filter((s:any)=>!s.colorCode&&s.image).map((s:any)=>s.image)}
}

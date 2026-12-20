"""Read public, source-bound product state as JSON. Never execute page scripts."""
import json
import re
from urllib.parse import urlsplit, parse_qs


def uniqlo_product(script_texts, url):
    parsed=urlsplit(url)
    match=re.fullmatch(r'/kr/ko/products/(E\d+-\d+)/(\d+)/?',parsed.path)
    if parsed.hostname not in ('store-kr.uniqlo.com','www.uniqlo.com','uniqlo.com') or not match:
        return None
    product_id,group=match.groups();key=product_id+'-'+group
    fail='선택한 상품·색상 옵션의 공개 상세 데이터를 확인하지 못했습니다.'
    state=None
    for body in list(script_texts)[:32]:
        prefix=re.search(r'(?:^|\n)\s*window\.__PRELOADED_STATE__\s*=\s*',body)
        if not prefix or len(body)>1500000:continue
        try:
            candidate=json.loads(body[prefix.end():].strip().removesuffix(';').strip())
            if isinstance(candidate,dict):state=candidate;break
        except (ValueError,RecursionError):continue
    if state is None:raise ValueError(fail)
    row=((state.get('entity') or {}).get('pdpEntity') or {}).get(key) or {}
    p=row.get('product') or {}
    if (state.get('pdp') or {}).get('product')!=key or p.get('productId')!=product_id or str(p.get('priceGroup'))!=group:
        raise ValueError(fail)
    choice=(state.get('selection') or {}).get(product_id) or {};query=parse_qs(parsed.query)
    if any(len(query.get(k,[]))>1 for k in ('colorDisplayCode','sizeDisplayCode')):raise ValueError(fail)
    color_code=query.get('colorDisplayCode',[choice.get('colorDisplayCode')])[0]
    size_code=query.get('sizeDisplayCode',[choice.get('sizeDisplayCode')])[0]
    if not color_code or choice.get('colorDisplayCode')!=color_code or size_code and choice.get('sizeDisplayCode')!=size_code:raise ValueError(fail)
    color=next((c for c in p.get('colors',[]) if c.get('displayCode')==color_code),None)
    size=next((s for s in p.get('sizes',[]) if s.get('displayCode')==size_code),None)
    main=((p.get('images') or {}).get('main') or {}).get(color_code) or {}
    if not color or not main.get('image') or size_code and not size:raise ValueError(fail)
    images=[main['image'],*[s['image'] for s in (p.get('images') or {}).get('sub',[]) if s.get('colorCode')==color_code and s.get('image')]][:8]
    categories=[p.get('genderCategory',''),*[v.get('locale') or v.get('name','') for v in (p.get('breadcrumbs') or {}).values() if isinstance(v,dict)]]
    product={'name':p.get('name'),'description':p.get('longDescription'),'brand':'UNIQLO','model':product_id,
        'sku':(p.get('l1Ids') or [''])[0],'category':categories,'material':p.get('composition'),
        'color':str(color_code)+' '+str(color.get('name','')),'size':size.get('name') if size else None,'image':images,
        'additionalProperty':[{'name':label,'value':p.get(field)} for field,label in [('designDetail','디자인'),('washingInformation','세탁 방법')]]}
    # Prices, stock and model height are intentionally not inferred for this variant.
    return {'product':product,'source':'public_state:uniqlo.pdpEntity.'+key,
        'selected_options':{'color_code':color_code,'color_name':color.get('name'),'size_code':size_code,'size_name':size.get('name') if size else None},
        'shared_detail_images':[s['image'] for s in (p.get('images') or {}).get('sub',[]) if not s.get('colorCode') and s.get('image')]}

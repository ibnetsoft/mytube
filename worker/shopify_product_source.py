"""Read only Shopify's documented anonymous Ajax product endpoint."""
import json,re
from urllib.parse import urlsplit,urlunsplit

def fetch_shopify_page(url):
    from worker.public_product_source import public_url,fetch_product_json
    u=urlsplit(public_url(url));m=re.fullmatch(r'(.*\/products\/)([^/]+)\/?',u.path)
    if not m or m[2].endswith('.js'):return None
    api=urlunsplit((u.scheme,u.netloc,m[1]+m[2]+'.js','',''))
    try:
        f=fetch_product_json(api);p=json.loads(f['raw'])
    except (ValueError,OSError):return None
    if not isinstance(p,dict) or p.get('handle')!=m[2] or not p.get('id') or not isinstance(p.get('variants'),list) or not p.get('title'):return None
    videos=[]
    for media in p.get('media',[]):
        if media.get('media_type')!='video':continue
        sources=sorted((s for s in media.get('sources',[]) if s.get('format')=='mp4'),key=lambda s:abs((s.get('height') or 720)-720))
        if sources:videos.append({'@type':'VideoObject','contentUrl':sources[0]['url']})
    for media in p.get('media',[]):
        if media.get('media_type')=='external_video':
            value=str(media.get('external_id',''))
            if media.get('host')=='youtube' and re.fullmatch('[A-Za-z0-9_-]{5,40}',value):videos.append({'@type':'VideoObject','embedUrl':'https://www.youtube.com/watch?v='+value})
            if media.get('host')=='vimeo' and re.fullmatch('\d{5,20}',value):videos.append({'@type':'VideoObject','embedUrl':'https://vimeo.com/'+value})
    product={'@type':'Product','name':p['title'],'brand':p.get('vendor',''),'description':p.get('description',''),'image':p.get('images',[]),'video':videos}
    html='<main><script type="application/ld+json">'+json.dumps(product,ensure_ascii=False).replace('<','\\u003c')+'</script></main>'
    return{**f,'html':html,'source':{**f['source'],'requested_url':url,'final_url':url,'content_type':'application/json','acquisition':'shopify_public_product_api'}}

"""Source-bound, credited media. Unknown rights never become a silent slide fallback."""
import hashlib,json,re
from pathlib import Path
from urllib.parse import urljoin,urlsplit,urlencode
from bs4 import BeautifulSoup
from worker.public_product_source import fetch_product_page,fetch_product_video,fetch_product_image,fetch_product_json,ProductSourceError
from worker.foreign_shorts_source import SourceError,digest
from worker.political_news_plan import fingerprint
from worker.news_public_archive import archive_candidates,commons_candidates,download_preview,discover_subject_pages

POLICY='https://www.nasa.gov/nasa-brand-center/images-and-media/'
ASSET_HOSTS={'assets.science.nasa.gov','images-assets.nasa.gov','science.nasa.gov','www.nasa.gov'}

def nasa_page(url):return urlsplit(url).scheme=='https' and urlsplit(url).hostname in {'science.nasa.gov','www.nasa.gov'}

def nasa_candidates(html,url,source_id):
    if not nasa_page(url):return []
    soup=BeautifulSoup(html,'html.parser');article=soup.select_one('article')
    if not article:return []
    result=[]
    for node in article.select('video,figure img'):
        module=node.find_parent(class_='hds-module')
        if not module:continue
        description=module.get_text(' ',strip=True)
        if re.search(r'Music credit|Getty|Reuters|Associated Press|©|copyright',description,re.I):continue
        credit=re.search(r'(?:Credit:\s*)?(NASA(?:/[^\n]{1,160})?)$',description)
        if not credit:continue
        if node.name=='video':
            urls=[v.get('href','') for v in module.select('a[href]') if '.mp4' in v.get('href','')]
            urls=sorted(set(urls),key=lambda u:(not bool(re.search('1080|1920',u)),len(u)))
            if not urls:urls=[v.get('src','') for v in node.select('source[src]')]
            kind='video';label=node.get('title','')
        else:
            if int(node.get('width') or 0)<1000:continue
            parent=node.find_parent('a');u=parent.get('href','') if parent else node.get('src','')
            urls=[u];kind='image';label=node.get('alt','')
        if not urls:continue
        media=urljoin(url,urls[0])
        if urlsplit(media).hostname not in ASSET_HOSTS or urlsplit(media).scheme!='https':continue
        result.append({'url':media,'page_url':url,'source_id':source_id,'kind':kind,'description':(label+' '+description)[-2000:],'credit':credit.group(1),'license':'NASA-media-guidelines','policy_url':POLICY,'page_sha256':hashlib.sha256(html.encode()).hexdigest(),'depiction':'scientific_visualization'})
    return result

def collect_media(sources,settings,directory,check=lambda:None):
    directory=Path(directory);home=directory/'media';home.mkdir(exist_ok=True)
    cache=home/'catalog-v2.json';binding=fingerprint({'sources':sources,'references':settings.get('media_source_urls',[])})
    if cache.exists():
        old=json.loads(cache.read_text(encoding='utf-8'))
        if old['binding']!=binding or any(digest(a['file'])!=a['sha256'] for a in old['assets']):raise SourceError('자료화면 원본·출처 연결이 변경됐습니다.')
        return old['assets']
    candidates=[];notes=[];pages=[]
    for i,s in enumerate(sources):
        if not nasa_page(s['url']):continue
        raw=directory/f'source-{i+1}.html'
        html=raw.read_text(encoding='utf-8') if raw.exists() else fetch_product_page(s['url'])['html']
        candidates+=nasa_candidates(html,s['url'],s['id'])
        soup=BeautifulSoup(html,'html.parser')
        for a in soup.select('article a[href]'):
            u=urljoin(s['url'],a['href'])
            if nasa_page(u) and '/mission/' in u:pages.append((u,s['id']))
    discovered=[u for s in sources for u in s.get('research_media_urls',[])]
    pages=[(u,sources[0]['id']) for u in list(dict.fromkeys(settings.get('media_source_urls',[])+discovered))[:5]]+pages[:2]
    if settings.get('edit_profile') in ('subject_news_v1','explainer_news_v1') and not settings.get('media_source_urls'):
        try:pages=[(u,sources[0]['id']) for u in discover_subject_pages(sources[0]['title'])]+pages
        except ProductSourceError:notes.append('보도 대상의 공식 촬영 자료 검색을 확인하지 못했습니다. 직접 참고 URL을 입력할 수 있습니다.')
    if settings.get('edit_profile') not in ('subject_news_v1','explainer_news_v1') and not settings.get('media_source_urls') and any('국회' in s.get('title','')+' '+s.get('text','') for s in sources):
        # A small, item-licensed contextual library, not footage of today's vote.
        pages=[(u,sources[0]['id']) for u in [
            'https://nanuri.ktv.go.kr/content/detail.do?cntntsId=2056335',
            'https://nanuri.ktv.go.kr/content/detail.do?cntntsId=2102228',
            'https://commons.wikimedia.org/wiki/File:Seoul-National.Assembly-01.jpg',
            'https://commons.wikimedia.org/wiki/File:Seoul-National.Assembly-02.jpg']]+pages
    # Discover the publisher's own downloadable media pages before asking for hints.
    # A search hit is a candidate page, never a rights/relevance approval.
    if not settings.get('media_source_urls'):
        for s in sources:
            if not nasa_page(s['url']):continue
            acronyms=re.findall(r'\b[A-Z][A-Z0-9-]{2,10}\b',s['title'])
            term=next((t for t in acronyms if t not in {'NASA','ESA','NEWS','SCIENCE'}),None)
            if not term:continue
            try:
                r=fetch_product_json('https://science.nasa.gov/wp-json/wp/v2/search?'+urlencode({'search':term,'per_page':12}))
                (home/'publisher-search.json').write_bytes(r['raw']);hits=json.loads(r['raw'])
                words=set(re.findall(r'[a-z]{3,}',s['title'].lower()))
                hits=sorted([h for h in hits if nasa_page(h.get('url','')) and '/svs/' in h['url'] and '/galleries/' not in h['url']],key=lambda h:-len(words&set(re.findall(r'[a-z]{3,}',h.get('title','').lower()))))
                pages=[(h['url'],s['id']) for h in hits[:4]]+pages
            except (ProductSourceError,ValueError,TypeError):notes.append('공식 자료화면 검색을 확인하지 못했습니다. 참고 URL을 추가할 수 있습니다.')
    for i,(url,source_id) in enumerate(list(dict.fromkeys(pages))[:7]):
        check()
        if urlsplit(url).hostname=='commons.wikimedia.org':
            candidates+=commons_candidates(url,source_id);continue
        if urlsplit(url).hostname=='www.dvidshub.net':
            from worker.news_dvids import candidates as dvids_candidates
            r=fetch_product_page(url);(home/f'page-{i+1}.html').write_bytes(r['raw']);candidates+=dvids_candidates(r['html'],r['source']['final_url'],source_id);continue
        if urlsplit(url).hostname=='nanuri.ktv.go.kr':
            r=fetch_product_page(url);(home/f'page-{i+1}.html').write_bytes(r['raw']);candidates+=archive_candidates(r['html'],r['source']['final_url'],source_id);continue
        if not nasa_page(url):notes.append('현재 자동 권리 확인 공급자가 지원하지 않는 참고 페이지: '+url);continue
        try:
            r=fetch_product_page(url);(home/f'page-{i+1}.html').write_bytes(r['raw']);candidates+=nasa_candidates(r['html'],r['source']['final_url'],source_id)
        except ProductSourceError:notes.append('참고 자료 접근 실패: '+url)
    # Official library metadata supplies date, photographer and original image URLs.
    if any(nasa_page(s['url']) for s in sources):
        tokens=re.findall(r'\b[A-Z][A-Z0-9-]{2,10}\b',' '.join(s['title'] for s in sources))
        token=next((t for t in tokens if t not in {'NASA','ESA','NEWS','SCIENCE'}),None)
        if token:
            try:
                url='https://images-api.nasa.gov/search?'+urlencode({'q':token+' spacecraft','media_type':'image','page_size':8})
                r=fetch_product_json(url);(home/'library.json').write_bytes(r['raw']);v=json.loads(r['raw'])
                for item in v.get('collection',{}).get('items',[]):
                    d=item.get('data',[{}])[0];credit=d.get('photographer','')
                    if not credit.startswith('NASA') or re.search('briefing|press conference|logo',d.get('title',''),re.I):continue
                    links=[l for l in item.get('links',[]) if l.get('render')=='image' and l.get('width',0)>=1000]
                    if not links:continue
                    u=min(links,key=lambda l:abs(l.get('width',0)-1920))['href']
                    if urlsplit(u).hostname!='images-assets.nasa.gov':continue
                    candidates.append({'url':u,'page_url':url,'source_id':sources[0]['id'],'kind':'image','description':d.get('title','')+' '+d.get('description',''),'credit':credit,'license':'NASA-media-guidelines','policy_url':POLICY,'page_sha256':r['source']['sha256'],'depiction':'archive_photo','date':d.get('date_created','')[:10]})
            except (ProductSourceError,ValueError):notes.append('NASA 사진 라이브러리 확인 실패')
    policies={}
    for c in candidates:
        if c['policy_url'] not in policies:
            r=fetch_product_page(c['policy_url']);(home/('policy-'+str(len(policies))+'.html')).write_bytes(r['raw']);policies[c['policy_url']]=r['source']['sha256']
    assets=[];seen=set()
    for c in candidates:
        check()
        identity=c['url']
        if identity in seen:continue
        seen.add(identity)
        if len(assets)>=20:break
        try:
            if c.get('acquisition')=='public_preview_no_login':
                from worker.foreign_shorts_worker import ffmpeg_path
                temporary=home/(hashlib.sha256(str(identity).encode()).hexdigest()[:16]+'.mp4')
                r=download_preview(c,temporary,ffmpeg_path(),check);r['raw']=temporary.read_bytes()
            elif c.get('acquisition')=='public_dvids_player':
                from worker.news_dvids import download
                r=download(c)
            else:r=fetch_product_video(c['url'],max_bytes=128*1024**2) if c['kind']=='video' else fetch_product_image(c['url'])
            key=r['source']['sha256'][:16]
            if any(a['id']==key for a in assets):continue
            path=home/(key+('.mp4' if c['kind']=='video' else '.jpg'));path.write_bytes(r['raw'])
            assets.append({**c,'id':key,'sha256':r['source']['sha256'],'file':str(path.resolve()),'policy_sha256':policies[c['policy_url']],'acquired_at':r['source']['fetched_at']})
        except ProductSourceError:notes.append('용량·접근·실제 미디어 형식 확인 실패: '+c['url'])
    cache.write_text(json.dumps({'binding':binding,'assets':assets,'notes':notes},ensure_ascii=False,indent=2),encoding='utf-8')
    if len(assets)<(1 if settings.get('edit_profile') in ('subject_news_v1','explainer_news_v1') else 4):raise SourceError('관련 사진·영상의 이용 근거가 충분하지 않습니다. 공식 자료화면 참고 URL을 추가하세요. 설명 카드만으로 대체하지 않습니다.')
    return assets

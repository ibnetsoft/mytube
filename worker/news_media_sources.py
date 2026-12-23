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

def collect_media(sources,settings,directory,check=lambda:None,seed_assets=None):
    directory=Path(directory);home=directory/'media';home.mkdir(exist_ok=True)
    cache=home/'catalog-v2.json';base=fingerprint({'sources':sources,'references':settings.get('media_source_urls',[])})
    extra_file=home/'media-extra.json';extra=json.loads(extra_file.read_text(encoding='utf-8')).get('references',[]) if settings.get('automation')=='news_auto_v1' and extra_file.exists() else []
    binding=fingerprint({'base':base,'extra':extra}) if extra else base
    old=None;version='news-auto-media/v3-motion' if settings.get('presentation')=='motion_overlay_v1' else 'news-auto-media/v2'
    if cache.exists():
        old=json.loads(cache.read_text(encoding='utf-8'))
        changed=old['binding']!=binding
        if changed and not (settings.get('automation')=='news_auto_v1' and old.get('base_binding',old['binding'])==base) or any(digest(a['file'])!=a['sha256'] for a in old['assets']):raise SourceError('자료화면 원본·출처 연결이 변경됐습니다.')
        if not changed and (settings.get('automation')!='news_auto_v1' or old.get('reader_version')==version):return old['assets']
    candidates=[];notes=[];pages=[]
    for i,s in enumerate(sources):
        if not nasa_page(s['url']):continue
        raw=directory/(f"source-{s['id']}.html" if settings.get('automation')=='news_auto_v1' else f'source-{i+1}.html')
        html=raw.read_text(encoding='utf-8') if raw.exists() else fetch_product_page(s['url'])['html']
        candidates+=nasa_candidates(html,s['url'],s['id'])
        soup=BeautifulSoup(html,'html.parser')
        for a in soup.select('article a[href]'):
            u=urljoin(s['url'],a['href'])
            if nasa_page(u) and '/mission/' in u:pages.append((u,s['id']))
    discovered=[u for s in sources for u in s.get('research_media_urls',[])]
    pages=[(u,sources[0]['id']) for u in list(dict.fromkeys(extra+settings.get('media_source_urls',[])+discovered))[:10]]+pages[:2]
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
    for i,(url,source_id) in enumerate(list(dict.fromkeys(pages))[:(24 if settings.get('automation')=='news_auto_v1' else 7)]):
        check()
        if urlsplit(url).hostname=='commons.wikimedia.org':
            candidates+=commons_candidates(url,source_id);continue
        if urlsplit(url).hostname=='www.dvidshub.net':
            from worker.news_dvids import candidates as dvids_candidates
            try:r=fetch_product_page(url);(home/f'page-{i+1}.html').write_bytes(r['raw']);candidates+=dvids_candidates(r['html'],r['source']['final_url'],source_id)
            except ProductSourceError:notes.append('공개 DVIDS 후보 페이지 응답을 확인하지 못해 제외했습니다.')
            continue
        if urlsplit(url).hostname=='nanuri.ktv.go.kr':
            try:r=fetch_product_page(url);(home/f'page-{i+1}.html').write_bytes(r['raw']);candidates+=archive_candidates(r['html'],r['source']['final_url'],source_id)
            except ProductSourceError:notes.append('공개 KTV 후보 페이지 응답을 확인하지 못해 제외했습니다.')
            continue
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
    assets=list(old['assets']) if old and settings.get('automation')=='news_auto_v1' else list(seed_assets or []);seen={a['url'] for a in assets}
    if any(a.get('authorship') or digest(a['file'])!=a['sha256'] for a in assets):raise SourceError('재사용 자료의 실제 파일·원본 연결을 확인하세요.')
    for c in candidates:
        check()
        identity=c['url']
        existing=next((a for a in assets if a['url']==identity),None)
        upgrade=bool(settings.get('presentation')=='motion_overlay_v1' and c.get('acquisition')=='public_preview_no_login' and existing and existing.get('max_preview_seconds',90)<270)
        if identity in seen and not upgrade:continue
        seen.add(identity)
        if len(assets)>=20:break
        prior=next((a for a in (old or {}).get('assets',[]) if a['url']==identity and a['license']==c['license'] and a['page_url']==c['page_url']),None)
        if prior and not upgrade:assets.append(prior);continue
        try:
            if c.get('acquisition')=='public_preview_no_login':
                if settings.get('automation')=='news_auto_v1':c['max_preview_seconds']=270 if settings.get('presentation')=='motion_overlay_v1' else 90
                from worker.foreign_shorts_worker import ffmpeg_path
                temporary=home/(hashlib.sha256(str(identity).encode()).hexdigest()[:16]+'.mp4')
                r=download_preview(c,temporary,ffmpeg_path(),check);r['raw']=temporary.read_bytes()
            elif c.get('acquisition')=='public_dvids_photo':r=fetch_product_image(c['url'])
            elif c.get('acquisition')=='public_dvids_player':
                from worker.news_dvids import download
                r=download(c)
            else:r=fetch_product_video(c['url'],max_bytes=128*1024**2) if c['kind']=='video' else fetch_product_image(c['url'])
            key=r['source']['sha256'][:16]
            if upgrade:assets=[a for a in assets if a['url']!=identity]
            if any(a['id']==key for a in assets):continue
            path=home/(key+('.mp4' if c['kind']=='video' else '.jpg'));path.write_bytes(r['raw'])
            assets.append({**c,'id':key,'sha256':r['source']['sha256'],'file':str(path.resolve()),'policy_sha256':policies[c['policy_url']],'acquired_at':r['source']['fetched_at']})
        except ProductSourceError:notes.append('용량·접근·실제 미디어 형식 확인 실패: '+c['url'])
    if old:(home/('catalog-history-'+fingerprint(old)[:16]+'.json')).write_text(json.dumps(old,ensure_ascii=False,indent=2),encoding='utf-8')
    cache.write_text(json.dumps({'binding':binding,'base_binding':base,'reader_version':version,'assets':assets,'notes':notes},ensure_ascii=False,indent=2),encoding='utf-8')
    if len(assets)<(1 if settings.get('edit_profile') in ('subject_news_v1','explainer_news_v1') else 4):raise SourceError('관련 사진·영상의 이용 근거가 충분하지 않습니다. 공식 자료화면 참고 URL을 추가하세요. 설명 카드만으로 대체하지 않습니다.')
    return assets

def collect_automatic_media(job,sources,directory,runner,run,feedback=None):
    """Resolve footage gaps before spending time on a script that cannot be illustrated."""
    home=Path(directory)/'media';home.mkdir(exist_ok=True);extra_file=home/'media-extra.json';history=[]
    # Explicitly cover both the named subject and its baseline; do not over-filter search terms.
    old=json.loads(extra_file.read_text(encoding='utf-8')) if extra_file.exists() else {'references':[]}
    if not old.get('search_queries'):
        queries=runner._stage('news-media-queries-'+job.row['id'],'video_toon_foreign_news_media_queries',{'article_titles':[s['title'] for s in sources],'primary_body':sources[0]['text'][:3000],'context_leads':[s['text'][:1500] for s in sources[1:]]},
            'Return {queries:[string]}: 2-4 concise English named-subject/class search terms for finding relevant public documentary videos. Extract actual vessel/person/equipment names and their English transliterations from these sources, not generic city/military terms. Prioritize the current subject/class and then the baseline counterpart. No URLs or invented facts. Do not include strict quoted credit/licence phrases in the query; the reader validates them separately.')
        if not isinstance(queries.get('queries'),list):raise SourceError('실제 대상 자료 검색어를 확인하세요.')
        old.update(search_queries=[q for q in queries['queries'][:4] if isinstance(q,str) and 2<=len(q)<=100])
        extra_file.write_text(json.dumps(old,ensure_ascii=False,indent=2),encoding='utf-8')
    for attempt in range(3):
        try:assets=collect_media(sources,job.row['settings'],directory,job.check,seed_assets=getattr(job,'motion_seed_assets',None))
        except SourceError as exc:
            if '관련 사진·영상' not in str(exc):raise
            assets=[]
        available=0
        for a in assets:
            if a['kind']!='video' or a.get('coverage')=='ceremony':continue
            _,err=run(['-v','info','-i',a['file'],'-map','0:v:0','-frames:v','1','-f','null','-'])
            m=re.search(rb'Duration:\s*(\d+):(\d+):([\d.]+)',err)
            if m:available+=int(m[1])*3600+int(m[2])*60+float(m[3])
        if available>=job.row['settings']['target_seconds']*.75 and not (feedback and attempt==0):return assets
        if attempt==2:break
        old=json.loads(extra_file.read_text(encoding='utf-8')) if extra_file.exists() else {'references':[]}
        found=runner._stage('news-media-gap-'+job.row['id'],'00_news_explainer_research',{'media_only':True,'search_attempt':attempt,'visual_selection_gap':feedback,'mandatory_queries':old.get('search_queries',[]),'sources':[{'title':s['title'],'url':s['url'],'text':s['text'][:2000]} for s in sources],'already_tried':list(dict.fromkeys(old['references']+[u for s in sources for u in s.get('research_media_urls',[])]+[a['page_url'] for a in assets if a.get('page_url')])),'available_media':[{k:(a[k][:1200] if k=='description' else a[k]) for k in ['id','page_url','description','kind','coverage'] if k in a} for a in assets],'missing_nonceremony_seconds':max(0,job.row['settings']['target_seconds']*.75-available)},
            'Find FIVE NEW supported item-level media URLs using live web search and opening the pages. Return {media_urls:[string]}. This is a media gap repair, not article research. '
            'Need actual subject/class underway, development/test or equipment details, plus useful baseline/external comparison footage. Avoid all already_tried URLs and ceremony-only reels. '
            'For motion_overlay_v1, prioritize VIDEO of each named current/sister class, the exact foreign comparison ship, and the actual equipment. A still photo cannot fill the required moving-background duration. Include whole-side ship shots for a truthful published-length annotation. Official ship virtual tours may supply useful equipment B-roll: the independent reader accepts a ranked US Navy creator and an explicit Navy institutional byline with an item PUBLIC DOMAIN badge, not just a repeated credit phrase in the caption. '
            'When visual_selection_gap is supplied, raw duration was NOT enough: resolve the exact missing named subjects/events and scene coverage from the failed edit. Search current/sister class, the named historical baseline, and the named foreign comparison directly, not a generic substitute destroyer. Photographs of the exact ship/equipment can fill a specific explanatory gap. '
            'Run broad searches for EACH mandatory_query, including the historical baseline vessel as well as the new class. Do not add restrictive credit/licence phrases or current-year filters to the queries: these often hide relevant older footage. already_tried excludes individual URLs, NOT every video of that vessel. '
            'Return candidate public item pages; the worker separately checks PUBLIC DOMAIN plus employee U.S. Navy video-by credit and the actual player. A Courtesy heading is not itself disqualifying when the item caption explicitly identifies the Navy employee author and PUBLIC DOMAIN. Unknown authorship is excluded by the reader. KTV item KOGL1, NASA own credited media and Commons explicit CC BY 2.0 also supported. '
            'Find correctly labeled sister or baseline vessels when exact new-vessel underway footage is unavailable; never pretend they are the current vessel. Need enough raw footage to reject bad pans and avoid timecode loops. No YouTube downloads, logos, broadcaster copying, sign-ins, shell, files, messages or weapons instructions.')
        if not isinstance(found.get('media_urls'),list):raise SourceError('추가 영상 취재 URL을 확인하세요.')
        from worker.news_article_sources import article_url
        references=list(old['references'])
        for value in found['media_urls'][:5]:
            try:
                u=article_url(value)
                if u not in references:references.append(u)
            except (SourceError,ValueError,TypeError):continue
        history.append(found);extra_file.write_text(json.dumps({**old,'references':references[:20],'discovery':old.get('discovery',[])+history[-1:]},ensure_ascii=False,indent=2),encoding='utf-8')
    raise SourceError('의식 장면을 반복하지 않고 설명할 실제 항해·장비 자료를 추가 취재에서도 충분히 확보하지 못했습니다.')

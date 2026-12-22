"""Bounded official-source reads. Media is eligible only from an item-scoped KTV license."""
import datetime as dt
import hashlib
import ipaddress
import json
import re
import socket
from pathlib import Path
from urllib.parse import urlsplit, urljoin
import requests
from bs4 import BeautifulSoup
from worker.foreign_shorts_source import SourceError, digest

def official_url(value):
    if not isinstance(value,str) or len(value)>2048 or re.search(r'[\r\n\\]',value):raise SourceError('공식 자료 주소를 확인하세요.')
    u=urlsplit(value);h=(u.hostname or '').lower()
    if u.scheme!='https' or u.username or u.password or u.port or not (h.endswith('.go.kr') or h in ('korea.kr','www.korea.kr')):raise SourceError('정부·국회 HTTPS 공식 자료만 확인합니다.')
    return value.split('#')[0]

def public_host(url):
    # DNS is checked on every request and redirect; only official, public hosts are used.
    for item in socket.getaddrinfo(urlsplit(url).hostname,443,type=socket.SOCK_STREAM):
        if not ipaddress.ip_address(item[4][0]).is_global:raise SourceError('공식 자료의 공개 주소를 확인하세요.')

def fetch(url,limit=2*1024**2,check=lambda:None,media=False):
    url=official_url(url)
    for _ in range(4):
        check();public_host(url)
        with requests.get(url,stream=True,timeout=(10,25),allow_redirects=False,headers={'User-Agent':'AIRStudio-NewsSources/1.0'}) as r:
            if r.status_code in (301,302,303,307,308):url=official_url(urljoin(url,r.headers.get('Location','')));continue
            r.raise_for_status();parts=[];size=0
            content_type=r.headers.get('Content-Type','').lower()
            if not media and not any(t in content_type for t in ('text/html','application/xhtml')):raise SourceError('공식 자료의 읽을 수 있는 본문이 없습니다.')
            if media and not any(t in content_type for t in ('video/','application/octet-stream')):raise SourceError('공공영상의 실제 미디어 파일을 확인하지 못했습니다.')
            for part in r.iter_content(65536):
                check();size+=len(part)
                if size>limit:raise SourceError('자료 파일의 지원 용량을 초과했습니다.')
                parts.append(part)
            return b''.join(parts),url
    raise SourceError('공식 자료의 주소 이동 횟수를 초과했습니다.')

def extract(raw,url):
    soup=BeautifulSoup(raw,'html.parser')
    title=(soup.find('meta',property='og:title') or {}).get('content') or (soup.title.get_text(' ',strip=True) if soup.title else '')
    pub=next((m.get('content') for m in soup.select('meta[property="article:published_time"], meta[name="date"], meta[name="pubdate"]') if m.get('content')),None)
    article=soup.select_one('article, #newsContent, #newsView, .view_cnt, .view_cont, .view_con, .view_content, .board_view, .board-view, main')
    if not article:raise SourceError('공식 자료의 본문 영역을 확인하지 못했습니다. 다른 원문 주소를 추가하세요.')
    for node in article.select('script,style,nav,footer,header,form'):node.decompose()
    text=article.get_text(' ',strip=True)
    if not pub:
        headers=soup.select('.top_view .date, .view_info, .view_head, .article_info, time[datetime]')
        date_text=' '.join(h.get('datetime') or h.get_text(' ',strip=True) for h in headers)+' '+text[:1800]
        date=re.search(r'(20\d\d)[.\-/년]\s*(\d{1,2})[.\-/월]\s*(\d{1,2})',date_text)
        if date:
            try:pub=dt.date(*map(int,date.groups())).isoformat()
            except ValueError:pass
    if not pub:raise SourceError('공식 자료의 작성일을 확인하지 못했습니다. 날짜가 있는 원문을 선택하세요.')
    if len(text)<100:raise SourceError('대본 근거로 사용할 공식 본문이 부족합니다.')
    record={'id':hashlib.sha256(url.encode()).hexdigest()[:16],'url':url,'title':title[:200],'published_at':pub[:10],'retrieved_at':dt.datetime.now(dt.timezone.utc).isoformat(),'text':text[:20000],'page_sha256':hashlib.sha256(raw).hexdigest(),'license':None,'media_url':None}
    # A government/text license does NOT license an embedded broadcaster's video.
    if urlsplit(url).hostname not in ('www.ktv.go.kr','ktv.go.kr'):return record
    # Read only the content's own badge, never the site's generic footer/license guide.
    badges=[]
    for node in article.select('img[alt], a[href]'):
        label=' '.join((node.get('alt',''),node.get('title',''),node.get('href',''),node.get('src',''),node.get_text(' ',strip=True)))
        match=re.search(r'(?:공공누리\s*제?\s*([0-4])\s*유형|koglType([0-4])|(?:new_)?img_opentype0?([1-4]))',label,re.I)
        if match:badges.append(int(next(g for g in match.groups() if g is not None)))
    if not badges or len(set(badges))!=1 or badges[0] not in (0,1):return record
    if re.search(r'상업적\s*이용\s*금지|변경\s*금지|별도\s*(?:승인|허락)|자료\s*(?:제공|출처)\s*[:：]\s*(?:연합|KBS|MBC|SBS|JTBC)',text,re.I):return record
    candidates=[]
    for node in article.select('video[src], video source[src], a[href]'):
        value=urljoin(url,node.get('src') or node.get('href',''))
        if not re.search(r'\.mp4(?:\?|$)',value,re.I):continue
        try:official_url(value)
        except SourceError:continue
        h=urlsplit(value).hostname or ''
        if h=='ktv.go.kr' or h.endswith('.ktv.go.kr'):candidates.append(value)
    if len(set(candidates))==1:
        record.update(license='KOGL-'+str(badges[0]),media_url=candidates[0],license_evidence={'page_sha256':record['page_sha256'],'badge_type':badges[0],'scope':'ktv_article_video','checked_at':record['retrieved_at']})
    return record

def collect(settings,directory,runner,check=lambda:None):
    path=Path(directory)/'sources.json'
    if path.exists():return json.loads(path.read_text(encoding='utf-8'))
    urls=list(settings['source_urls'])
    if not urls:
        found=runner._stage('political-discovery-'+hashlib.sha256(json.dumps(settings,sort_keys=True).encode()).hexdigest()[:16],'00_political_news_research',{'language':settings['language'],'topic':settings['topic'],'as_of':settings['as_of']},
          'Find 2-4 relevant original official sources for this Korean political news topic as of the supplied date. '
          'Use live search, open actual pages, verify their publication dates and relevance. Return {sources:[{url:string,title:string,published_at:string}],quality_notes:[string]}. '
          'URLs must be HTTPS on .go.kr or korea.kr, direct article/briefing/meeting records with readable body text. '
          'Prefer original policy statements, bills and dated briefings. Include KTV articles for relevant public footage where possible. '
          'Do not invent URLs, facts, permission or license claims. Return an empty sources array if evidence cannot be found. No media generation, publishing or repository modifications.')
        urls=[s.get('url') for s in found.get('sources',[]) if isinstance(s,dict)][:4]
    records=[];notes=[]
    for url in dict.fromkeys(urls):
        check()
        try:
            raw,final=fetch(url,check=check);record=extract(raw,final)
            if record['published_at']>settings['as_of']:raise SourceError('기준일 이후에 작성된 자료는 제외했습니다.')
            records.append(record)
        except (SourceError,requests.RequestException,ValueError) as exc:notes.append('공식 자료 한 건 제외: '+(str(exc)[:150] if isinstance(exc,SourceError) else type(exc).__name__))
    if not records:raise SourceError('주제·기준일에 맞는 공식 원문을 확인하지 못했습니다. 날짜와 본문이 있는 정부·국회 자료 주소를 추가해 새 작업으로 시작하세요.')
    result={'sources':records,'quality_notes':notes}
    path.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8');return result

def download_video(source,directory,check=lambda:None):
    if source.get('license') not in ('KOGL-0','KOGL-1') or source.get('license_evidence',{}).get('page_sha256')!=source.get('page_sha256') or not source.get('media_url'):raise SourceError('공공영상의 항목별 이용 근거가 없습니다.')
    # Revalidate the actual item's license and media association just before use.
    raw,url=fetch(source['url'],check=check);current=extract(raw,url)
    if current.get('license')!=source['license'] or current.get('media_url')!=source['media_url']:raise SourceError('공공영상의 이용 조건 또는 파일 연결이 바뀌었습니다.')
    path=Path(directory)/(source['id']+'.mp4')
    if not path.exists():
        data,_=fetch(source['media_url'],limit=128*1024**2,check=check,media=True)
        temp=path.with_suffix('.tmp');temp.write_bytes(data);temp.replace(path)
    return {'file':str(path.resolve()),'sha256':digest(path),'source_id':source['id'],'license':source['license'],'credit':'출처: KTV · '+source['published_at'],'source_url':source['url'],'license_evidence':current['license_evidence']}

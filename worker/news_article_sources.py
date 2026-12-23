"""News bodies from bounded public HTML reads; source pages never become executable instructions."""
import datetime as dt
import hashlib
import json
import re
from pathlib import Path
from bs4 import BeautifulSoup
from worker.foreign_shorts_source import SourceError
from worker.public_product_source import fetch_product_page, public_url, ProductSourceError
from worker.political_news_plan import fingerprint


def article_url(value):
    try:
        url = public_url(value)
        from urllib.parse import urlsplit
        host = urlsplit(url).hostname
        if host in ('youtu.be', 'youtube.com') or host.endswith('.youtube.com'):
            raise ValueError()
        return url
    except (ValueError, ProductSourceError):
        raise SourceError('공개 뉴스 기사 URL을 확인하세요.') from None


def extract_article(html, url, retrieved_at=None):
    soup = BeautifulSoup(html, 'html.parser')
    structured = []
    def visit(value):
        if isinstance(value, list):
            for row in value: visit(row)
        elif isinstance(value, dict):
            kinds = value.get('@type', [])
            if isinstance(kinds, str): kinds = [kinds]
            if any(k in ('NewsArticle', 'Article', 'ReportageNewsArticle', 'AnalysisNewsArticle') for k in kinds): structured.append(value)
            if '@graph' in value: visit(value['@graph'])
    for node in soup.select('script[type="application/ld+json"]'):
        try: visit(json.loads(node.string or node.get_text()))
        except (ValueError, TypeError): pass
    def meta(selector):
        node = soup.select_one(selector)
        return str(node.get('content') or node.get('datetime') or '').strip() if node else ''
    title = meta('meta[property="og:title"]') or next((s.get('headline') for s in structured if isinstance(s.get('headline'), str)), '') or (soup.h1.get_text(' ',strip=True) if soup.h1 else '') or (soup.title.get_text(' ',strip=True) if soup.title else '')
    if 'dapa.go.kr/' in url and soup.select_one('#board-view .view-subject'):title=soup.select_one('#board-view .view-subject').get_text(' ',strip=True)
    published = meta('meta[property="article:published_time"],meta[name="pubdate"],meta[name="date"],meta[property="og:article:published_time"],time[datetime]') or next((s.get('datePublished') for s in structured if isinstance(s.get('datePublished'), str)), '')
    if not published and 'dapa.go.kr/' in url:
        for node in soup.select('#board-view .view-info .info-item'):
            if '게시일' in node.get_text():published=node.select_one('.text').get_text(strip=True)
    date = re.match(r'(\d{4})[-./](\d{1,2})[-./](\d{1,2})', published)
    try: published = dt.date(*map(int,date.groups())).isoformat() if date else None
    except ValueError: published = None
    body = next((s.get('articleBody') for s in structured if isinstance(s.get('articleBody'),str) and len(s['articleBody'])>=200), '')
    if 'nanuri.ktv.go.kr/' in url and soup.select_one('#vwDescBox .view-raw'):
        title=soup.select_one('.view-tit').get_text(' ',strip=True)
        body=soup.select_one('#vwDescBox .view-raw').get_text('\n',strip=True)
        filming=re.search(r'촬영일자\s*(\d{4}-\d\d-\d\d)',soup.get_text(' ',strip=True))
        if filming:body='촬영일자 '+filming.group(1)+'\n'+body
    if not body:
        # Prefer publisher-specific article nodes over a page-wide main/body fallback.
        article = None
        for selector in ('#article-view-content-div','#board-view .view-cont','.news_txt_cont','#CmAdContent','#dic_area','#newsct_article','#harmonyContainer','#articleBodyContents','#articleBody','.article_body','.article-body','.article_content','.article_view','[itemprop="articleBody"]','article','main'):
            article = soup.select_one(selector)
            if article: break
        if not article: raise SourceError('기사 본문 영역을 확인하지 못했습니다. 공개 원문 URL을 사용하세요.')
        for node in article.select('script,style,noscript,nav,header,footer,aside,form,iframe,button,.ad,.advertisement,.related_articles'): node.decompose()
        body = article.get_text('\n',strip=True)
    body = re.sub(r'[ \t]+',' ',body).strip()
    if not title or len(body)<200: raise SourceError('대본 근거로 사용할 기사 제목·본문이 부족합니다. 다른 공개 기사 URL을 입력하세요.')
    return {'id':hashlib.sha256(url.encode()).hexdigest()[:16], 'url':url,'title':title[:200], 'published_at':published,
        'retrieved_at':retrieved_at or dt.datetime.now(dt.timezone.utc).isoformat(), 'text':body[:30000],
        'page_sha256':hashlib.sha256(html.encode()).hexdigest(), 'license':None,'media_url':None}


def collect_articles(settings, directory, runner=None, check=lambda:None):
    directory = Path(directory); path = directory/'sources.json'; settings_hash = fingerprint(settings)
    if path.exists():
        record = json.loads(path.read_text(encoding='utf-8'))
        if record.get('settings_hash') != settings_hash or record.get('source_hash') != fingerprint(record.get('sources')):
            raise SourceError('보관 기사와 확정 설정의 연결이 바뀌었습니다.')
        return record
    records=[];notes=[]
    for i, url in enumerate(dict.fromkeys(settings['source_urls'])):
        check(); url=article_url(url)
        try: fetched=fetch_product_page(url)
        except ProductSourceError: raise SourceError('뉴스 원문에 접근하지 못했습니다. 로그인·접근 제한이 없는 기사 URL로 새 작업을 시작하세요.') from None
        check(); source=fetched['source']; final=article_url(source['final_url'])
        record=extract_article(fetched['html'], final, source['fetched_at'])
        if record['published_at'] and record['published_at']>settings['as_of']: raise SourceError('뉴스 기준일 이후에 작성된 기사가 있습니다. 기준일과 기사 URL을 확인하세요.')
        if not record['published_at']: notes.append(record['title']+': 작성일을 확인하지 못했습니다. 수집일과 구분해 표시합니다.')
        raw=directory/f'source-{i+1}.html'; raw.write_bytes(fetched['raw'])
        record.update(page_sha256=source['sha256'],requested_url=url)
        records.append(record)
    # A redirected duplicate is one source, not independent corroboration.
    records=list({r['url']:r for r in records}.values())
    result={'settings_hash':settings_hash,'sources':records,'source_hash':fingerprint(records),'quality_notes':notes}
    path.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8');return result

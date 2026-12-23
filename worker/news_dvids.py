"""Only item-marked public-domain US Navy source footage, with bounded reads."""
import hashlib,re,time
from pathlib import Path
from datetime import datetime,timezone
from urllib.parse import urlsplit
from bs4 import BeautifulSoup
from worker.public_product_source import ProductSourceError,_address,_connection,public_url
POLICY='https://www.dvidshub.net/about/copyright'
HOST='d34w7g4gy10iej.cloudfront.net'
def candidates(html,url,source_id):
    if not re.match(r'^https://www\.dvidshub\.net/video/\d+(?:/|$)',url):return []
    soup=BeautifulSoup(html,'html.parser');notice=soup.select_one('h4.public-domain');title=soup.h1
    if not notice or 'PUBLIC DOMAIN' not in notice.get_text() or not title:return []
    text=soup.get_text(' ',strip=True)
    # An item badge alone is insufficient for courtesy/private imagery.
    if 'U.S. Navy' not in text or not re.search(r'U\.S\. Navy [Vv]ideo (?:by|By)',text):return []
    author=re.search(r'Video by\s+(.{3,100}?)\s+(?:Commander|U\.S\. Navy)',text)
    taken=re.search(r'Date Taken:\s*(\d\d)\.(\d\d)\.(\d{4})',text)
    date='-'.join([taken[3],taken[1],taken[2]]) if taken else ''
    result=[]
    for n in soup.select('source[src]'):
        u=n['src'];p=urlsplit(u)
        if p.scheme!='https' or p.hostname!=HOST or not re.fullmatch(r'/video/\d{4}/DOD_\d+/[A-Za-z0-9_-]+\.mp4',p.path) or p.query:continue
        result.append({'url':u,'page_url':url,'source_id':source_id,'kind':'video','description':text[-18000:],'credit':'U.S. Navy / '+(author[1] if author else 'DVIDS'),'license':'US-GOV-PD','license_notice':'PUBLIC DOMAIN','policy_url':POLICY,'page_sha256':hashlib.sha256(html.encode()).hexdigest(),'date':date,'depiction':'archive_video','event_label':title.get_text(' ',strip=True)[:55],'acquisition':'public_dvids_player','coverage':'underway' if re.search(r'depart|underway|transit',title.get_text(),re.I) else 'documentary'})
        break
    return result
def download(candidate):
    u=public_url(candidate['url']);p=urlsplit(u)
    if p.scheme!='https' or p.hostname!=HOST or not re.fullmatch(r'/video/\d{4}/DOD_\d+/[A-Za-z0-9_-]+\.mp4',p.path) or p.query:raise ProductSourceError('공개 DVIDS 원본 주소를 확인하세요.')
    con=_connection(p,_address(p.hostname,443),30);start=time.monotonic()
    try:
        con.request('GET',p.path,headers={'Accept-Encoding':'identity','User-Agent':'AIRStudioNewsReader/1.0'});r=con.getresponse()
        if r.status!=200 or r.getheader('Content-Type','').split(';')[0] not in ('video/mp4','binary/octet-stream','application/octet-stream'):raise ProductSourceError('공개 DVIDS 원본 응답을 확인하세요.')
        maximum=128*1024**2;size=0;chunks=[]
        while True:
            if time.monotonic()-start>120:raise ProductSourceError('공개 DVIDS 원본 읽기 시간 제한')
            b=r.read(65536)
            if not b:break
            size+=len(b)
            if size>maximum:raise ProductSourceError('공개 DVIDS 원본 128MiB 제한')
            chunks.append(b)
        raw=b''.join(chunks)
        if b'ftyp' not in raw[:32]:raise ProductSourceError('실제 공개 MP4가 아닙니다.')
        return {'raw':raw,'source':{'sha256':hashlib.sha256(raw).hexdigest(),'fetched_at':datetime.now(timezone.utc).isoformat()}}
    finally:con.close()

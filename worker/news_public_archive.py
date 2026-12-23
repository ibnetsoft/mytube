"""Item-licensed Korean archive previews and Commons photography (no login)."""
import hashlib,json,re,subprocess
from datetime import datetime,timezone
from urllib.parse import urlsplit,urljoin,urlencode
from bs4 import BeautifulSoup
from worker.public_product_source import _address,_connection,public_url,ProductSourceError,fetch_product_page,fetch_product_json

KOGL='https://www.kogl.or.kr/info/licenseType1.do'

def discover_subject_pages(title):
    """One exact named-subject search; each result still needs rights/pixel review."""
    terms=re.findall(r'[‘“\'\"]([^’”\'\"]{2,35})[’”\'\"]',title)
    term=next((t for t in terms if re.search('[가-힣]',t)),None)
    if not term:return []
    url='https://nanuri.ktv.go.kr/search/searchResultMain.do?'+urlencode({'baseKeyword':term})
    soup=BeautifulSoup(fetch_product_page(url)['html'],'html.parser');result=[]
    for a in soup.select('a[onclick]'):
        if term not in a.get_text(' ',strip=True):continue
        match=re.fullmatch(r"fn_detail\('(/shot/detail\?cntntsId=\d+)'\);?",a.get('onclick','').strip())
        if match:
            found='https://nanuri.ktv.go.kr'+match.group(1)
            if found not in result:result.append(found)
        if len(result)>=3:break
    return result

def archive_candidates(html,url,source_id):
    if urlsplit(url).hostname!='nanuri.ktv.go.kr':return []
    soup=BeautifulSoup(html,'html.parser');license_node=soup.select_one('.view-spec-kogl')
    if not license_node or not license_node.select_one('a[href="'+KOGL+'"]'):return []
    match=re.search(r'vodUrl_m\s*:\s*encodeURI\([\'"]([^\'"]+)',html)
    if not match:return []
    media=match.group(1)
    if urlsplit(media).hostname!='cdnplay.g.ktv.go.kr' or not media.startswith('https://'):return []
    text=soup.get_text(' ',strip=True);date=re.search(r'촬영일자\s*(\d{4}-\d\d-\d\d)',text)
    if '국회방송' in text or '본회의장' in text:return [] # Legislative-recording restrictions need separate clearance.
    heading=soup.select_one('.view-tit')
    return [{'url':media,'page_url':url,'source_id':source_id,'kind':'video','description':text[-18000:],
        'credit':'KTV 나누리 · 공공누리 1유형','license':'KOGL-1','policy_url':KOGL,
        'page_sha256':hashlib.sha256(html.encode()).hexdigest(),'depiction':'archive_video','date':date.group(1) if date else '',
        'acquisition':'public_preview_no_login','source_offset':0,**({'event_label':'진수식 자료','coverage':'ceremony'} if heading and '진수식' in heading.get_text() else {})}]

def commons_candidates(url,source_id):
    p=urlsplit(url)
    if p.hostname!='commons.wikimedia.org' or not p.path.startswith('/wiki/File:'):return []
    from urllib.parse import unquote
    title=unquote(p.path[len('/wiki/'):])
    r=fetch_product_json('https://commons.wikimedia.org/w/api.php?'+urlencode({'action':'query','format':'json','titles':title,'prop':'imageinfo','iiprop':'url|extmetadata'}))
    result=[]
    for page in json.loads(r['raw']).get('query',{}).get('pages',{}).values():
        for info in page.get('imageinfo',[]):
            meta=info.get('extmetadata',{})
            def get(k):
                value=meta.get(k,{}).get('value','');return BeautifulSoup(value,'html.parser').get_text(' ',strip=True) if '<' in value else value
            license=get('LicenseShortName');policy=get('LicenseUrl').replace('http://','https://')
            if license!='CC BY 2.0' or policy.rstrip('/')!='https://creativecommons.org/licenses/by/2.0':continue
            if urlsplit(info.get('url','')).hostname!='upload.wikimedia.org':continue
            result.append({'url':info['url'],'page_url':url,'source_id':source_id,'kind':'image','description':get('ImageDescription'),
                'credit':get('Artist')+' · CC BY 2.0','license':'CC-BY-2.0','policy_url':'https://creativecommons.org/licenses/by/2.0/',
                'page_sha256':r['source']['sha256'],'depiction':'archive_photo','date':get('DateTimeOriginal')[:10]})
    return result

def _preview_get(url,maximum):
    url=public_url(url);parts=urlsplit(url)
    if parts.scheme!='https' or parts.hostname!='cdnplay.g.ktv.go.kr':raise ProductSourceError('공개 미리보기 공급자가 다릅니다.')
    con=_connection(parts,_address(parts.hostname,443),15)
    try:
        con.request('GET',parts.path+('?' +parts.query if parts.query else ''),headers={'Accept-Encoding':'identity','User-Agent':'AIRStudioNewsReader/1.0'})
        response=con.getresponse()
        if response.status!=200:raise ProductSourceError('공개 미리보기 HTTP '+str(response.status))
        raw=response.read(maximum+1)
        if len(raw)>maximum:raise ProductSourceError('공개 미리보기 용량 초과')
        return raw
    finally:con.close()

def download_preview(candidate,path,ffmpeg,check=lambda:None):
    """Bounded public unencrypted HLS; source clock starts at zero, up to 270s."""
    master=_preview_get(candidate['url'],65536);base=candidate['url'];playlist=master
    if b'#EXT-X-STREAM-INF' in master:
        entries=[line.strip() for line in master.decode().splitlines() if line.strip() and not line.startswith('#')]
        if len(entries)!=1:raise ProductSourceError('미리보기 품질 목록을 확인하세요.')
        base=urljoin(base,entries[0]);playlist=_preview_get(base,1048576)
    text=playlist.decode()
    if '#EXTM3U' not in text or '#EXT-X-KEY' in text or '#EXT-X-MAP' in text:raise ProductSourceError('암호화되지 않은 공개 TS 미리보기만 지원합니다.')
    items=[];duration=None;clock=0
    for line in text.splitlines():
        if line.startswith('#EXTINF:'):duration=float(line.split(':')[1].split(',')[0])
        elif line and not line.startswith('#'):
            if duration is None or not 0<duration<=20:raise ProductSourceError('공개 미리보기 구간 형식 오류')
            if clock+duration>min(270,candidate.get('max_preview_seconds',270)):break
            items.append(urljoin(base,line));clock+=duration;duration=None
    if not items or len(items)>180:raise ProductSourceError('미리보기 구간 수를 확인하세요.')
    ts=path.with_suffix('.ts');size=0;sha=hashlib.sha256()
    with ts.open('wb') as out:
        for url in items:
            check();raw=_preview_get(url,12*1024**2);size+=len(raw)
            if size>128*1024**2:raise ProductSourceError('자료영상 128MiB 용량 제한')
            if raw[:1]!=b'G':raise ProductSourceError('실제 MPEG-TS가 아닙니다.')
            sha.update(raw);out.write(raw)
    subprocess.run([str(ffmpeg),'-y','-v','error','-i',str(ts),'-map','0:v:0','-an','-c:v','copy','-movflags','+faststart',str(path)],check=True,capture_output=True)
    candidate.update(playlist_sha256=hashlib.sha256(playlist).hexdigest(),transport_sha256=sha.hexdigest(),source_window_seconds=clock)
    return {'source':{'fetched_at':datetime.now(timezone.utc).isoformat(),'sha256':hashlib.sha256(path.read_bytes()).hexdigest()}}

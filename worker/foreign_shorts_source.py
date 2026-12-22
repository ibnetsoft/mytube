"""Bounded public YouTube input. No cookies, login, DRM or restriction bypass."""
import hashlib,json,os,re,shutil,time
from pathlib import Path
from urllib.parse import urlsplit,parse_qs,unquote

class SourceError(RuntimeError): pass

def source_url(value):
    if not isinstance(value,str) or len(value)>2048 or re.search(r'[\r\n\\]',value):raise SourceError('YouTube 채널·영상 URL을 확인하세요.')
    u=urlsplit(value.strip())
    if u.scheme not in ('http','https') or u.username or u.password or u.port or u.hostname not in ('youtube.com','www.youtube.com','m.youtube.com','youtu.be'):raise SourceError('YouTube 채널·영상 URL을 확인하세요.')
    p=[unquote(x) for x in u.path.split('/') if x]
    identity=p[0] if u.hostname=='youtu.be' and len(p)==1 else parse_qs(u.query).get('v',[''])[0] if u.path=='/watch' else p[1] if len(p)==2 and p[0] in ('shorts','embed','live') else None
    if identity and re.fullmatch(r'[\w-]{11}',identity,flags=re.ASCII):return 'https://www.youtube.com/watch?v='+identity,'video'
    channel=p[0] if p and re.fullmatch(r'@[\w.-]{1,100}',p[0]) else 'channel/'+p[1] if len(p)>=2 and p[0]=='channel' and re.fullmatch(r'UC[\w-]{22}',p[1],flags=re.ASCII) else None
    suffix=p[1:] if p and p[0].startswith('@') else p[2:]
    if channel and len(suffix)<=1 and (not suffix or suffix[0] in ('videos','shorts','featured')):return 'https://www.youtube.com/'+channel+'/videos','channel'
    raise SourceError('영상 주소 또는 @채널·channel/UC 주소를 입력하세요.')

def digest(file):
    h=hashlib.sha256()
    with Path(file).open('rb') as f:
        for block in iter(lambda:f.read(1024*1024),b''):h.update(block)
    return h.hexdigest()

class QuietLog:
    def debug(self,*a):pass
    def warning(self,*a):pass
    def error(self,*a):pass

def options():
    return dict(quiet=True,no_warnings=True,logger=QuietLog(),socket_timeout=15,retries=2,fragment_retries=2,noplaylist=True,skip_unavailable_fragments=False,extractor_retries=1)

def discover(settings,check=lambda:None):
    import yt_dlp
    url,kind=source_url(settings['source_url']);check()
    if kind=='video':
        return [{'id':parse_qs(urlsplit(url).query)['v'][0],'url':url,'title':'입력 영상'}]
    opts={**options(),'extract_flat':'in_playlist','playlistend':20,'noplaylist':False,'lazy_playlist':True}
    try:
        with yt_dlp.YoutubeDL(opts) as client:info=client.extract_info(url,download=False)
        result=[]
        for entry in info.get('entries') or []:
            check()
            if not entry or not re.fullmatch(r'[\w-]{11}',entry.get('id',''),flags=re.ASCII) or entry.get('live_status') in ('is_live','is_upcoming','post_live'):continue
            if entry.get('duration') and not 1<=entry['duration']<=1800:continue
            result.append({'id':entry['id'],'url':'https://www.youtube.com/watch?v='+entry['id'],'title':str(entry.get('title') or '원본 영상')[:200]})
            if len(result)>=settings['video_count']:break
        if not result:raise SourceError('채널에서 처리 가능한 최신 공개 녹화 영상을 찾지 못했습니다.')
        return result
    except SourceError:raise
    except Exception as exc:raise SourceError('YouTube 채널 목록을 가져오지 못했습니다 ('+type(exc).__name__+'). 접근 상태와 워커 연결을 확인하세요.') from None

def download(source,directory,ffmpeg,check=lambda:None):
    import yt_dlp
    directory=Path(directory);directory.mkdir(parents=True,exist_ok=True)
    receipt=directory/'source.json'
    if receipt.exists():
        existing=json.loads(receipt.read_text(encoding='utf-8'));file=Path(existing['file'])
        if file.is_file() and digest(file)==existing['sha256'] and existing['id']==source['id']:return existing
        raise SourceError('보관 원본의 해시가 바뀌었습니다. 원본을 보존하고 확인하세요.')
    if shutil.disk_usage(directory).free<1024**3:raise SourceError('원본 보관 드라이브의 여유 공간이 1GB 미만입니다.')
    def progress(data):
        check()
        if data.get('downloaded_bytes',0)>500*1024**2:raise SourceError('원본 영상이 500MB 제한을 초과했습니다.')
    def match(info,**kwargs):
        if info.get('is_live') or info.get('live_status') in ('is_live','is_upcoming','post_live'):return '공개 녹화 영상만 지원합니다.'
        if info.get('duration') and not 1<=info['duration']<=1800:return '원본 길이는 최대 30분입니다.'
        if info.get('age_limit',0)>0:return '로그인·연령 제한 영상은 처리하지 않습니다.'
        if info.get('has_drm'):return '보호된 영상은 처리하지 않습니다.'
    opts={**options(),'format':'bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720][ext=mp4]/b[height<=720]',
          'merge_output_format':'mp4','outtmpl':str(directory/'original.%(ext)s'),'ffmpeg_location':ffmpeg,
          'max_filesize':500*1024**2,'match_filter':match,'progress_hooks':[progress],
          'postprocessor_hooks':[lambda _:check()],'overwrites':False}
    try:
        check()
        with yt_dlp.YoutubeDL(opts) as client:info=client.extract_info(source['url'],download=True)
        if not info or info.get('id')!=source['id'] or match(info):raise SourceError('원본 ID·공개 범위·길이를 확인하세요.')
        candidates=[p for p in directory.glob('original.*') if p.suffix.lower() in ('.mp4','.mkv','.webm') and '.f' not in p.stem]
        if len(candidates)!=1:raise SourceError('다운로드된 실제 원본 파일을 확인하지 못했습니다.')
        file=candidates[0]
        if not file.stat().st_size or file.stat().st_size>500*1024**2:raise SourceError('원본 파일 크기를 확인하세요.')
        result={'id':source['id'],'url':source['url'],'title':str(info.get('title') or source['title'])[:200],
                'duration':float(info['duration']),'file':str(file.resolve()),'sha256':digest(file),'width':info.get('width'),'height':info.get('height'),
                'channel_id':info.get('channel_id'),'channel_title':str(info.get('channel') or info.get('uploader') or '')[:200]}
        receipt.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8');return result
    except SourceError:raise
    except Exception as exc:raise SourceError('YouTube 원본 다운로드 실패 ('+type(exc).__name__+'). 공개 접근·추출기 연결을 확인하세요. 원본 없이 제작 완료로 처리하지 않았습니다.') from None

def transcript(source,directory,run,check=lambda:None,allow_empty=False):
    path=Path(directory)/'transcript.json'
    if path.exists():
        result=json.loads(path.read_text(encoding='utf-8'))
        if result.get('source_sha256')==source['sha256'] and (result.get('segments') or allow_empty):return result
        if result.get('source_sha256')==source['sha256']:raise SourceError('실제 발화가 없는 원본입니다. 내레이션 없는 템플릿을 선택하세요.')
        raise SourceError('전사와 보관 원본의 연결이 바뀌었습니다.')
    segments=[];language='';method='youtube_captions'
    try:
        from youtube_transcript_api import YouTubeTranscriptApi
        from worker.youtube_transcript import TimeoutSession
        with TimeoutSession() as session:
            tracks=list(YouTubeTranscriptApi(http_client=session).list(source['id']))
            track=next((t for t in tracks if not t.is_generated),tracks[0] if tracks else None)
            if track:
                language=track.language_code;segments=[{'start':float(s.start),'end':min(source['duration'],float(s.start+s.duration)),'text':s.text} for s in track.fetch() if s.text.strip() and s.duration>0 and s.start<source['duration']]
    except Exception:segments=[]
    check()
    if not segments and source.get('has_audio') is not False:
        from faster_whisper import WhisperModel
        audio=Path(directory)/'asr.wav';run(['-y','-i',source['file'],'-vn','-ac','1','-ar','16000',str(audio)])
        model=WhisperModel(os.getenv('AIR_FOREIGN_ASR_MODEL','base'),device='cpu',compute_type='int8')
        generated,info=model.transcribe(str(audio),beam_size=5,vad_filter=True)
        for s in generated:
            check()
            if s.text.strip():segments.append({'start':float(s.start),'end':float(s.end),'text':s.text.strip()})
        language=info.language;method='local_whisper'
    if (not segments and not allow_empty) or sum(len(s['text']) for s in segments)>60000:raise SourceError('음성·자막이 없거나 전사 분량이 지원 범위를 초과했습니다. 원본을 확인하세요.')
    if not segments:method='no_detected_speech' if source.get('has_audio') is not False else 'no_audio_track'
    result={'source_sha256':source['sha256'],'language':language,'method':method,'segments':segments,'quality_notes':['자동 자막·전사는 오인식이 있을 수 있으며 번역 단계에서 원문 근거를 대조합니다.']}
    path.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8');return result

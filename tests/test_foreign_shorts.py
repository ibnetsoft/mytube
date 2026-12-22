import copy,json,subprocess
from pathlib import Path
import pytest
from worker.foreign_shorts_source import source_url,SourceError,digest,discover
from worker.foreign_shorts_render import actual_clock,validate_plan,render,write_subtitles
from worker.foreign_shorts_worker import ffmpeg_path,Job,JobStopped

def test_punctuation_only_display_fragment_attaches_to_previous_line(tmp_path):
    path=tmp_path/'subtitles.ass'
    write_subtitles(path,[{'text':'가'*38+'。','start':0.,'end':3.}],'ko')
    events=[s for s in path.read_text(encoding='utf-8').splitlines() if s.startswith('Dialogue:')]
    assert len(events)==1 and events[0].endswith('。')

def test_plan_passes_reviewed_frames_inside_cli_allowlist_and_cancellation(tmp_path,monkeypatch):
    import worker.foreign_shorts_worker as w
    monkeypatch.setattr(w,'ROOT',tmp_path)
    j=Job({'id':'fixture-job','settings':{'target_seconds':30,'language':'ko','framing':'contain'},'settings_hash':'a'*64})
    class Runner:
        def _stage(self,job_id,name,context,task):
            self.cancel_check()
            assert len(context['_local_image_paths'])==6
            assert all(Path(p).is_relative_to(tmp_path/'output/codex-local-console') and Path(p).is_file() for p in context['_local_image_paths'])
            if 'review' in name:return {'blocking_source_mismatch':False,'issues':[],'quality_notes':['fixture review']}
            return plan()
    def run(args):Path(args[-1]).write_bytes(b'fixture frame')
    result=w.prepare_plan(j,{'id':'abcdefghijk','sha256':'b'*64,'duration':12.,'file':'fixture.mp4'},[],tmp_path,run,Runner())
    assert result['quality_notes'][-1]=='fixture review'

@pytest.mark.parametrize('url,kind',[('https://youtu.be/abcdefghijk','video'),('https://youtube.com/shorts/abcdefghijk','video'),('https://youtube.com/@demo/videos','channel'),('https://youtube.com/channel/UCabcdefghijklmnopqrstuv','channel')])
def test_canonical_sources(url,kind):assert source_url(url)[1]==kind

def test_international_channel_handle():assert source_url('https://youtube.com/@%E7%A7%91%E5%AD%A6/videos')==('https://www.youtube.com/@科学/videos','channel')

@pytest.mark.parametrize('url',['file:///a','https://youtube.com.evil.test/watch?v=abcdefghijk','https://user:pass@youtube.com/watch?v=abcdefghijk','https://youtube.com:8443/@a','https://youtube.com/playlist?list=x','https://127.0.0.1/x','https://youtube.com/@a/../../x','https://youtu.be/abc','https://youtube.com/@a\n--exec=evil'])
def test_reject_arbitrary_sources(url):
    with pytest.raises((SourceError,ValueError)):source_url(url)

def plan():return {'title':'기술 검사','scenes':[{'source_start':0.,'source_end':4.,'text':'첫 번째 기술 검사입니다.','reason':'입력 첫 구간','event':'테스트 패턴'},{'source_start':4.,'source_end':8.,'text':'두 번째 화면을 확인합니다.','reason':'중간 구간','event':'테스트 패턴'},{'source_start':8.,'source_end':12.,'text':'마지막 기술 검사입니다.','reason':'마지막 구간','event':'테스트 패턴'}],'quality_notes':['기술 fixture이며 실제 해외 콘텐츠 제작이 아닙니다.']}

def voice(p):return {'timeline':[{'text':s['text'],'start':a,'end':b} for s,a,b in zip(p['scenes'],[0.,1.97,3.94],[1.8,3.77,5.74])]}

def test_ranges_and_narration_clock_preserve_recording_without_loop_or_speed_change():
    p=plan();source={'duration':12.};validate_plan(p,source,30,'ko')
    clock,duration=actual_clock(p,{**voice(p),'audio_duration_seconds':6.},source)
    assert duration==6.;assert sum(r['frames'] for r in clock)==144
    assert [r['start'] for r in clock]==[0.,4.,8.]
    bad=copy.deepcopy(p);bad['scenes'][1]['source_start']=1.
    with pytest.raises(SourceError):validate_plan(bad,source,30,'ko')
    broken=voice(p);broken['timeline'][1]['text']='다른 대본'
    with pytest.raises(SourceError):actual_clock(p,broken,source)
    with pytest.raises(SourceError):actual_clock(p,{**voice(p),'audio_duration_seconds':10.},source)

def test_lease_loss_stops_before_next_process():
    j=Job({'id':'fixture','lease_token':'lease'});j.stopped.set()
    with pytest.raises(JobStopped):j.process(['must-never-launch'])

def test_channel_discovery_uses_bounded_canonical_video_ids(monkeypatch):
    import yt_dlp
    received=[]
    class Fake:
        def __init__(self,o):received.append(o)
        def __enter__(self):return self
        def __exit__(self,*a):pass
        def extract_info(self,url,download=False):return {'entries':[{'id':'abcdefghijk','title':'one','duration':60,'url':'file:///must-ignore'},{'id':'lmnopqrstuv','title':'two','duration':70},{'id':'xxxxxxxxxxx','live_status':'is_live'}]}
    monkeypatch.setattr(yt_dlp,'YoutubeDL',Fake)
    result=discover({'source_url':'https://youtube.com/@demo','video_count':2})
    assert result[0]['url']=='https://www.youtube.com/watch?v=abcdefghijk';assert len(result)==2
    assert received[0]['playlistend']==20;assert 'cookiefile' not in received[0]

@pytest.mark.parametrize('language',['ko','ja'])
def test_real_ffmpeg_portrait_original_clips_subtitles_and_selected_audio(tmp_path,language):
    ff=ffmpeg_path()
    def run(args,**kw):
        p=subprocess.run([ff,'-hide_banner',*args],capture_output=True,timeout=180,**kw)
        assert p.returncode==0,p.stderr.decode(errors='replace')[-2000:]
        return p.stdout,p.stderr
    source=tmp_path/'original.mp4';audio=tmp_path/'narration.wav'
    run(['-y','-f','lavfi','-i','testsrc2=size=640x360:rate=24','-f','lavfi','-i','sine=frequency=201:sample_rate=44100','-t','12','-c:v','libx264','-preset','ultrafast','-c:a','aac',str(source)])
    run(['-y','-f','lavfi','-i','sine=frequency=587:sample_rate=44100','-t','6',str(audio)])
    p=plan()
    if language=='ja':
        for s in p['scenes']:s['text']='これは技術的な動作の確認です。'
    v={**voice(p),'audio_sha256':digest(audio),'script_sha256':'b'*64}
    result=render({'file':str(source),'sha256':digest(source),'duration':12.},p,v,audio,tmp_path,{'framing':'contain','language':language},run)
    assert result['full_decode_passed'] and result['audio_preserved'];assert result['audio_correlation']>.97
    assert result['duration']==6.;assert len(result['source_ranges'])==3
    assert Path(result['file']).stat().st_size>10000
    assert ('Noto Sans JP' if language=='ja' else 'Noto Sans KR') in (tmp_path/'subtitles.ass').read_text(encoding='utf-8')

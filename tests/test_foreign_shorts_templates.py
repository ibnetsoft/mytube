import copy,json,subprocess,wave
from pathlib import Path
import numpy as np
import pytest
from worker.foreign_shorts_source import digest,SourceError
from worker.foreign_shorts_worker import ffmpeg_path
from worker.foreign_shorts_templates import CATALOG,style,validate_edit_plan,validate_recommendation
from worker.foreign_shorts_render_v2 import render_v2,event_clock,inspect_source

def selected(**patch):return {'template_id':'animal_moment','narration':'off','original_audio':'keep','layout':'portrait','framing':'contain','caption_mode':'context','language':'ko','target_seconds':15,**patch}
def plan(language='ko'):
    return {'title':'기술 검사' if language=='ko' else '動作の確認','scenes':[{'source_start':0.,'source_end':2.,'text':'첫 번째 구간' if language=='ko' else '最初の場面','reason':'실제 첫 구간','event':'테스트 패턴'},{'source_start':4.,'source_end':6.,'text':'두 번째 구간' if language=='ko' else '次の場面','reason':'실제 다음 구간','event':'테스트 패턴'}],'quality_notes':['Technical fixture; not user media or a listening review.'],'script_sha256':'c'*64}

def test_catalog_and_event_clock_do_not_require_narration():
    assert len(CATALOG)==7
    p=plan();clock,total=event_clock(p)
    assert total==4 and clock[1]['start']==4 and clock[1]['audio_start']==2
    assert validate_edit_plan(p,{'duration':8},selected())==p
    p['scenes'][0]['source_end']=7
    with pytest.raises(SourceError):validate_edit_plan(p,{'duration':8},selected())
    with pytest.raises(SourceError):style(selected(original_audio='duck'))
    p=plan();p['scenes'][0]['text']=''
    assert validate_edit_plan(p,{'duration':8},selected(caption_mode='none'))
    with pytest.raises(SourceError):validate_edit_plan(p,{'duration':8},selected(narration='on'))

def test_translation_captions_require_actual_source_timestamps():
    p=plan()
    with pytest.raises(SourceError):validate_edit_plan(p,{'duration':8},selected(caption_mode='translate'))
    for s in p['scenes']:s.update(caption_start=s['source_start']+.1,caption_end=s['source_end']-.1)
    assert validate_edit_plan(p,{'duration':8},selected(caption_mode='translate'))

def test_recommendation_uses_verified_channel_identity_and_explicit_evidence():
    r={'template_id':'animal_moment','confidence':.5,'reasons':['actual sample'],'quality_notes':['limited sample'],'suggested_style':selected(),'alternatives':[{'template_id':'asmr_process','reason':'process'}],'channel_id':'forged'}
    result=validate_recommendation(r,{'id':'abcdefghijk','sha256':'a'*64,'channel_id':'UCabcdefghijklmnopqrstuv','channel_title':'fixture'})
    assert result['channel_id']=='UCabcdefghijklmnopqrstuv' and result['video_id']=='abcdefghijk'
    result['suggested_style']['narration']='maybe'
    with pytest.raises(SourceError):validate_recommendation(result,{'id':'abcdefghijk','sha256':'a'*64})

@pytest.fixture(scope='module')
def media(tmp_path_factory):
    directory=tmp_path_factory.mktemp('foreign-v2');ffmpeg=ffmpeg_path()
    def run(args,**kw):
        p=subprocess.run([ffmpeg,'-hide_banner',*args],capture_output=True,timeout=180,**kw)
        assert p.returncode==0,p.stderr.decode(errors='replace')[-2000:]
        return p.stdout,p.stderr
    source=directory/'original.mp4';audio=directory/'narration.wav';silent=directory/'silent.mp4'
    run(['-y','-f','lavfi','-i','testsrc2=size=640x360:rate=24','-f','lavfi','-i','sine=frequency=211:sample_rate=16000','-t','8','-c:v','libx264','-preset','ultrafast','-c:a','aac',str(source)])
    run(['-y','-f','lavfi','-i','sine=frequency=997:sample_rate=16000','-t','4',str(audio)])
    run(['-y','-i',str(source),'-an','-c:v','copy',str(silent)])
    return run,{'file':str(source),'duration':8.,'sha256':digest(source),'id':'abcdefghijk'},audio,silent

@pytest.mark.parametrize('narration,original,layout,language',[('off','keep','portrait','ko'),('off','keep','square','ja'),('off','mute','square_panel','ko'),('on','mute','portrait','ja'),('on','keep','square','ko'),('on','duck','square_panel','ja')])
def test_real_render_selected_sound_and_three_layouts(media,tmp_path,narration,original,layout,language):
    run,source,audio,_=media;source=inspect_source(source,run);assert source['has_audio']
    p=plan(language);settings=selected(narration=narration,original_audio=original,layout=layout,language=language,caption_mode='none' if original=='mute' and narration=='off' else 'context')
    if settings['caption_mode']=='none':
        for s in p['scenes']:s['text']=''
    voice={'audio_sha256':digest(audio),'script_sha256':'c'*64,'timeline':[{'text':p['scenes'][0]['text'],'start':0.,'end':1.83},{'text':p['scenes'][1]['text'],'start':2.,'end':3.8}]} if narration=='on' else None
    receipt=render_v2(source,p,voice,audio if voice else None,tmp_path,settings,run)
    assert receipt['full_decode_passed'] and receipt['audio_preserved'] and receipt['audio_correlation']>.97
    assert receipt['width']==1080 and receipt['height']==(1080 if layout=='square' else 1920)
    assert receipt['duration']==4 and receipt['audio_sha256']==(digest(audio) if voice else None)
    final=np.fromfile(tmp_path/'final-check.pcm',dtype='<i2')
    if narration=='off' and original=='mute':assert np.max(np.abs(final))<20
    if narration=='off' and original=='keep':
        t=np.arange(len(final))/16000;assert abs(np.dot(final,np.sin(t*2*np.pi*211)))>abs(np.dot(final,np.sin(t*2*np.pi*997)))*20
    if layout=='square_panel' and settings['caption_mode']!='none':assert 'Header' in (tmp_path/'subtitles.ass').read_text(encoding='utf-8')

def test_no_audio_source_is_a_valid_silent_preview_without_tts(media,tmp_path):
    run,_,_,file=media;source=inspect_source({'file':str(file),'sha256':digest(file),'duration':8.},run)
    assert source['has_audio'] is False
    receipt=render_v2(source,plan(),None,None,tmp_path,selected(caption_mode='none'),run)
    assert receipt['narration']=='off' and receipt['audio_sha256'] is None
    assert any('오디오 트랙' in n for n in receipt['quality_notes'])

def test_source_only_keeps_stereo_channels_and_frequencies_above_speech_band(media,tmp_path):
    run,base,_,_=media;source_file=tmp_path/'stereo-original.mp4'
    run(['-y','-i',base['file'],'-f','lavfi','-i','aevalsrc=0.1*sin(2*PI*211*t)|0.07*sin(2*PI*10500*t):s=48000:d=8','-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','256k',str(source_file)])
    source=inspect_source({'file':str(source_file),'sha256':digest(source_file),'duration':8.},run)
    assert source['audio_sample_rate']==48000 and source['audio_channels']==2
    result=render_v2(source,plan(),None,None,tmp_path/'render',selected(layout='square'),run)
    actual=inspect_source({'file':result['file']},run)
    assert actual['audio_channels']==2 and actual['audio_sample_rate']==48000
    assert result['original_audio_format_preserved'] is True and result['mix_gain']==1
    with wave.open(str(tmp_path/'render/selected-mix.wav'),'rb') as wav:
        assert wav.getnchannels()==2 and wav.getframerate()==48000
        reference=np.frombuffer(wav.readframes(wav.getnframes()),dtype='<i2').reshape(-1,2).astype(float)
    out=tmp_path/'stereo-final.pcm'
    run(['-y','-v','error','-i',result['file'],'-vn','-ac','2','-ar','48000','-f','s16le',str(out)])
    decoded=np.fromfile(out,dtype='<i2').reshape(-1,2).astype(float);n=min(len(reference),len(decoded))
    for channel in (0,1):assert np.corrcoef(reference[:n,channel],decoded[:n,channel])[0,1]>.97
    assert abs(np.corrcoef(decoded[:n,0],decoded[:n,1])[0,1])<.1
    t=np.arange(n)/48000
    assert abs(np.dot(decoded[:n,1],np.sin(2*np.pi*10500*t)))>abs(np.dot(decoded[:n,0],np.sin(2*np.pi*10500*t)))*20

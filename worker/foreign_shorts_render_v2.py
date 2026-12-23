"""Actual event/recording clocks, selectable source audio and three layouts."""
import json,math,re,wave
from pathlib import Path
import numpy as np
from worker.foreign_shorts_source import SourceError,digest
from worker.foreign_shorts_render import actual_clock,write_subtitles
from worker.foreign_shorts_templates import style,TEMPLATES

def event_clock(plan):
    clock=[];frames=0
    for s in plan['scenes']:
        n=round((s['source_end']-s['source_start'])*24)
        if n<1:raise SourceError('실제 사건 구간이 너무 짧습니다.')
        clock.append({'start':s['source_start'],'end':s['source_start']+n/24,'duration':n/24,'frames':n,'audio_start':frames/24,'audio_end':(frames+n)/24});frames+=n
    return clock,frames/24

def inspect_source(source,run):
    _,err=run(['-i',source['file'],'-t','0','-f','null','-'])
    header=err.decode(errors='replace').split('Stream mapping:')[0]
    audio=next((line for line in header.splitlines() if 'Audio:' in line),'')
    rate=re.search(r'\b(\d+) Hz\b',audio)
    channels=1 if re.search(r'\bmono\b',audio) else 2 if re.search(r'\bstereo\b',audio) else None
    return {**source,'has_audio':bool(audio),'audio_sample_rate':int(rate.group(1)) if rate else None,'audio_channels':channels}

def pcm(run,file,out):
    run(['-y','-v','error','-i',str(file),'-vn','-ac','1','-ar','16000','-f','s16le',str(out)])
    return np.fromfile(out,dtype='<i2').astype(np.float64)

def render_v2(source,plan,voice,audio,directory,settings,run,check=lambda:None):
    directory=Path(directory);directory.mkdir(parents=True,exist_ok=True);selected=style(settings)
    if digest(source['file'])!=source['sha256']:raise SourceError('보관 원본 해시가 바뀌었습니다.')
    narration=None
    if selected['narration']=='on':
        if not voice or not audio or digest(audio)!=voice['audio_sha256']:raise SourceError('선택 녹음을 확인하세요.')
        narration=pcm(run,audio,directory/'selected-voice.pcm')
        clock,total=actual_clock(plan,{**voice,'audio_duration_seconds':len(narration)/16000},source)
    else:clock,total=event_clock(plan)
    if not 0<total<=180.05:raise SourceError('출력 길이가 지원 범위를 벗어났습니다.')
    width,height=(1080,1080) if selected['layout']=='square' else (1080,1920)
    panel_height=1080 if selected['layout']=='square_panel' else height
    fit=(f'scale={width}:{panel_height}:force_original_aspect_ratio=decrease,pad={width}:{panel_height}:(ow-iw)/2:(oh-ih)/2:color=0x10141b' if selected['framing']=='contain' else f'scale={width}:{panel_height}:force_original_aspect_ratio=increase,crop={width}:{panel_height}')
    if selected['layout']=='square_panel':fit+=',pad=1080:1920:0:420:color=0x10141b'
    # Source-only edits retain the decoded source format instead of passing it
    # through the mono/16 kHz speech-analysis representation.
    preserve_native=bool(narration is None and selected['original_audio']=='keep' and source.get('has_audio') and source.get('audio_channels') in (1,2) and source.get('audio_sample_rate') in (8000,11025,12000,16000,22050,24000,32000,44100,48000,64000,88200,96000))
    mix_rate=int(source['audio_sample_rate']) if preserve_native else 16000
    mix_channels=int(source['audio_channels']) if preserve_native else 1
    output_rate=mix_rate if preserve_native else 44100
    parts=[];source_audio=[]
    for i,row in enumerate(clock):
        check();part=directory/f'clip-{i+1:02d}.mp4'
        run(['-y','-ss',str(row['start']),'-i',source['file'],'-map','0:v:0','-an','-vf',fit+',setsar=1,fps=24','-frames:v',str(row['frames']),'-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p',str(part)]);parts.append(part)
        n=round(row['duration']*mix_rate)*mix_channels
        if selected['original_audio']!='mute' and source.get('has_audio'):
            out=directory/f'source-{i+1:02d}.pcm'
            run(['-y','-v','error','-ss',str(row['start']),'-i',source['file'],'-t',str(row['duration']),'-vn','-ac',str(mix_channels),'-ar',str(mix_rate),'-f','s16le',str(out)])
            original=np.fromfile(out,dtype='<i2').astype(np.float64)
            original=np.pad(original,(0,max(0,n-len(original))))[:n]
        else:original=np.zeros(n)
        source_audio.append(original)
    count=round(total*mix_rate)*mix_channels;original=np.concatenate(source_audio)
    original=np.pad(original,(0,max(0,count-len(original))))[:count]
    if selected['original_audio']=='duck' and voice:
        gains=np.ones(count)
        for t in voice['timeline']:
            a=max(0,round(t['start']*16000));b=min(count,round(t['end']*16000));gains[a:b]=.18
            ramp=min(160,a,count-b)
            if ramp>0:gains[a-ramp:a]=np.linspace(1,.18,ramp);gains[b:b+ramp]=np.linspace(.18,1,ramp)
        original*=gains
    mixed=original if narration is None else original+np.pad(narration,(0,max(0,count-len(narration))))[:count]
    peak=float(np.max(np.abs(mixed))) if len(mixed) else 0
    gain=1. if preserve_native else min(1.,32000/max(peak,1));mixed=(mixed*gain).round().astype('<i2')
    expected=directory/'selected-mix.wav'
    with wave.open(str(expected),'wb') as wav:wav.setnchannels(mix_channels);wav.setsampwidth(2);wav.setframerate(mix_rate);wav.writeframes(mixed.tobytes())
    if selected['caption_mode']=='none':timeline=[]
    elif narration is not None:timeline=voice['timeline']
    else:
        timeline=[]
        for s,c in zip(plan['scenes'],clock):
            if s['text']:timeline.append({'text':s['text'],'start':c['audio_start']+(s.get('caption_start',s['source_start'])-s['source_start']),'end':min(c['audio_end'],c['audio_start']+(s.get('caption_end',s['source_end'])-s['source_start']))})
    write_subtitles(directory/'subtitles.ass',timeline,settings['language'],height=height,caption_style=TEMPLATES[selected['template_id']]['caption_style'],panel=selected['layout']=='square_panel',title=plan['title'] if selected['layout']=='square_panel' and selected['caption_mode']!='none' else '')
    concat=directory/'concat.txt';concat.write_text(''.join("file '"+p.resolve().as_posix().replace("'","'\\''")+"'\n" for p in parts),encoding='utf-8')
    fonts=(Path(__file__).resolve().parents[1]/'auth-web/public/fonts').as_posix().replace(':',r'\:')
    output=directory/'final.mp4'
    run(['-y','-f','concat','-safe','0','-i',str(concat),'-i',str(expected.resolve()),'-map','0:v:0','-map','1:a:0','-vf',"ass=filename=subtitles.ass:fontsdir='"+fonts+"'",'-c:v','libx264','-preset','veryfast','-crf','18','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-ar',str(output_rate),'-t',str(total),'-movflags','+faststart',str(output)],cwd=directory)
    run(['-v','error','-i',str(output),'-map','0:v:0','-map','0:a:0','-f','null','-'])
    selected_reference=pcm(run,expected,directory/'selected-mix-check.pcm')
    final=pcm(run,output,directory/'final-check.pcm');n=min(len(selected_reference),len(final));reference=selected_reference[:n]
    silence=bool(n and np.max(np.abs(reference))<2 and np.max(np.abs(final[:n]))<20)
    correlation=float(np.corrcoef(reference,final[:n])[0,1]) if n and np.std(reference)>1 else 1. if silence else 0.
    if not math.isfinite(correlation) or correlation<.97 or abs(len(final)-len(selected_reference))/16000>.15:raise SourceError('선택한 실제 소리 구성과 최종 MP4의 연결 검증에 실패했습니다.')
    notes=list(plan.get('quality_notes') or [])+[f"템플릿: {TEMPLATES[selected['template_id']]['label']}",f"내레이션 {selected['narration']} · 원음 {selected['original_audio']} · 화면 {selected['layout']}",'원본 화면의 외국어 글자는 유지했습니다.','소리 연결은 기술적으로 확인했으며 발음·연기의 청취 합격을 주장하지 않습니다.']
    if selected['original_audio']!='mute' and not source.get('has_audio'):notes.append('실제 원본에 오디오 트랙이 없어 원음 부분은 무음입니다.')
    if selected['original_audio']!='mute':notes.append('원음에는 원래 대화·음악도 포함되며 현장음만 분리하지 않습니다.')
    if preserve_native:notes.append(f'내레이션 없는 원음의 {mix_rate}Hz·{mix_channels}채널을 유지했습니다. 최종 AAC는 손실 압축이며 비트 단위 원본 복사와는 다릅니다.')
    if selected['framing']=='center_crop':notes.append('중앙 크롭으로 원본 가장자리 일부가 제외됩니다.')
    receipt={'file':str(output.resolve()),'sha256':digest(output),'source_sha256':source['sha256'],'script_sha256':voice['script_sha256'] if voice else plan.get('script_sha256'),'audio_sha256':voice['audio_sha256'] if voice else None,'narration':selected['narration'],'expected_audio_sha256':digest(expected),'full_decode_passed':True,'audio_preserved':True,'audio_correlation':correlation,'duration':total,'width':width,'height':height,'settings_hash':settings.get('_settings_hash'),'source_ranges':clock,'quality_notes':notes,'mix_gain':gain,'original_audio_format_preserved':preserve_native,'audio_sample_rate':output_rate,'audio_channels':mix_channels}
    (directory/'render-receipt.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf-8');return receipt

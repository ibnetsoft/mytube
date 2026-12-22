"""Normal-speed original clips, measured narration clock and editable ASS source."""
import json,math,re,subprocess,unicodedata
from pathlib import Path
from worker.foreign_shorts_source import digest,SourceError

def ass_time(seconds):
    cs=round(seconds*100);return f'{cs//360000}:{cs//6000%60:02d}:{cs//100%60:02d}.{cs%100:02d}'

def ass_text(text):
    return str(text).replace('\\','＼').replace('{','｛').replace('}','｝').replace('\n',r'\N').replace('\r','')

def write_subtitles(path,timeline,language,height=1920,caption_style='explain',panel=False,title='',*,width=1080,line_chars=None,font_size=None,margin_v=None):
    font='Noto Sans JP' if language=='ja' else 'Noto Sans KR'
    header=f'''[Script Info]
ScriptType: v4.00+
PlayResX: {width}
PlayResY: {height}
WrapStyle: 0
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,{font},{font_size or (56 if caption_style=='minimal' else 64)},{'&H007FEAFF' if caption_style in ('playful','steps') else '&H00FFFFFF'},&H00FFFFFF,&H00101010,&H90101010,-1,0,0,0,100,100,0,0,1,4,1,2,80,150,{margin_v if margin_v is not None else 160 if panel else 110 if height==1080 else 240},1
Style: Header,{font},58,&H00FFFFFF,&H00FFFFFF,&H00101010,&H90101010,-1,0,0,0,100,100,0,0,1,3,1,8,90,150,160,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
'''
    rows=[]
    if title and timeline:rows.append(f"Dialogue: 0,0:00:00.00,{ass_time(max(t['end'] for t in timeline))},Header,,0,0,0,,"+ass_text(title[:48]))
    # Keep each source-bound utterance intact; split its display into readable rows.
    for row in timeline:
        text=row['text'];chars=line_chars or (17 if language=='ja' else 19)
        lines=[text[n:n+chars] for n in range(0,len(text),chars)]
        # Attach punctuation-only fragments to the preceding displayed line.
        readable=[]
        for line in lines:
            if readable and all(c.isspace() or unicodedata.category(c).startswith(('P','S')) for c in line):readable[-1]+=line
            else:readable.append(line)
        groups=[readable[n:n+2] for n in range(0,len(readable),2)]
        total=sum(len(''.join(g)) for g in groups);start=row['start']
        for i,group in enumerate(groups):
            end=row['end'] if i==len(groups)-1 else start+(row['end']-row['start'])*len(''.join(group))/max(total,1)
            rows.append(f"Dialogue: 0,{ass_time(start)},{ass_time(end)},Default,,0,0,0,,"+r'\N'.join(ass_text(s) for s in group))
            start=end
    Path(path).write_text(header+'\n'.join(rows)+'\n',encoding='utf-8')

def validate_plan(plan,source,target,language):
    if not isinstance(plan,dict) or not isinstance(plan.get('title'),str) or not plan['title'].strip() or not isinstance(plan.get('quality_notes'),list) or any(not isinstance(n,str) for n in plan['quality_notes']):raise SourceError('편집 계획 제목·검토 메모 형식을 확인하세요.')
    scenes=plan.get('scenes') or []
    if not 1<=len(scenes)<=30:raise SourceError('원본 구간은 1~30개입니다.')
    previous=0
    for scene in scenes:
        a,b=scene.get('source_start'),scene.get('source_end');text=scene.get('text')
        if type(a) not in (int,float) or type(b) not in (int,float) or not math.isfinite(a+b) or a<previous or not a+.25<=b<=source['duration']+.05:raise SourceError('편집 구간은 실제 원본 시간 안에서 중복 없이 순서대로 지정하세요.')
        if not isinstance(text,str) or not 1<=len(text.strip())<=500 or not isinstance(scene.get('reason'),str) or not scene['reason'].strip():raise SourceError('구간별 내레이션과 선택 이유가 필요합니다.')
        scene['text']=text.strip()
        if language=='ja' and not re.search(r'[ぁ-ゟ゠-ヿ一-鿿]',text) or language=='ko' and not re.search('[가-힣]',text):raise SourceError('선택한 출력 언어로 내레이션을 작성하세요.')
        previous=b
    if sum(len(s['text']) for s in scenes)>target*(7 if language=='ja' else 5):raise SourceError('목표 시간에 비해 내레이션이 깁니다. 핵심 내용으로 줄이세요.')
    return plan

def actual_clock(plan,voice,source):
    timeline=voice['timeline'];scenes=plan['scenes']
    if len(timeline)!=len(scenes) or any(t['text']!=s['text'] for t,s in zip(timeline,scenes)):raise SourceError('편집 대본과 실제 녹음의 발화 연결이 다릅니다.')
    end=max(float(timeline[-1]['end']),float(voice.get('audio_duration_seconds',0)))
    if not 0<end<=180:raise SourceError('실제 내레이션 길이가 쇼츠 지원 범위를 벗어났습니다.')
    result=[];previous=0
    for i,(s,t) in enumerate(zip(scenes,timeline)):
        if not 0<=t['start']<t['end']<=end+.001 or i and t['start']<timeline[i-1]['end']-.01:raise SourceError('녹음 시간축을 확인하세요.')
        start=0 if i==0 else float(t['start']);stop=math.ceil(end*24)/24 if i+1==len(scenes) else float(timeline[i+1]['start'])
        frames=round(stop*24)-round(previous*24);duration=frames/24
        if frames<1:raise SourceError('실제 발화 구간이 너무 짧습니다.')
        limit=scenes[i+1]['source_start'] if i+1<len(scenes) else source['duration']
        # Extend only into unused adjacent original footage. No loop/speed change.
        if s['source_start']+duration>limit+.02:raise SourceError('선택한 원본 구간 사이의 영상이 실제 발화보다 짧습니다. 대본·구간을 다시 확인하세요.')
        result.append({'start':s['source_start'],'end':s['source_start']+duration,'frames':frames,'duration':duration,'audio_start':start,'audio_end':stop})
        previous=stop
    return result,math.ceil(end*24)/24

def render(source,plan,voice,audio,directory,settings,run,check=lambda:None):
    directory=Path(directory)
    original_pcm=directory/'voice-check.pcm'
    run(['-y','-v','error','-i',str(audio),'-vn','-ac','1','-ar','16000','-f','s16le',str(original_pcm)])
    voice={**voice,'audio_duration_seconds':original_pcm.stat().st_size/32000}
    clock,total=actual_clock(plan,voice,source)
    if digest(source['file'])!=source['sha256'] or digest(audio)!=voice['audio_sha256']:raise SourceError('원본·확정 음원의 실제 파일 해시가 바뀌었습니다.')
    parts=[]
    scale=('scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=0x10141b' if settings['framing']=='contain' else 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920')
    for i,row in enumerate(clock):
        check();part=directory/f'clip-{i+1:02d}.mp4'
        run(['-y','-ss',str(row['start']),'-i',source['file'],'-map','0:v:0','-an','-vf',scale+',setsar=1,fps=24','-frames:v',str(row['frames']),'-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p',str(part)])
        parts.append(part)
    concat=directory/'concat.txt';concat.write_text(''.join("file '"+str(p.resolve()).replace('\\','/').replace("'","'\\''")+"'\n" for p in parts),encoding='utf-8')
    write_subtitles(directory/'subtitles.ass',voice['timeline'],settings['language'])
    # Filter filenames are fixed relative paths, never user text or shell fragments.
    fonts=(Path(__file__).resolve().parents[1]/'auth-web/public/fonts').as_posix().replace(':',r'\:')
    output=directory/'final.mp4'
    run(['-y','-f','concat','-safe','0','-i',str(concat),'-i',str(Path(audio).resolve()),'-map','0:v:0','-map','1:a:0','-vf',"ass=filename=subtitles.ass:fontsdir='"+fonts+"'",'-c:v','libx264','-preset','veryfast','-crf','18','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-ar','44100','-t',str(total),'-movflags','+faststart',str(output)],cwd=directory)
    # Decode the complete saved file, not just its header or representative frames.
    run(['-v','error','-i',str(output),'-map','0:v:0','-map','0:a:0','-f','null','-'])
    final_pcm=directory/'final-check.pcm'
    run(['-y','-v','error','-i',str(output),'-vn','-ac','1','-ar','16000','-f','s16le',str(final_pcm)])
    import numpy as np
    a=np.fromfile(original_pcm,dtype='<i2').astype(float);b=np.fromfile(final_pcm,dtype='<i2').astype(float);n=min(len(a),len(b))
    correlation=float(np.corrcoef(a[:n],b[:n])[0,1]) if n and np.std(a[:n])>1 else 0
    if not math.isfinite(correlation) or correlation<.97 or abs(len(a)-len(b))/16000>.15:raise SourceError('최종 음성과 선택 녹음의 실제 연결 검증에 실패했습니다.')
    notes=list(plan.get('quality_notes') or [])+['원본 음성은 제외하고 새 설명 내레이션을 사용했습니다.','원본 영상 안의 외국어 글자는 보존했습니다.','원본 움직임은 정상 속도이며 새 이미지·움직임을 생성하지 않았습니다.','녹음 연결·시간축은 기술적으로 확인했으며 발음·연기의 청취 합격을 주장하지 않습니다.']
    if settings['framing']=='center_crop':notes.append('중앙 세로 크롭으로 원본 가장자리 일부가 제외됩니다.')
    receipt={'file':str(output.resolve()),'sha256':digest(output),'source_sha256':source['sha256'],'script_sha256':voice['script_sha256'],'audio_sha256':voice['audio_sha256'],'full_decode_passed':True,'audio_preserved':True,'audio_correlation':correlation,'duration':total,'source_ranges':clock,'quality_notes':notes}
    (directory/'render-receipt.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf-8');return receipt

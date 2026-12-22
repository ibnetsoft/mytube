"""Own graphics and licensed normal-speed footage, on the selected recording's frame clock."""
import json,math
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
from worker.foreign_shorts_source import SourceError,digest
from worker.foreign_shorts_render import write_subtitles
ROOT=Path(__file__).resolve().parents[1]

def font(size):
    for p in [ROOT/'auth-web/public/fonts/NotoSansKR-Regular.ttf',ROOT/'auth-web/public/fonts/NotoSansKR-Bold.ttf',Path('C:/Windows/Fonts/malgun.ttf')]:
        if p.is_file():return ImageFont.truetype(str(p),size)
    candidates=list((ROOT/'auth-web/public/fonts').glob('*KR*.ttf'))+list((ROOT/'auth-web/public/fonts').glob('*KR*.otf'))
    if candidates:return ImageFont.truetype(str(candidates[0]),size)
    raise SourceError('뉴스 그래픽용 한글 글꼴을 찾지 못했습니다.')

def wrap(draw,text,f,width):
    lines=[];line=''
    for char in text:
        if char=='\n' or line and draw.textlength(line+char,font=f)>width:lines.append(line);line='' if char=='\n' else char
        else:line+=char
    if line:lines.append(line)
    return lines

def graphic_image(scene,settings,path,visible=3,with_video=False,sources=None,index=0):
    im=Image.new('RGB',(1080,1920),'#0b1220');d=ImageDraw.Draw(im)
    d.rectangle((0,0,1080,14),fill='#38cbd8');d.text((72,150),'POLICY BRIEF  /  '+settings['as_of'],font=font(30),fill='#90dbe4')
    title_size=64
    for title_size in (64,60,56,52,48):
        title_lines=wrap(d,scene['headline'],font(title_size),880)
        if len(title_lines)<=3:break
    if len(title_lines)>3:raise SourceError('뉴스 그래픽 제목이 화면을 넘습니다.')
    for n,line in enumerate(title_lines):d.text((72,235+n*88),line,font=font(title_size),fill='white')
    top=510 if not with_video else 1090
    for point_size in ((30,28) if with_video else (46,42,38,34,30)):
        point_font=font(point_size)
        if all(len(wrap(d,p,point_font,780))<=3 for p in scene['points']):break
    line_step=point_size+12;pad=24 if with_video else 40;gap=12 if with_video else 22
    for n,point in enumerate(scene['points'][:visible]):
        lines=wrap(d,point,point_font,780)
        if len(lines)>3:raise SourceError('뉴스 그래픽 설명이 화면을 넘습니다. 항목을 줄이세요.')
        height=pad+len(lines)*line_step
        if top+height>1570:raise SourceError('뉴스 그래픽 항목이 자막 영역과 겹칩니다.')
        d.rounded_rectangle((72,top,940,top+height),radius=22,fill='#17263a')
        if scene['graphic']=='timeline':d.ellipse((92,top+30,110,top+48),fill='#38cbd8')
        elif scene['graphic']=='compare':d.rectangle((88,top+24,96,top+height-20),fill='#38cbd8' if n%2==0 else '#b6a1f0')
        else:d.text((93,top+20),str(n+1).zfill(2),font=font(28),fill='#38cbd8')
        for j,line in enumerate(lines):d.text((145,top+12+j*line_step),line,font=point_font,fill='#edf2f7')
        top+=height+gap
    source_ids={c['source_id'] for c in scene['citations']};used=[s for s in sources or [] if s['id'] in source_ids]
    credit=' / '.join(('KTV' if 'ktv.go.kr' in s['url'] else s['url'].split('/')[2])+' '+s['published_at'] for s in used)
    for j,line in enumerate(wrap(d,'근거: '+credit,font(25),860)[:2]):d.text((72,1760+j*36),line,font=font(25),fill='#a9b7c8')
    d.text((72,1850),('자료화면 · KTV' if with_video else '자체 제작 정보 그래픽')+f'  |  {index+1:02d}',font=font(26),fill='#90a5be')
    im.save(path)

def render(plan,sources,settings,voice,audio,media,directory,run,check=lambda:None,*,graphic=None,subtitles=None,max_seconds=180,fonts_directory=None):
    directory=Path(directory);timeline=voice['timeline'];scenes=plan['scenes']
    if len(timeline)!=len(scenes) or any(t.get('text')!=s['text'] for t,s in zip(timeline,scenes)):raise SourceError('뉴스 대본과 선택 녹음의 발화 연결이 다릅니다.')
    if digest(audio)!=voice['audio_sha256']:raise SourceError('확정 내레이션의 실제 파일 해시가 다릅니다.')
    pcm=directory/'voice-check.pcm';run(['-y','-v','error','-i',str(audio),'-vn','-ac','1','-ar','16000','-f','s16le',str(pcm)])
    seconds=pcm.stat().st_size/32000;total=math.ceil(seconds*24)/24
    if not .5<total<=max_seconds:raise SourceError('실제 뉴스 녹음의 길이가 지원 범위를 벗어났습니다.')
    parts=[];visuals=[];previous=0;notes=list(plan['quality_notes'])
    for i,(scene,t) in enumerate(zip(scenes,timeline)):
        check()
        if not isinstance(t.get('start'),(int,float)) or not isinstance(t.get('end'),(int,float)) or not 0<=t['start']<t['end']<=seconds+.15 or i and t['start']<timeline[i-1]['end']-.01:raise SourceError('선택 녹음의 실제 발화 시계를 확인하세요.')
        stop=round(timeline[i+1]['start']*24) if i+1<len(scenes) else round(total*24);frames=stop-previous;duration=frames/24;previous=stop
        if frames<1:raise SourceError('뉴스 장면의 발화 구간이 너무 짧습니다.')
        selected=media.get(scene.get('footage_source_id')) if settings['visual_mode']=='public_or_graphics' else None
        if selected and (selected.get('reviewed') is not True or selected.get('duration',0)<duration or digest(selected['file'])!=selected['sha256']):selected=None
        kind='public_video' if selected else 'graphic';part=directory/f'scene-{i+1:02d}.mp4'
        # Short reveals followed by reading holds; no continuous camera or synthetic politicians.
        cards=[];count=len(scene['points'])
        for n in range(count):
            img=directory/f'card-{i+1:02d}-{n+1}.png';(graphic or graphic_image)(scene,settings,img,visible=n+1,with_video=bool(selected),sources=sources,index=i);cards.append(img)
        reveal=min(8,max(1,frames//(count+2)));durations=[reveal]*(count-1)+[frames-reveal*(count-1)]
        concat=directory/f'cards-{i+1:02d}.txt';rows=[]
        for img,f in zip(cards,durations):rows.extend(["file '"+img.name+"'",f'duration {f/24:.9f}'])
        rows.append("file '"+cards[-1].name+"'");concat.write_text('\n'.join(rows)+'\n',encoding='utf-8')
        args=['-y','-f','concat','-safe','0','-i',str(concat)]
        if selected:
            args+=['-i',selected['file'],'-filter_complex','[0:v]fps=24,setsar=1[card];[1:v]scale=936:520:force_original_aspect_ratio=decrease,pad=936:520:(ow-iw)/2:(oh-ih)/2:color=0x0b1220,setsar=1,fps=24[video];[card][video]overlay=72:510:shortest=1[out]','-map','[out]']
        else:args+=['-map','0:v:0','-vf','fps=24,setsar=1']
        args+=['-an','-frames:v',str(frames),'-c:v','libx264','-preset','veryfast','-crf','21','-pix_fmt','yuv420p',str(part)]
        run(args,cwd=directory);parts.append(part)
        visuals.append({'scene':i+1,'kind':kind,'frames':frames,'duration':duration,'source_id':selected['source_id'] if selected else None,'source_sha256':selected['sha256'] if selected else None,'license':selected['license'] if selected else None,'license_evidence':selected.get('license_evidence') if selected else None,'fallback_reason':None if selected else '공공영상 미선택·이용 조건 미확인·연관성 부족·길이 부족 또는 그래픽 전용 설정'})
    concat=directory/'concat.txt';concat.write_text(''.join("file '"+p.name+"'\n" for p in parts),encoding='utf-8')
    (subtitles or write_subtitles)(directory/'subtitles.ass',timeline,settings['language'])
    fonts=Path(fonts_directory or ROOT/'auth-web/public/fonts').as_posix().replace(':',r'\:');output=directory/'final.mp4'
    run(['-y','-f','concat','-safe','0','-i',str(concat),'-i',str(Path(audio).resolve()),'-map','0:v:0','-map','1:a:0','-vf',"ass=filename=subtitles.ass:fontsdir='"+fonts+"'",'-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-ar','44100','-t',str(total),'-movflags','+faststart',str(output)],cwd=directory)
    run(['-v','error','-i',str(output),'-map','0:v:0','-map','0:a:0','-f','null','-'])
    decoded=directory/'final-check.pcm';run(['-y','-v','error','-i',str(output),'-vn','-ac','1','-ar','16000','-f','s16le',str(decoded)])
    import numpy as np
    # Bound memory for hour-long recordings; keep samples spread across the whole file.
    a=np.memmap(pcm,dtype='<i2',mode='r');b=np.memmap(decoded,dtype='<i2',mode='r');n=min(len(a),len(b));stride=max(1,n//1000000)
    a_sample=np.asarray(a[:n:stride],dtype=float);b_sample=np.asarray(b[:n:stride],dtype=float)
    corr=float(np.corrcoef(a_sample,b_sample)[0,1]) if n and np.std(a_sample)>1 else 0
    if not math.isfinite(corr) or corr<.97 or abs(len(a)-len(b))/16000>.15:raise SourceError('최종 뉴스 음성과 선택 녹음의 연결 검증에 실패했습니다.')
    notes+=['뉴스 기준일: '+settings['as_of'],'공식 발표는 발표 주체의 입장으로 구분하며 현재 사실의 독립 검증으로 확대하지 않습니다.','출력 전체 디코드·녹음 해시·발화 시계를 기술적으로 확인했습니다. 실제 청취 합격을 뜻하지 않습니다.']
    receipt={'file':str(output.resolve()),'sha256':digest(output),'audio_sha256':voice['audio_sha256'],'evidence_sha256':voice['evidence_sha256'],'settings_hash':voice['settings_hash'],'duration':total,'full_decode_passed':True,'audio_preserved':True,'audio_correlation':corr,'visuals':visuals,'quality_notes':notes}
    (directory/'render-receipt.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf-8');return receipt

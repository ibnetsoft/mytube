"""Full-frame licensed photography and normal-speed clips on the frozen voice clock."""
import json,math,re
from pathlib import Path
from PIL import Image,ImageDraw
from worker.news_fonts import font,font_directory
from worker.political_news_render import wrap
from worker.foreign_shorts_render import write_subtitles,ass_time,ass_text
from worker.foreign_shorts_source import SourceError,digest

def shot_schedule(plan,timeline,total,fps=30,transition=.3,subject_mode=False,explainer_mode=False):
    from worker.news_motion import enabled,overlay_data,validate as validate_motion
    motion=enabled(plan)
    assets={a['id']:a for a in plan['media_catalog']};result=[];visuals=[];previous=0;used={};last=None
    for i,(scene,edit) in enumerate(zip(plan['scenes'],plan['visual_edit'])):
        if edit['scene']!=i+1 or not 1<=len(edit['shots'])<=(12 if motion else 5):raise SourceError('자료화면 장면 연결을 확인하세요.')
        stop=round(timeline[i+1]['start']*fps) if i+1<len(timeline) else round(total*fps)
        frames=stop-previous;previous=stop;weights=[s.get('weight',1) for s in edit['shots']]
        if any(type(w) not in (int,float) or not math.isfinite(w) or not .5<=w<=2 for w in weights):raise SourceError('컷별 시간 가중치를 확인하세요.')
        remaining=frames;shots=[]
        for n,shot in enumerate(edit['shots']):
            a=assets[shot['asset_id']];f=remaining if n==len(weights)-1 else round(frames*weights[n]/sum(weights));remaining-=f;duration=f/fps
            handle=transition if i<len(plan['scenes'])-1 or n<len(weights)-1 else 0
            start=shot['start'];end=start+duration+handle
            if subject_mode:
                relations=('direct_subject','same_subject_archive','data_explanation','comparison_subject') if explainer_mode else ('direct_subject','same_subject_archive')
                if shot.get('relation') not in relations or not isinstance(shot.get('narration_anchor'),str) or len(shot['narration_anchor'])<4 or shot['narration_anchor'] not in scene['text'] or not shot.get('visible_subject') or not shot.get('composition'):raise SourceError('각 자료 컷이 실제 내레이션의 대상·행동과 직접 연결되어야 합니다.')
                if explainer_mode and ((a.get('authorship')=='source_bound_infographic/v1') != (shot.get('relation')=='data_explanation') or a.get('chart_scene',i+1)!=i+1):raise SourceError('해당 설명에 연결된 원본 그래프를 사용하세요.')
                if a['kind']=='video' and not a.get('sampled_windows'):raise SourceError('실제 표본으로 검토한 촬영 구간이 필요합니다.')
            intervals=used.setdefault(a['sha256'],[])
            if a.get('sampled_windows') and not any(w['start']==start and end<=w['end']+.02 for w in a['sampled_windows']):raise SourceError(f'장면 {i+1} 컷 {n+1} ({a["id"]}): 시작 {start:.3f}초 + 배정 {duration:.3f}초 + 전환 {handle:.1f}초가 실제 검토 구간 길이를 넘습니다.')
            if (not subject_mode and a['id']==last) or not 2<=duration<=16 or start<0 or (a['kind']=='image' and (intervals or start!=0)) or (a['kind']=='video' and (end>a['duration']+.02 or any(start<e and end>s for s,e in intervals))):raise SourceError('같은 화면·원본 구간의 반복 또는 전환 여유 구간 부족을 확인하세요.')
            if len(intervals)>=max(2,math.ceil(total/(3 if subject_mode else 12))):raise SourceError('특정 원본 영상의 과도한 반복을 줄이세요.')
            intervals.append((start,end));last=a['id']
            s={'asset_id':a['id'],'kind':a['kind'],'source_sha256':a['sha256'],'source_id':a['source_id'],'start':start,'duration':duration,'frames':f,'transition_handle':handle,'license':a['license'],'credit':a['credit']}
            if subject_mode:s.update({k:shot[k] for k in ['relation','narration_anchor','visible_subject','composition']})
            if motion and shot.get('overlay'):
                chart=overlay_data(plan,i,a,shot,duration);s['overlay']={**shot['overlay'],'source_sha256':chart['sha256'],'spec_sha256':chart['authored_spec_sha256']}
            shots.append(s);result.append((scene,a,s,i,n))
        visuals.append({'scene':i+1,'kind':'licensed_media','frames':frames,'duration':frames/fps,'shots':shots})
    if motion:validate_motion(plan,visuals,total)
    elif explainer_mode:
        graphic=sum(s['duration'] for _,a,s,_,_ in result if a.get('authorship')=='source_bound_infographic/v1')
        ceremony=sum(s['duration'] for _,a,s,_,_ in result if a.get('coverage')=='ceremony')
        naval=plan.get('analysis',{}).get('visual_subject_kind','naval')=='naval'
        if not .25<=graphic/total<=.60 or ceremony/total>.1001 or not any(a.get('coverage')=='underway' if naval else a.get('authorship')!='source_bound_infographic/v1' for _,a,_,_,_ in result):raise SourceError('실제 대상 자료와 정보 그래픽을 교차하고 그래프 25~60%·의식 10% 이하로 구성하세요.')
        if not any(a.get('chart_spec',{}).get('kind') in ('bars','lengths','dimensions') for _,a,_,_,_ in result):raise SourceError('원문 수치로 만든 정량 비교 그래프가 필요합니다.')
    return result,visuals

def render_smooth(plan,sources,settings,voice,audio,media,directory,run,check):
    directory=Path(directory);directory.mkdir(exist_ok=True);timeline=voice['timeline'];fps=30;transition=.3
    if len(plan['scenes'])!=len(timeline) or any(s['text']!=t['text'] for s,t in zip(plan['scenes'],timeline)) or digest(audio)!=voice['audio_sha256']:raise SourceError('확정 대본·녹음 연결이 다릅니다.')
    for a in plan['media_catalog']:
        if a.get('sampled_review',{}).get('usable') is not True or not a.get('full_decode_passed') or digest(a['file'])!=a['sha256']:raise SourceError('자료화면의 실제 파일·검토 연결을 확인하세요.')
    pcm=directory/'voice-check.pcm';run(['-y','-v','error','-i',str(audio),'-vn','-ac','1','-ar','16000','-f','s16le',str(pcm)])
    total=math.ceil(pcm.stat().st_size/32000*fps)/fps
    if not settings['target_seconds']*.9<=total<=settings['target_seconds']*1.1:raise SourceError('실제 내레이션 목표 분량을 확인하세요.')
    subject=settings.get('edit_profile') in ('subject_news_v1','explainer_news_v1')
    schedule,visuals=shot_schedule(plan,timeline,total,subject_mode=subject,explainer_mode=settings.get('edit_profile')=='explainer_news_v1');parts=[]
    for scene,a,s,i,n in schedule:
        check();part=directory/f'smooth-{i+1:02d}-{n+1:02d}.mp4';png=part.with_suffix('.png');overlay(png,scene,a,settings,i,title=i==0 if subject else i==0 and n==0,shot=s)
        f=s['frames']+round(s['transition_handle']*fps)
        args=['-y','-threads','1']+(['-loop','1'] if a['kind']=='image' else ['-ss',str(s['start'])])+['-i',a['file'],'-i',str(png)]
        graph=f'[0:v]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x05070c,setsar=1,fps={fps}[base];[base][1:v]overlay=0:0[out]'
        if plan.get('presentation')=='motion_overlay_v1' and s.get('overlay'):
            from worker.news_motion_overlay import layer
            chart=next(x for x in plan['media_catalog'] if x['id']==s['overlay']['asset_id']);folder=directory/f'overlay-{i+1:02d}-{n+1:02d}';folder.mkdir(exist_ok=True)
            info={**s['overlay'],'_cut_duration':s['duration'],'_credit':chart['credit'],'_source_dates':{source['id']:source.get('published_at') for source in sources},'_source_titles':{source['id']:source.get('title','') for source in sources},'_story_text':plan.get('title','')+' '+scene['text']}
            for frame_number in range(f):layer(chart['chart_spec'],info,frame_number/fps).save(folder/f'{frame_number:04d}.png')
            args+=['-framerate','30','-i',str(folder/'%04d.png')]
            graph=f'[0:v]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x05070c,setsar=1,fps={fps}[base];[base][2:v]overlay=0:0:format=auto[info];[info][1:v]overlay=0:0[out]'
        run(args+['-filter_complex_threads','1','-filter_complex',graph,'-map','[out]','-an','-frames:v',str(f),'-c:v','libx264','-threads','4','-preset','veryfast','-crf','20','-pix_fmt','yuv420p',str(part)],cwd=directory);parts.append(part)
    display_timeline=timeline
    if settings.get('edit_profile')=='explainer_news_v1':
        from worker.news_caption_numbers import screen_text
        display_timeline=[{**t,'text':screen_text(t['text'])} for t in timeline]
    captions(directory/'subtitles.ass',display_timeline,settings['language'],settings.get('font_scale',1))
    inputs=[];graph=[]
    for i,p in enumerate(parts):inputs+=['-threads','1','-i',str(p)];graph.append(f'[{i}:v]settb=AVTB,setpts=PTS-STARTPTS[v{i}]')
    current='v0';offset=0
    for i in range(1,len(parts)):
        offset+=schedule[i-1][2]['duration'];out=f'x{i}'
        graph.append(f'[{current}][v{i}]xfade=transition=fade:duration={transition}:offset={offset:.6f}[{out}]');current=out
    fonts=font_directory()[0].as_posix().replace(':',r'\:');graph.append(f"[{current}]ass=filename=subtitles.ass:fontsdir='{fonts}',fps=30[out]")
    out=directory/'final.mp4'
    run(['-y',*inputs,'-i',str(Path(audio).resolve()),'-filter_complex_threads','1','-filter_complex',';'.join(graph),'-map','[out]','-map',f'{len(parts)}:a:0','-c:v','libx264','-threads','4','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-t',str(total),'-movflags','+faststart',str(out)],cwd=directory)
    run(['-v','error','-i',str(out),'-map','0:v:0','-map','0:a:0','-f','null','-'])
    decoded=directory/'final-check.pcm';run(['-y','-v','error','-i',str(out),'-vn','-ac','1','-ar','16000','-f','s16le',str(decoded)])
    import numpy as np
    a=np.memmap(pcm,dtype='<i2',mode='r');b=np.memmap(decoded,dtype='<i2',mode='r');length=min(len(a),len(b));stride=max(1,length//1000000);corr=float(np.corrcoef(np.asarray(a[:length:stride],dtype=float),np.asarray(b[:length:stride],dtype=float))[0,1])
    if not math.isfinite(corr) or corr<.97 or abs(len(a)-len(b))/16000>.15:raise SourceError('확정 내레이션 보존 검증에 실패했습니다.')
    receipt={'file':str(out.resolve()),'sha256':digest(out),'audio_sha256':voice['audio_sha256'],'evidence_sha256':voice['evidence_sha256'],'settings_hash':voice['settings_hash'],'duration':total,'fps':fps,'font_scale':settings.get('font_scale',1),'edit_profile':settings['edit_profile'],'transition_seconds':transition,'full_decode_passed':True,'audio_preserved':True,'audio_correlation':corr,'visuals':visuals,'quality_notes':list(plan.get('quality_notes',[]))+['자료사진·자료영상은 원출처와 촬영 날짜를 표시하며 오늘 현장 영상으로 주장하지 않습니다.','원본 소리·음악 없이 ElevenLabs 확정 녹음, 30fps 정상 속도와 0.3초 디졸브를 사용했습니다.',('동일 원본 시간 구간의 재사용을 검사하고 각 컷의 실제 보도 대상·행동과 내레이션 연결을 검토했습니다.' if subject else '동일 원본 시간 구간 재사용과 연속 동일 자료 사용을 검사했습니다.')+' 표본 화면 검토는 전체 동작·청취 평가와 다릅니다.']}
    if plan.get('presentation')=='motion_overlay_v1':
        from worker.news_motion import validate as motion_metrics
        receipt.update(presentation='motion_overlay_v1',pacing=motion_metrics(plan,visuals,total))
    (directory/'render-receipt.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf-8');return receipt

def captions(path,timeline,language,scale=1):
    # Preserve words and exact utterance clocks, unlike fixed-character slide captions.
    write_subtitles(path,[],language,height=1080,width=1920,font_size=round(46*scale),margin_v=140 if scale>1 else 88)
    header=Path(path).read_text(encoding='utf-8');rows=[]
    measure=ImageDraw.Draw(Image.new('RGB',(2,2)));face=font(round(46*scale),language)
    for t in timeline:
        tokens=re.findall(r'\S+\s*',t['text']) if language=='ko' else list(t['text'])
        lines=[];line=''
        for token in tokens:
            if line and measure.textlength(line+token,font=face)>1640:lines.append(line);line=''
            line+=token
        if line:lines.append(line)
        groups=[lines[i:i+2] for i in range(0,len(lines),2)];total=sum(len(''.join(g)) for g in groups);start=t['start']
        for i,g in enumerate(groups):
            end=t['end'] if i==len(groups)-1 else start+(t['end']-t['start'])*len(''.join(g))/max(1,total)
            rows.append(f'Dialogue: 0,{ass_time(start)},{ass_time(end)},Default,,0,0,0,,'+r'\N'.join(ass_text(v.strip()) for v in g));start=end
    Path(path).write_text(header+'\n'.join(rows)+'\n',encoding='utf-8')

def source_identity(asset,shot=None):
    return (shot or {}).get('visible_subject') or asset.get('event_label','')

def overlay(path,scene,asset,settings,index,title=False,shot=None):
    im=Image.new('RGBA',(1920,1080));d=ImageDraw.Draw(im)
    scale=settings.get('font_scale',1);smooth=settings.get('edit_profile') in ('smooth_news_v1','subject_news_v1','explainer_news_v1')
    top=340 if scale>1 else 200
    for y in range(top):d.line((0,y,1920,y),fill=(0,0,0,round(170*(1-y/top))))
    for y in range(750,1080):d.line((0,y,1920,y),fill=(0,0,0,round(175*(y-750)/330)))
    f=lambda size:font(round(size*scale),settings['language'])
    if asset.get('authorship')=='source_bound_infographic/v1' and re.search(r'운용\s*절차.*나타내지',asset.get('chart_spec',{}).get('note','')):
        d.rectangle((64,774,1860,816),fill='#07131f')
    d.rounded_rectangle((64,32,670 if smooth else 300,94),radius=8,fill=(0,0,0,170))
    brand='AIR NEWS' if smooth else 'AIR SCIENCE'
    d.text((80,40),f'{brand}  /  {index+1:02d}',font=f(22),fill='#7de5ee')
    if smooth:d.text((1000,44),settings.get('as_of','')+(' 보도 기준' if settings.get('edit_profile') in ('subject_news_v1','explainer_news_v1') else ' 오전 기준'),font=f(22),fill='white')
    size=58 if title else 34;step=round((size+14)*scale)
    if asset.get('authorship')!='source_bound_infographic/v1':
        for n,line in enumerate(wrap(d,scene['headline'],f(size),1720)[:2]):d.text((64,118+n*step),line,font=f(size),fill='white',stroke_width=1,stroke_fill='black')
    label=('자료영상 ' if asset.get('depiction')=='archive_video' else '자료사진 ') +asset.get('date','') if asset.get('depiction') in ('archive_photo','archive_video') else '과학 시각화'
    if asset.get('depiction')=='data_graphic':label='자체 인포그래픽'
    if asset.get('event_label'):label+=' '+asset['event_label']
    if settings.get('presentation')=='motion_overlay_v1':
        from worker.news_dvids import display_credit
        date=asset.get('date','');date=date[:7] if asset.get('license')=='US-GOV-PD' else date
        identity=('자료영상 ' if asset.get('kind')=='video' else '자료사진 ')+date+' · '+source_identity(asset,shot)
        face=f(28)
        while d.textlength(identity,font=face)>1760 and face.size>30:face=font(face.size-1,settings['language'])
        d.rounded_rectangle((58,946,1862,1003),radius=8,fill=(0,0,0,190))
        d.text((72,950),identity,font=face,fill='white',stroke_width=1,stroke_fill='black')
        credit=asset.get('event_label','')+' · '+display_credit(asset);face=f(20)
        while d.textlength(credit,font=face)>1780 and face.size>23:face=font(face.size-1,settings['language'])
        d.text((64,1008),credit,font=face,fill='#e2e7ec',stroke_width=1,stroke_fill='black')
        if asset.get('license')=='US-GOV-PD':d.text((64,1054),'The appearance of U.S. Department of War (DoW) visual information does not imply or constitute DoW endorsement.',font=font(20,settings['language']),fill='#d4dce4',stroke_width=1,stroke_fill='black')
        im.save(path);return
    credit=label+'  ·  '+asset['credit']
    credit_lines=wrap(d,credit,f(22),1780)[:2]
    for n,line in enumerate(credit_lines):d.text((64,(970 if len(credit_lines)>1 else 1000)+n*40) if scale>1 else (64,1038),line,font=f(22),fill='#e2e7ec',stroke_width=1,stroke_fill='black')
    if asset.get('license')=='US-GOV-PD':d.text((64,1054),'The appearance of U.S. Department of War (DoW) visual information does not imply or constitute DoW endorsement.',font=font(20,settings['language']),fill='#d4dce4',stroke_width=1,stroke_fill='black')
    im.save(path)

def render(plan,sources,settings,voice,audio,media,directory,run,check=lambda:None):
    if settings.get('edit_profile') in ('smooth_news_v1','subject_news_v1','explainer_news_v1'):
        return render_smooth(plan,sources,settings,voice,audio,media,directory,run,check)
    directory=Path(directory);directory.mkdir(exist_ok=True);scenes=plan['scenes'];timeline=voice['timeline']
    if len(scenes)!=len(timeline) or any(s['text']!=t['text'] for s,t in zip(scenes,timeline)) or digest(audio)!=voice['audio_sha256']:raise SourceError('자료화면판의 확정 대본·녹음 연결이 다릅니다.')
    assets={a['id']:a for a in plan['media_catalog']}
    for a in assets.values():
        if a.get('sampled_review',{}).get('usable') is not True or not a.get('full_decode_passed') or digest(a['file'])!=a['sha256']:raise SourceError('사용할 자료화면의 실제 파일·검토 연결을 확인하세요.')
    pcm=directory/'voice-check.pcm';run(['-y','-v','error','-i',str(audio),'-vn','-ac','1','-ar','16000','-f','s16le',str(pcm)])
    total=math.ceil(pcm.stat().st_size/32000*24)/24
    if not settings['target_seconds']*.9<=total<=settings['target_seconds']*1.1:raise SourceError('실제 내레이션의 목표 분량을 확인하세요.')
    parts=[];visuals=[];previous=0
    for i,(scene,t,edit) in enumerate(zip(scenes,timeline,plan['visual_edit'])):
        stop=round(timeline[i+1]['start']*24) if i+1<len(scenes) else round(total*24);frames=stop-previous;previous=stop;shots=[]
        if edit['scene']!=i+1 or not edit['shots']:raise SourceError('자료화면 장면 연결이 다릅니다.')
        count=len(edit['shots']);remaining=frames
        for n,shot in enumerate(edit['shots']):
            check();a=assets[shot['asset_id']];f=remaining if n==count-1 else frames//count;remaining-=f;duration=f/24
            if not .5<=duration<=12 or a['kind']=='video' and shot['start']+duration>a['duration']+.05:raise SourceError('자료화면의 실제 길이와 편집 구간이 다릅니다.')
            name=f'shot-{i+1:02d}-{n+1:02d}';part=directory/(name+'.mp4');png=directory/(name+'.png');overlay(png,scene,a,settings,i,title=i==0 and n==0)
            args=['-y']+(['-loop','1'] if a['kind']=='image' else ['-ss',str(shot['start'])])+['-i',a['file'],'-i',str(png)]
            graph='[0:v]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x05070c,setsar=1,fps=24[base];[base][1:v]overlay=0:0[out]'
            args+=['-filter_complex',graph,'-map','[out]','-an','-frames:v',str(f),'-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p',str(part)]
            run(args,cwd=directory);parts.append(part);shots.append({'asset_id':a['id'],'kind':a['kind'],'source_sha256':a['sha256'],'source_id':a['source_id'],'start':shot['start'],'duration':duration,'frames':f,'license':a['license'],'credit':a['credit']})
        visuals.append({'scene':i+1,'kind':'licensed_media','frames':frames,'duration':frames/24,'shots':shots})
    concat=directory/'concat.txt';concat.write_text(''.join("file '"+p.name+"'\n" for p in parts),encoding='utf-8');captions(directory/'subtitles.ass',timeline,settings['language'])
    fonts=font_directory()[0].as_posix().replace(':',r'\:');out=directory/'final.mp4'
    run(['-y','-f','concat','-safe','0','-i',str(concat),'-i',str(Path(audio).resolve()),'-map','0:v:0','-map','1:a:0','-vf',"ass=filename=subtitles.ass:fontsdir='"+fonts+"'",'-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-t',str(total),'-movflags','+faststart',str(out)],cwd=directory)
    run(['-v','error','-i',str(out),'-map','0:v:0','-map','0:a:0','-f','null','-'])
    decoded=directory/'final-check.pcm';run(['-y','-v','error','-i',str(out),'-vn','-ac','1','-ar','16000','-f','s16le',str(decoded)])
    import numpy as np
    a=np.memmap(pcm,dtype='<i2',mode='r');b=np.memmap(decoded,dtype='<i2',mode='r');length=min(len(a),len(b));stride=max(1,length//1000000);x=np.asarray(a[:length:stride],dtype=float);y=np.asarray(b[:length:stride],dtype=float);corr=float(np.corrcoef(x,y)[0,1])
    if not math.isfinite(corr) or corr<.97 or abs(len(a)-len(b))/16000>.15:raise SourceError('자료화면판의 확정 내레이션 보존 검증에 실패했습니다.')
    receipt={'file':str(out.resolve()),'sha256':digest(out),'audio_sha256':voice['audio_sha256'],'evidence_sha256':voice['evidence_sha256'],'settings_hash':voice['settings_hash'],'duration':total,'full_decode_passed':True,'audio_preserved':True,'audio_correlation':corr,'visuals':visuals,'quality_notes':list(plan.get('quality_notes',[]))+['사진·과학 시각화의 원출처·크레딧을 표시했습니다. 과학 시각화는 실제 우주 촬영으로 표시하지 않습니다.','원본 자료의 음성·음악은 사용하지 않고 확정 한국어 내레이션을 보존했습니다.','원본 영상은 정상 속도입니다. 장면별 실제 자료화면 편집을 사용하며 설명 카드로 대체하지 않았습니다.']}
    (directory/'render-receipt.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf-8');return receipt

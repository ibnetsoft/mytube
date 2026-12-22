"""Full-frame licensed photography and normal-speed clips on the frozen voice clock."""
import json,math,re
from pathlib import Path
from PIL import Image,ImageDraw
from worker.news_fonts import font,font_directory
from worker.political_news_render import wrap
from worker.foreign_shorts_render import write_subtitles,ass_time,ass_text
from worker.foreign_shorts_source import SourceError,digest

def captions(path,timeline,language):
    # Preserve words and exact utterance clocks, unlike fixed-character slide captions.
    write_subtitles(path,[],language,height=1080,width=1920,font_size=46,margin_v=88)
    header=Path(path).read_text(encoding='utf-8');rows=[]
    measure=ImageDraw.Draw(Image.new('RGB',(2,2)));face=font(46,language)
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

def overlay(path,scene,asset,settings,index,title=False):
    im=Image.new('RGBA',(1920,1080));d=ImageDraw.Draw(im)
    for y in range(200):d.line((0,y,1920,y),fill=(0,0,0,round(155*(1-y/200))))
    for y in range(820,1080):d.line((0,y,1920,y),fill=(0,0,0,round(160*(y-820)/260)))
    f=lambda size:font(size,settings['language'])
    d.rounded_rectangle((64,44,300,85),radius=8,fill=(0,0,0,170));d.text((80,49),f'AIR SCIENCE  /  {index+1:02d}',font=f(22),fill='#7de5ee')
    size=58 if title else 34
    for n,line in enumerate(wrap(d,scene['headline'],f(size),1720)[:2]):d.text((64,110+n*(size+14)),line,font=f(size),fill='white',stroke_width=1,stroke_fill='black')
    label=('자료사진 '+asset.get('date','') if asset.get('depiction')=='archive_photo' else '과학 시각화') if settings['language']=='ko' else '資料写真' if asset.get('depiction')=='archive_photo' else '科学ビジュアライゼーション'
    credit=label+'  ·  '+asset['credit']
    d.text((64,1038),credit[:120],font=f(22),fill='#e2e7ec',stroke_width=1,stroke_fill='black')
    im.save(path)

def render(plan,sources,settings,voice,audio,media,directory,run,check=lambda:None):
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

"""Source-bound portrait edits. No synthesis, TTS or changes to the source recording."""
import hashlib
import json
import math
import subprocess
from pathlib import Path

import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

CONTRACT = 'shopping_editorial/v1'
PROFILE = ('Open within two seconds on actual product motion or a source-visible reveal and a short specific hook. '
 'Make the named SALES PRODUCT large; a host laptop/phone/monitor or its logo must not dominate an accessory opening. The host may be intentionally partial while the complete sales item stays readable. Remove empty source margins using reviewed crop bounds, never stretching geometry. '
 'Use a new cut for new information, not one long photo under several explanatory sentences. '
 'Keep factual caveats and uncertainty in quality notes; omit unsupported claims rather than narrating a disclaimer. '
 'New speech must be concise and conversational. Existing approved recordings may only be excerpted with explicit edit authorization; never resynthesize or change speed. '
 'Show a complete hero as well as meaningful details, preserve the selected variant, and close as soon as the point is made. '
 'Do not loop footage, fabricate demonstrations, force a cut quota, or extend to a target with empty holds. ')


def concise_profile(request):
    settings = (request.get('web_brief') or {}).get('shopping_automation') or {}
    return PROFILE if settings.get('source_strategy') == 'product_originals' else ''


def concise_policy(request):
    """Only new source-first shopping opts in; locked projects keep their clock."""
    brief=request.get('web_brief') or {}
    output=request.get('output_format') or {}
    if not concise_profile(request) or brief.get('existing_scenes') or output.get('mode','shorts')!='shorts':
        return None
    seconds=(brief.get('shopping_automation') or {}).get('target_seconds',30)
    return {'contract':'shopping_concise_edit/v1','hook_seconds':2,
            'max_hook_spoken_units':10,'max_spoken_units':max(30,round(seconds*5)),
            'target_seconds':seconds,'product_first':True,'repeat_to_fill':False}


def concise_script_task(request):
    policy=concise_policy(request)
    if not policy:return ''
    return ('\nExecutable concise edit policy: '+json.dumps(policy)+
        '. Start on the actual product, not a greeting, logo slate or generic introduction. '
        'The first scene must have screen_text containing one concrete short question or source-supported product point, '
        'target_duration_seconds between 1 and 2, and at most 10 spoken letters/digits excluding spaces and punctuation '
        '(a short phrase such as 노트북을 세우면?; choose words for THIS product, never copy this example). '
        'Put further explanation in following scenes. Each scene introduces a different visible detail or state; '
        'avoid repeating an utterance, repeating the hook as a closing explanation, or filler disclaimers. '
        'Total spoken letters/digits must fit max_spoken_units; this is a ceiling, never a quota. '
        'Do not speed up speech or fill the target with repeated footage/empty holds. '
        'Keep the first product silhouette large and complete, then reveal a meaningful source-visible detail. ')


def validate_concise_script(value,request,plan):
    policy=concise_policy(request)
    if not policy or not plan or plan.get('editorial_profile')!='concise_source/v1' or (plan.get('concise_edit') or {}).get('contract')!='shopping_concise_edit/v1':return
    scenes=value.get('scenes') or []
    if not scenes:raise ValueError('짧은 상품 편집의 첫 장면이 필요합니다.')
    compact=lambda s:''.join(c for c in str(s) if c.isalnum())
    first=scenes[0];spoken=[compact(b.get('text','')) for s in scenes for b in s.get('spoken_blocks',[])]
    hook=''.join(compact(b.get('text','')) for b in first.get('spoken_blocks',[]))
    labels=first.get('screen_text') or []
    if not isinstance(labels,list) or not labels or not all(isinstance(s,str) for s in labels) or not 1<=len(compact(''.join(labels)))<=24:
        raise ValueError('첫 2초에 즉시 읽히는 짧고 구체적인 상품 훅 screen_text가 필요합니다.')
    if len(hook)>policy['max_hook_spoken_units'] or hook.startswith(('안녕하세요','오늘은','오늘소개할','이번영상','제품을소개')):
        raise ValueError('첫 훅 발화는 인사·긴 설명 없이 10글자 이내로 줄이고 설명을 다음 씬에 배치하세요.')
    duration=first.get('target_duration_seconds')
    if type(duration) not in (int,float) or not math.isfinite(duration) or not 1<=duration<=2:
        raise ValueError('첫 상품 훅의 target_duration_seconds는 1~2초여야 합니다.')
    if sum(map(len,spoken))>policy['max_spoken_units']:
        raise ValueError(f"목표 {policy['target_seconds']}초의 설명량을 초과했습니다. 반복 조언을 빼고 발화 {policy['max_spoken_units']}글자 이내로 압축하세요.")
    utterances=[s for s in spoken if len(s)>=8]
    if len(utterances)!=len(set(utterances)):
        raise ValueError('같은 발화를 반복하지 말고 각 컷의 새로운 상품 정보만 설명하세요.')


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def studio_subject_box(path):
    """Conservative dark-pixel envelope only for neutral seamless studio photos.

    This is a framing hint, never a semantic product mask or permission to cut edges.
    Lifestyle backgrounds, pale products and uncertain borders return no hint.
    """
    with Image.open(path) as im:
        a=np.asarray(im.convert('RGB'));h,w=a.shape[:2]
    border=np.concatenate((a[:4].reshape(-1,3),a[-4:].reshape(-1,3),a[:, :4].reshape(-1,3),a[:, -4:].reshape(-1,3)))
    if np.percentile(border.min(axis=1),5)<220 or np.percentile(border.max(axis=1)-border.min(axis=1),95)>14:
        return None
    ys,xs=np.where(a.min(axis=2)<100)
    if len(xs)<w*h*.025:return None
    pad=max(24,round(min(w,h)*.035));x=max(0,int(xs.min())-pad);y=max(0,int(ys.min())-pad)
    right=min(w,int(xs.max())+pad+1);bottom=min(h,int(ys.max())+pad+1)
    if (right-x)*(bottom-y)<w*h*.08:return None
    return dict(x=x,y=y,width=right-x,height=bottom-y)


def validate_recipe(recipe):
    if recipe.get('contract') != CONTRACT or recipe.get('approved_excerpt_edit') is not True:
        raise ValueError('Explicit source-preserving excerpt authorization required')
    if sha(recipe['audio_source']) != recipe['audio_sha256']:
        raise ValueError('Original recording changed')
    excerpts = recipe['excerpts']
    if not excerpts or any(not 0 <= x['start'] < x['end'] <= recipe['audio_duration'] for x in excerpts):
        raise ValueError('Audio excerpt outside original recording')
    for x in excerpts:
        if not x.get('text') or not any(x['text'] == s['text'] and abs(x['start']-s['start']) < .05 and abs(x['end']-s['end']) < .05 for s in recipe['original_subtitles']):
            raise ValueError('Excerpt must preserve a complete source subtitle utterance')
    cursor=0
    for shot in recipe['shots']:
        if sha(shot['source']) != shot['sha256']:
            raise ValueError('Product source changed')
        if shot.get('kind') not in ('photo', 'video') or shot['end'] <= shot['start']:
            raise ValueError('Invalid source shot')
        if abs(shot['start']-cursor)>.001:
            raise ValueError('Visual timeline must be contiguous from the opening frame')
        cursor=shot['end']
        if shot['kind'] == 'video' and shot['end']-shot['start'] > shot['source_end']-shot['source_start']+.001:
            raise ValueError('Never loop or stretch native footage')
    return recipe


def font(size, bold=False):
    return ImageFont.truetype('C:/Windows/Fonts/malgunbd.ttf' if bold else 'C:/Windows/Fonts/malgun.ttf', size)


def centered(draw, text, y, size, fill, bold=True):
    f = font(size, bold); box = draw.textbbox((0, 0), text, font=f)
    if box[2]-box[0] > 930:
        return centered(draw, text, y, size-2, fill, bold)
    draw.text(((1080-box[2]+box[0])/2, y), text, font=f, fill=fill)


def composition(photo, shot, t, subtitles, duration):
    frame = Image.new('RGB', (1080, 1920), '#f1f2f3'); d = ImageDraw.Draw(frame)
    d.rectangle((0, 0, 1080, 430), fill='#111d27')
    d.text((76, 110), shot.get('eyebrow',''), font=font(30, True), fill='#a3bbb9')
    lines = shot['headline'].split('\n')
    for i, line in enumerate(lines):
        d.text((72, 175+i*94), line, font=font(74, True), fill='#ffffff')
    box = shot.get('crop')
    if box:
        x, y, w, h = box
        if min(x,y) < 0 or min(w,h) <= 0 or x+w > photo.width or y+h > photo.height:
            raise ValueError('Crop exceeds actual product pixels')
        photo = photo.crop((x,y,x+w,y+h))
    progress = min(1, max(0, (t-shot['start'])/(shot['end']-shot['start'])))
    # The whole reviewed crop stays inside the panel, including motion endpoints.
    limit = (1000, 1000) if shot['kind']=='video' else (1000, 1040)
    fit = ImageOps.contain(photo, limit, Image.Resampling.LANCZOS)
    scale = 0.96 + 0.04*progress if shot['kind']=='photo' else 1
    fit = fit.resize((round(fit.width*scale), round(fit.height*scale)), Image.Resampling.LANCZOS)
    frame.paste(fit, ((1080-fit.width)//2, 450+(1040-fit.height)//2))
    d = ImageDraw.Draw(frame)
    for i, word in enumerate(shot.get('points',[])[:3]):
        x = 72+i*318; active = i == shot.get('point', -1)
        d.rounded_rectangle((x, 1508, x+300, 1600), 22, fill='#244c49' if active else '#dce2e3')
        centered_x = x+150
        f=font(39, True); txt=f'{i+1:02}  {word}'; b=d.textbbox((0,0),txt,font=f)
        d.text((centered_x-(b[2]-b[0])/2,1524),txt,font=f,fill='white' if active else '#435459')
    current = next((s for s in subtitles if s['start'] <= t < s['end']), None)
    if current:
        text = current['text']; words = text.split(); lines=['']
        for word in words:
            test=(lines[-1]+' '+word).strip()
            if d.textlength(test,font=font(45,True)) > 900:lines.append(word)
            else:lines[-1]=test
        for i,line in enumerate(lines):centered(d,line,1652+i*66,45,'#17282f')
    d.rectangle((72, 1810, 1008, 1816),fill='#d0d9db')
    d.rectangle((72, 1810, 72+936*min(1,t/duration), 1816),fill='#337a71')
    return frame


def render(recipe, directory):
    validate_recipe(recipe); out=Path(directory); out.mkdir(parents=True,exist_ok=True)
    exe=imageio_ffmpeg.get_ffmpeg_exe(); rate=48000
    raw=subprocess.check_output([exe,'-v','error','-i',recipe['audio_source'],'-ac','1','-ar',str(rate),'-f','f32le','pipe:1'])
    source=np.frombuffer(raw,dtype='<f4'); parts=[]; subtitles=[]; cursor=0
    for i,x in enumerate(recipe['excerpts']):
        if i:parts.append(np.zeros(round(.17*rate),dtype='<f4'));cursor+=len(parts[-1])/rate
        part=source[round(x['start']*rate):round(x['end']*rate)].copy()
        # Preserve all utterance samples and internal pauses. No speed change or fade on speech.
        subtitles.append({'text':x['text'],'start':cursor,'end':cursor+len(part)/rate,'source_start':x['start'],'source_end':x['end']})
        parts.append(part);cursor=subtitles[-1]['end']
    pcm=np.concatenate(parts); frames=math.ceil((cursor+.08)*24); duration=frames/24
    pcm=np.pad(pcm,(0,max(0,round(duration*rate)-len(pcm))))
    (out/'narration.f32').write_bytes(pcm.tobytes())
    subprocess.run([exe,'-v','error','-y','-f','f32le','-ar',str(rate),'-ac','1','-i',str(out/'narration.f32'),'-c:a','pcm_s24le',str(out/'narration.wav')],check=True)
    video_readers={}; photos={}
    for i,s in enumerate(recipe['shots']):
        if s['kind']=='photo':photos[i]=Image.open(s['source']).convert('RGB')
        else:
            reader=imageio_ffmpeg.read_frames(s['source'],input_params=['-ss',str(s['source_start']),'-threads','2'],output_params=['-vf','fps=24','-threads','2'])
            metadata=next(reader);video_readers[i]=(reader,metadata['size'])
    cmd=[exe,'-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','1080x1920','-r','24','-i','pipe:0','-i',str(out/'narration.wav'),'-c:v','libx264','-preset','fast','-crf','19','-pix_fmt','yuv420p','-threads','3','-c:a','aac','-b:a','192k','-movflags','+faststart','-shortest',str(out/'final.mp4')]
    proc=subprocess.Popen(cmd,stdin=subprocess.PIPE,stderr=open(out/'render.log','wb')); contacts=[]
    try:
        for n in range(frames):
            t=n/24; index=next((i for i,s in enumerate(recipe['shots']) if s['start'] <= t < s['end']),len(recipe['shots'])-1);shot=recipe['shots'][index]
            if index in photos:im=photos[index]
            else:
                reader,size=video_readers[index];im=Image.frombytes('RGB',size,next(reader))
            frame=composition(im,shot,t,subtitles,duration)
            if n==0:frame.save(out/'cover.png')
            if n%24==0:contacts.append((t,frame.resize((270,480))))
            proc.stdin.write(frame.tobytes())
        proc.stdin.close();code=proc.wait(timeout=180)
        if code:raise RuntimeError('Portrait render failed; inspect render.log')
    finally:
        for reader,_ in video_readers.values():reader.close()
        if proc.poll() is None:proc.terminate()
    contact=Image.new('RGB',(1080,math.ceil(len(contacts)/4)*510),'#222222');d=ImageDraw.Draw(contact)
    for i,(t,im) in enumerate(contacts):
        x=i%4*270;y=i//4*510;contact.paste(im,(x,y));d.text((x+8,y+480),f'{t:.2f}s',fill='white')
    contact.save(out/'contact.jpg',quality=95)
    receipt={'contract':CONTRACT,'duration_seconds':duration,'width':1080,'height':1920,'fps':24,'frames':frames,'source_audio_sha256':recipe['audio_sha256'],'derived_audio_sha256':sha(out/'narration.wav'),'final_sha256':sha(out/'final.mp4'),'cover_sha256':sha(out/'cover.png'),'subtitles':subtitles,'shots':recipe['shots'],'quality_notes':['Seller footage is editorially re-used; no new usage or performance claims.','Original recording preserved; exact complete utterances excerpted without changing speed.','No paid voice review or external publishing.']}
    (out/'receipt.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf-8')
    return receipt

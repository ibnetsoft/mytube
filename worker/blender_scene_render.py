"""Bounded, cancellable Blender scene renderer with full output decode verification."""
from __future__ import annotations
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import time
from pathlib import Path
from worker.blender_story import validate_plan

CONTRACT='blender_scene/v1'
DIRECTOR_MODEL='gpt-6.3-astra'

def digest(path):return hashlib.sha256(Path(path).read_bytes()).hexdigest()

def ffmpeg_binary():
    configured=os.getenv('FFMPEG_PATH') or shutil.which('ffmpeg')
    if configured:return configured
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()

def blender_binary():
    candidates=[os.getenv('AIR_BLENDER_PATH'),shutil.which('blender'),
        'D:/AIRTools/Blender/blender-4.5.9-windows-x64/blender.exe']
    candidates.extend(str(p) for p in Path('C:/Program Files/Blender Foundation').glob('Blender */blender.exe'))
    for p in candidates:
        if p and Path(p).is_file():return str(Path(p).resolve())
    raise RuntimeError('블렌더 실행 파일을 찾을 수 없습니다. AIR_BLENDER_PATH를 확인해 주세요.')

def validate(spec):
    if spec.get('contract')!=CONTRACT:raise ValueError('Unsupported Blender contract')
    settings=spec['settings'];clock=spec['clock'];size=spec['size']
    story=settings.get('template')=='script_3d'
    if settings.get('capture') and not (story and settings.get('physical') and settings.get('cinema') and settings.get('cast')):
        raise ValueError('정밀 연기에는 배역과 영화 조명, 물리 효과가 필요합니다.')
    if story:
        context=settings.get('story')
        if settings.get('physical') and (not settings.get('cast') or not settings.get('cinema')):
            raise ValueError('인물 물리 효과에는 배역과 영화 조명이 필요합니다.')
        if (settings.get('director') is not True or not isinstance(context,dict)
            or not isinstance(context.get('current'),str) or not context['current'].strip()
            or len(json.dumps(context,ensure_ascii=False))>32000):raise ValueError('Missing or invalid script')
    elif settings.get('template') not in ('product_card','bar_chart') or settings.get('motion') not in ('hold','push_in'):raise ValueError('Unsupported scene template')
    if not isinstance(settings.get('title'),str) or not 1<=len(settings['title'])<=60:raise ValueError('Invalid title')
    if not story and (not isinstance(settings.get('facts'),str) or not 1<=len(settings['facts'])<=2000):raise ValueError('Invalid facts')
    if clock.get('fps') not in (24,25,30) or type(clock.get('frames')) is not int or not (2 if story else 1)<=clock['frames']<=clock['fps']*(60 if story else 15):raise ValueError('Invalid frame clock')
    if not math.isclose(clock.get('duration_seconds',-1),clock['frames']/clock['fps'],abs_tol=1e-6):raise ValueError('Invalid duration')
    if (size.get('width'),size.get('height')) not in ((1280,720),(720,1280)):raise ValueError('Invalid render dimensions')
    bars=settings.get('bars',[])
    if settings['template']=='bar_chart':
        if not isinstance(bars,list) or not 2<=len(bars)<=6:raise ValueError('Invalid bar count')
        for b in bars:
            if not isinstance(b.get('label'),str) or not 1<=len(b['label'])<=20 or type(b.get('value')) not in (float,int) or not math.isfinite(b['value']) or not 0<=b['value']<=1e9:raise ValueError('Invalid bar')
        if max(b['value'] for b in bars)<=0:raise ValueError('Empty chart')
    return spec

def fact_lines(spec):
    return [line.strip() for line in spec['settings']['facts'].splitlines() if line.strip()][:20]

def direction(spec,value=None):
    lines=fact_lines(spec)
    if value is None:
        if spec['settings'].get('director'):raise ValueError('Astra direction is required')
        value={'accent_hex':'#38BDF8','feature_indices':list(range(min(3,len(lines))))}
    if not isinstance(value,dict) or not re.fullmatch(r'#[0-9A-Fa-f]{6}',str(value.get('accent_hex',''))):raise ValueError('Invalid accent')
    indices=value.get('feature_indices')
    if not isinstance(indices,list) or not 1<=len(indices)<=3 or len(set(indices))!=len(indices) or any(type(i) is not int or not 0<=i<len(lines) for i in indices):raise ValueError('Invalid source fact selection')
    return {'accent_hex':value['accent_hex'],'feature_indices':indices}

def run_owned(command,directory,check=lambda:None,timeout=1800):
    with (directory/'process.log').open('a',encoding='utf-8') as log:
        process=subprocess.Popen(command,stdout=log,stderr=subprocess.STDOUT,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        started=time.monotonic()
        try:
            while process.poll() is None:
                check()
                if time.monotonic()-started>timeout:raise TimeoutError('장면 렌더링 제한 시간을 초과했습니다.')
                time.sleep(.4)
            if process.returncode:raise RuntimeError('장면 제작 도구가 실패했습니다. 워커의 작업 로그를 확인해 주세요.')
            check()
        finally:
            if process.poll() is None:
                if os.name=='nt':subprocess.run(['taskkill','/PID',str(process.pid),'/T','/F'],capture_output=True,creationflags=subprocess.CREATE_NO_WINDOW)
                else:process.kill()
                process.wait(timeout=15)

def render(spec,directory,image=None,director=None,check=lambda:None,recording=None):
    from PIL import Image,ImageOps
    validate(spec);directory=Path(directory).resolve();directory.mkdir(parents=True,exist_ok=True)
    frames=directory/'frames';frames.mkdir(exist_ok=True)
    # Attempts use separate directories; never encode leftovers from an earlier render.
    if any(frames.iterdir()):raise ValueError('A fresh Blender frame directory is required')
    original=None
    if spec['settings']['template']=='product_card':
        if not image or not Path(image).is_file():raise ValueError('Original product image required')
        original=digest(image)
        if original!=spec.get('source_sha256'):raise ValueError('Product source SHA changed')
        with Image.open(image) as im:
            if im.width*im.height>36_000_000:raise ValueError('Product image is too large')
            ImageOps.exif_transpose(im).convert('RGB').save(directory/'product.png')
    font=next((str(p) for p in [Path(os.getenv('AIR_BLENDER_FONT','C:/Windows/Fonts/malgun.ttf')),Path('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')] if p.is_file()),None)
    story=spec['settings']['template']=='script_3d'
    if not story and not font:raise ValueError('A readable scene font is required')
    duel=spec['settings'].get('duel',False)
    selected=validate_plan(director,spec['clock']['frames'],spec['settings'].get('cast'),duel) if story else direction(spec,director)
    if duel:
        from worker.blender_duel import compile_duel
        selected=compile_duel(selected,spec['settings']['cast'])
    data={**spec,'direction':selected,'fact_lines':[] if story else fact_lines(spec),'directory':str(directory),'font':font,'image':str(directory/'product.png')}
    if story and spec['settings'].get('cast'):
        from worker import blender_actor
        data['performers']=blender_actor.prepare(spec,recording,directory,check)
        if spec['settings'].get('capture'):
            from worker.blender_capture import tracks,MOTION_CREDIT
            credits=[v['scan']['credit'] for v in data['performers'].values() if v.get('scan')]
            if duel:
                data['tracks']=tracks(blender_actor.library()/'capture-v1',selected['exchanges'],spec['clock']['frames'])
                credits.append(MOTION_CREDIT)
            data['credits']=' '.join(credits)
    plan=directory/'scene-spec.json';plan.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')
    run_owned([blender_binary(),'--background','--factory-startup','--disable-autoexec','--threads','4','--python-exit-code','1','--python',str(Path(__file__).with_name('blender_scene_program.py')),'--',str(plan)],directory,check,timeout=5400 if story else 1800)
    expected=spec['clock']['frames'];files=sorted(frames.glob('frame-*.png'))
    if len(files)!=expected:raise ValueError('Blender did not produce the exact frame count')
    for number,file in enumerate(files,1):
        if file.name!=f'frame-{number:04d}.png':raise ValueError('Blender frame sequence has a gap')
        with Image.open(file) as im:
            if im.size!=(spec['size']['width'],spec['size']['height']):raise ValueError('Blender frame size changed')
    output=directory/'scene.mp4'
    credit=['-metadata','comment='+data['credits']] if data.get('credits') else []
    run_owned([ffmpeg_binary(),'-v','error','-y','-framerate',str(spec['clock']['fps']),'-start_number','1','-i',str(frames/'frame-%04d.png'),'-frames:v',str(expected),'-an','-c:v','libx264','-threads','2','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart',*credit,str(output)],directory,check)
    decoded=directory/'decoded.framemd5'
    run_owned([ffmpeg_binary(),'-v','error','-xerror','-i',str(output),'-map','0:v:0','-an','-f','framemd5',str(decoded)],directory,check)
    rows=[line for line in decoded.read_text().splitlines() if line and not line.startswith('#')]
    if len(rows)!=expected:raise ValueError('Decoded output frame count changed')
    receipt={'contract':CONTRACT,'sha256':digest(output),'file_size':output.stat().st_size,'full_decode_passed':True,
        'generated_audio_used':False,'frames':expected,'fps':spec['clock']['fps'],'duration_seconds':expected/spec['clock']['fps'],**spec['size'],
        'source_sha256':original,'spec_sha256':digest(plan),'blend_sha256':digest(directory/'scene.blend'),
        'director_model':DIRECTOR_MODEL if spec['settings'].get('director') else None,'visual_review':'not_reviewed'}
    if story:
        receipt['storyboard']={'intent':selected['intent'],'shots':[{'start':s['start'],'action':s['action']} for s in selected['shots']]}
        if 'performers' in data:
            receipt['performance']=blender_actor.receipt(spec,data['performers'],selected)
            if spec['settings'].get('capture'):
                info=json.loads((directory/'capture.json').read_text())
                if (info['frames']!=expected or info['motion_frames']!=(expected if duel else 0)
                    or [row['role'] for row in info['actors']]!=[a['role'] for a in selected['actors']]
                    or any(row['channels']<40 or ('scan' in data['performers'][row['role']] and row['registered']<100)
                           for row in info['actors'])):
                    raise ValueError('정밀 연기 검증 실패')
                receipt['performance']['capture']=dict(info,credits=data['credits'])
            if spec['settings'].get('physical'):
                report=json.loads((directory/'physics.json').read_text())
                if report['frames']!=expected or len(report['actors'])!=len(data['performers']):
                    raise ValueError('인물 물리 프레임 검증 실패')
                receipt['performance']['physics']=report
            if duel:
                receipt['performance']['exchanges']=json.loads((directory/'choreography.json').read_text())
            if receipt['performance']['phonetic']:
                review=directory/'review.mp4'
                run_owned([ffmpeg_binary(),'-v','error','-nostdin','-i',str(output),'-i',str(directory/'speech.wav'),
                           '-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','96k',
                           '-movflags','+faststart',str(review)],directory,check)
                receipt['review_sha256']=digest(review)
    (directory/'render-receipt.json').write_text(json.dumps(receipt,indent=2),encoding='utf-8')
    return output,receipt

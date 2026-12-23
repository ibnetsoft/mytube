"""Trusted, versioned actor library and recording-bound phonetic cues."""
import hashlib
import json
import math
import os
from pathlib import Path
import wave
from array import array

MODELS={
    'mei_casual':'8f4a07abd526c5bbd06ecedeea939ef493d513deeb49861d26b59a6ab5ae4e36',
    'kenji_formal':'7246b4e2c7d1579fce6b53f223d133109a98c0243fda619a983f069460ecfe53',
    'emma_casual':'dc825893bdb47fa25fe3017ab0c923018b57003a7d734a5206366fb95036769a',
    'james_formal':'fd83451d515bec36c37d708bda48ef794e0bc31e47dfe5d2769837e0df29c30e',
    'sophia_formal':'329af2fbc680355ac09488a4eedae15650ad0a6b48e71aef304129aed2e170a3',
    'aisha_formal':'523b302d8278f41eec63931763cd7fee98ad566bce498761d4f2cdae041897a6',
    'marcus_formal':'0c8f874406273ca34df4c246ffc609ebf35b4d424911316ecf0154f7f07135d5',
    'arjun_smart':'1112221255e1da4da05b5200f314694c98e37988f00937048a5cea1327debd32'
}

def checksum(path):
    with Path(path).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()

def library():
    return Path(os.environ.get('AIR_BLENDER_ACTORS','D:/AIRTools/Blender/AIRActors-v1'))

def actors_for(spec):
    cast=spec['settings'].get('cast')
    if not isinstance(cast,list) or not 1<=len(cast)<=3:raise ValueError('배역은 1~3명으로 지정해 주세요.')
    actors={}
    for a in cast:
        name=a['role'];model=a['model']
        scan=model=='jun_scan'
        if scan:model='james_formal'
        if not isinstance(name,str) or not name.strip() or len(name)>64 or name in actors or model not in MODELS:
            raise ValueError('배역과 인물 모델을 확인해 주세요.')
        if any(m['sha256']==MODELS[model] for m in actors.values()):raise ValueError('다른 배역에 같은 얼굴을 쓸 수 없습니다.')
        path=library()/(model+'.glb')
        if not path.is_file() or checksum(path)!=MODELS[model]:raise ValueError('등록된 3D 인물 모델과 파일이 일치하지 않습니다.')
        actors[name]=dict(model=a['model'],path=str(path.resolve()),sha256=MODELS[model],mouth=[])
        if scan:
            from worker.blender_capture import verified,CREDIT
            if not spec['settings'].get('capture'):raise ValueError('스캔 배역에는 정밀 연기가 필요합니다.')
            root=library()/'capture-v1'
            actors[name]['scan']=dict(mesh=verified(root,'Head.fbx'),albedo=verified(root,'lambertian.jpg'),credit=CREDIT)
        if spec['settings'].get('cinema'):
            folder=library()/'cinema-v1'
            tex=folder/(model+'-detail.png')
            actors[name].update(detail=str(tex.resolve()),detail_sha256=checksum(tex),
                                projection=json.loads((folder/(model+'.json')).read_text()))
    return actors

def mouth_frames(clock,lines,cues,levels):
    frames=clock['frames'];fps=clock['fps']
    result={}
    for line in lines:
        role=line.get('actor')
        if not role:continue
        start,end=line['start'],line['end']
        if not 1<=start<=end<=frames:raise ValueError('대사 시간표가 장면 범위를 벗어났습니다.')
        track=result.setdefault(role,[])
        before=len(track)
        for f in range(start,end+1):
            t=(f-.5)/fps
            shape=next((c['value'] for c in cues if c['start']<=t<c['end']),'X')
            if levels[f-1]>.002 and shape in 'ABCDEFGH':
                track.append([f,shape,round(min(1,.5+levels[f-1]*9),3)])
        if not any(s[1] in 'BCDEFGH' for s in track[before:]):
            raise ValueError(f'{start}프레임 대사의 발음 구간을 확인할 수 없습니다.')
    return result

def prepare(spec,original,directory,check):
    from worker.blender_scene_render import run_owned,ffmpeg_binary
    actors=actors_for(spec)
    lines=spec['settings']['story']['lines']
    if not any(l.get('actor') for l in lines):return actors
    if not original or checksum(original)!=spec['recording']['sha256']:
        raise ValueError('확정 녹음 검증값이 다릅니다.')
    clock=spec['clock']
    wav=directory/'speech.wav'
    run_owned([ffmpeg_binary(),'-v','error','-nostdin','-protocol_whitelist','file,pipe',
               '-ss',str(clock['start_seconds']),'-i',str(original),'-t',str(clock['duration_seconds']),
               '-map','0:a:0','-ac','1','-ar','16000','-c:a','pcm_s16le',str(wav)],directory,check)
    with wave.open(str(wav)) as w:
        samples=array('h',w.readframes(w.getnframes()))
    if len(samples)/16000<clock['duration_seconds']-.075:raise ValueError('확정 녹음이 장면보다 짧습니다.')
    levels=[]
    for f in range(clock['frames']):
        chunk=samples[round(16000*f/clock['fps']):round(16000*(f+1)/clock['fps'])]
        levels.append(math.sqrt(sum(v*v for v in chunk)/max(1,len(chunk)))/32768)
    from worker.blender_korean import korean_tracks
    aligned=korean_tracks(lines,samples,clock,levels,library()/'cinema-v1',check) if spec['settings'].get('cinema') else {}
    cues=None
    for i,line in enumerate(lines):
        role=line.get('actor')
        if not role:continue
        if role not in actors:raise ValueError('대사에 연결된 배우가 없습니다.')
        if not 1<=line['start']<=line['end']<=clock['frames']:raise ValueError('대사 시간표 오류')
        if i in aligned:
            keys=aligned[i]
            actors[role]['korean_lines']=actors[role].get('korean_lines',0)+1
        else:
            if cues is None:
                out=directory/'phonetic.json'
                run_owned([str(library()/'rhubarb/rhubarb.exe'),'-q','-r','phonetic','-f','json','-o',str(out),str(wav)],directory,check,timeout=240)
                cues=json.loads(out.read_text(encoding='utf-8'))['mouthCues']
            keys=mouth_frames(clock,[line],cues,levels)[role]
        actors[role]['mouth'].extend(keys)
    return actors

def receipt(spec,actors,plan):
    return dict(contract='blender_cast/v1',audio_id=(spec.get('recording') or {}).get('id'),
                audio_sha256=(spec.get('recording') or {}).get('sha256'),
                speech_id=(spec.get('recording') or {}).get('speech_id'),
                phonetic=any(a['mouth'] for a in actors.values()),
                cinema=bool(spec['settings'].get('cinema')),
                roles=[dict(role=k,model=v['model'],model_sha256=v['sha256'],speaking_frames=len(v['mouth']),
                            detail_sha256=v.get('detail_sha256'),korean_lines=v.get('korean_lines',0),
                            moves=[b['move'] for b in next(p for p in plan['actors'] if p['role']==k)['beats']])
                       for k,v in actors.items()])

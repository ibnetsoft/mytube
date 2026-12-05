"""Decode actual dialogue MP4s; distinguish pixel/timing evidence from visual approval."""
from pathlib import Path
import hashlib
import json
import subprocess
import sys

import cv2
import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT=Path(__file__).resolve().parents[1]
OUT=Path(sys.argv[1]).resolve()
if not OUT.is_relative_to(ROOT/'output'):raise ValueError('Dedicated local output required')
REVIEW=Path(sys.argv[2]).resolve() if len(sys.argv)>2 else OUT
if not REVIEW.is_relative_to(ROOT/'output'):raise ValueError('Dedicated review output required')
REVIEW.mkdir(parents=True,exist_ok=True)
def read(name):return json.loads((OUT/name).read_text(encoding='utf-8'))
d,plan,states=read('input.json'),read('plan.json'),read('frame-states.json')
files=read('asset-map.json');native=read('job-result.json')['payload']['native_result']
assert native['decode']['passed'] and native['decode']['full_video_decode'] and native['decode']['sync_offset_samples']==0
audio=np.fromfile(OUT/'assets/dialogue.f32le',dtype='<f4')
retained=[]
for i,source in enumerate(d['originals']):
    original=Path(source['path']);assert hashlib.sha256(original.read_bytes()).hexdigest()==source['sha256']
    raw=subprocess.check_output([imageio_ffmpeg.get_ffmpeg_exe(),'-v','error','-i',str(original),'-f','f32le','-ar','48000','-ac','1','-'])
    samples=np.frombuffer(raw,dtype='<f4');left,right=source['retained_samples']
    start=round(d['project']['project_payload']['subtitles'][i]['start']*48000)
    assert np.array_equal(audio[start:start+right-left],samples[left:right]),'Retained speech samples changed'
    retained.append({'sha256':source['sha256'],'retained_pcm_bit_identical':True,'sample_range':[left,right]})
first,second=d['originals'];start2=round(d['project']['project_payload']['subtitles'][1]['start']*48000)
gap=start2+second['activity_samples'][0]-second['retained_samples'][0]-(first['activity_samples'][1]-first['retained_samples'][0])
assert gap==8000
templates={f['character']:{pose:np.array(Image.open(files[f['key']+'-'+pose]).convert('RGB'))[f['box'][1]:f['box'][3],f['box'][0]:f['box'][2]].astype(float)for pose in ['closed','half','open']}for f in d['faces']}
results={f['character']:{'pose_errors':[],'outside_speech_nonclosed':[],'pose_counts':{p:0 for p in ['closed','half','open']},'max_roi_mae':0}for f in d['faces']}
cap=cv2.VideoCapture(str(OUT/'scene8-saved-dialogue-native-24fps.mp4'))
assert cap.get(cv2.CAP_PROP_FPS)==24 and int(cap.get(cv2.CAP_PROP_FRAME_COUNT))==d['frames']
assert (int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)),int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)))==(1920,1080)
contacts=[]
for i,state in enumerate(states):
    ok,bgr=cap.read();assert ok
    rgb=cv2.cvtColor(bgr,cv2.COLOR_BGR2RGB)
    for f in d['faces']:
        character=f['character'];box=f['box'];actual=rgb[box[1]:box[3],box[0]:box[2]].astype(float)
        wanted=next(o['pose']for o in state['overlays']if o.get('character')==character)
        nearest=min(templates[character],key=lambda p:np.mean((actual-templates[character][p])**2))
        result=results[character];result['max_roi_mae']=max(result['max_roi_mae'],float(np.mean(abs(actual-templates[character][wanted]))));result['pose_counts'][nearest]+=1
        if nearest!=wanted:result['pose_errors'].append({'frame':i,'expected':wanted,'actual':nearest})
        face=next(v for v in plan['cuts'][0]['animation']['faces']if v['character']==character)
        if not any(r['start']<=i<r['end']for r in face['ranges']) and nearest!='closed':result['outside_speech_nonclosed'].append(i)
    if i in [0,12,24,48,72,96,112,132,156,180,202]:
        crop=Image.fromarray(rgb).crop((45,40,605,1010));crop.thumbnail((168,291));contacts.append((i,crop))
assert not cap.read()[0];cap.release()
font=ImageFont.truetype('C:/Windows/Fonts/malgun.ttf',17)
sheet=Image.new('RGB',(len(contacts)*172,325),'#202020');draw=ImageDraw.Draw(sheet)
for j,(frame,img)in enumerate(contacts):sheet.paste(img,(j*172,30));draw.text((j*172+4,4),str(frame),font=font,fill='white')
sheet.save(REVIEW/'decoded-dialogue-review.jpg',quality=96)
result={'frames_decoded':len(states),'fps':'24/1','dimensions':[1920,1080],'decode':native['decode'],'characters':results,
        'retained_voice_samples':retained,'estimated_speech_gap_samples':gap,'sample_rate':48000,'gap_estimation_resolution_ms':10,
        'actual_saved_dialogue':True,'new_tts_calls':0,'production_approved':False,'visual_quality_user_approval':'PENDING',
        'quality_limit':'Amplitude HOLD 3 poses, no phoneme recognition. RMS onset/end are estimates; original recordings preserved.',
        'half_pose':d.get('half_pose','inherited reviewed opacity-blended half pose')}
(REVIEW/'dialogue-qa.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
assert all(not r['pose_errors']and not r['outside_speech_nonclosed']and r['max_roi_mae']<5 for r in results.values()),results
print('PASS actual decoded mouth poses, two speakers, closed listening/silence, original retained samples, CFR and audio sync')

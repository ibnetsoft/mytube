"""Prepare a local excerpt from existing saved dialogue and reviewed popup pixels.

No generation, storage upload, original overwrite, or production approval.
"""
from pathlib import Path
import hashlib
import json
import math
import shutil
import subprocess
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.io import wavfile
import imageio_ffmpeg

ROOT = Path(__file__).resolve().parents[1]
SOURCE = Path('C:/Projects/에어스튜디오/LongformGenerator/output/3445-scene08-09-face-motion-20261203')
OUT = Path(sys.argv[1]).resolve()
REPAIR_HALF = len(sys.argv) > 2 and sys.argv[2] == '--repair-half'
if len(sys.argv) > 2 and not REPAIR_HALF:
    raise ValueError('Unsupported preparation option')
if not OUT.is_relative_to(ROOT / 'output'):
    raise ValueError('Dedicated local output required')
OUT.mkdir(parents=True, exist_ok=False)
ASSETS = OUT / 'assets'
ASSETS.mkdir()
sys.path.insert(0, str(ROOT / 'worker'))
from ae_mouth import amplitude_cues


def read(name): return json.loads((SOURCE / name).read_text(encoding='utf-8-sig'))
def sha(path): return hashlib.sha256(Path(path).read_bytes()).hexdigest()
def write(name, value): (OUT / name).write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')


timeline, bindings, reviews = read('timeline.json'), read('face-motion-bindings.json'), read('quality-notes.json')
project = read('before-project.json')
assert project['id'] == timeline['project_id']
source = SOURCE / 'scene-8.png'
assert sha(source) == timeline['scenes'][0]['atlas_sha256'] == bindings[0]['input']['source_sha256']
native = SOURCE / 'scene-8-face-motion-native.mp4'
assert sha(native) == reviews['checks'][0]['sha256']
shutil.copyfile(source, ASSETS / 'source.png')
all_assets = read('before-assets.json')
image = next(a for a in all_assets if a.get('metadata', {}).get('sha256') == sha(source))
# The historic query projection omitted project_id; its enclosing receipt is
# bound to the exact project above. This is local data, never a database write.
image = {**image, 'project_id': project['id']}
matches, saved = read('audio-matches.json'), read('exact-audio-assets.json')
rows, pieces, originals = [], [], []
for index in range(2):
    match = matches[index]
    row = next(r for r in project['project_payload']['subtitles'] if r.get('id') == match['row_id'])
    asset = next(a for a in saved if a['id'] == match['asset_id'])
    path = SOURCE / f'audio-8-{index}.mp3'
    assert match['matching_recording'] and row['text'] == match['text'] == asset['metadata']['text']
    assert row['voice_id'] == asset['metadata']['voice_id']
    assert sha(path) == match['sha256'] == asset['metadata']['sha256']
    raw = subprocess.check_output([imageio_ffmpeg.get_ffmpeg_exe(), '-v', 'error', '-i', str(path), '-f', 'f32le', '-ac', '1', '-ar', '48000', '-'])
    pcm = np.frombuffer(raw, dtype='<f4').copy()
    windows = [float(np.sqrt(np.mean(pcm[i:i+480] ** 2))) for i in range(0, len(pcm), 480)]
    threshold = max(.0005, max(windows) * .015)
    active = np.flatnonzero(np.array(windows) >= threshold)
    assert len(active) > 10, 'No usable actual speech samples'
    onset, ending = int(active[0]) * 480, min(len(pcm), (int(active[-1])+1)*480)
    # Only external silence in a versioned technical derivative is shortened.
    # Originals, speed, words, and all internal samples remain untouched.
    left, right = max(0, onset-960), min(len(pcm), ending+960)
    pieces.append({'pcm':pcm[left:right], 'onset':onset-left, 'ending':ending-left})
    rows.append({**row, 'editor_parent_index':19+index})
    originals.append({'path':str(path), 'sha256':sha(path), 'asset_id':asset['id'], 'decoded_samples':len(pcm),
                      'retained_samples':[left,right], 'activity_samples':[onset,ending],
                      'activity_method':'10ms RMS estimate, not phoneme recognition or listening approval', 'threshold':threshold})
gap = 8000  # Four 24fps frames at 48kHz, including retained external silence.
second_start = pieces[0]['ending'] + gap - pieces[1]['onset']
assert second_start >= len(pieces[0]['pcm'])
total = second_start + len(pieces[1]['pcm']) + 6000
count = math.ceil(total/2000)
pcm = np.zeros(count*2000, dtype='<f4')
for index, start in enumerate([0, second_start]):
    pcm[start:start+len(pieces[index]['pcm'])] = pieces[index]['pcm']
    rows[index].update(start=start/48000, end=(start+len(pieces[index]['pcm']))/48000)
    for k in ['start_num','end_num','start_time','end_time']:
        rows[index].pop(k, None)
pcm.tofile(ASSETS/'dialogue.f32le')
wavfile.write(ASSETS/'dialogue.wav', 48000, pcm)
recording_timeline = {i:{'text':r['text'],'voice_id':r['voice_id'],'speaker':r['dialogue_speaker'],'start':r['start'],'end':r['end']} for i,r in enumerate(rows)}
audio = {'id':'local-r4-saved-dialogue-excerpt', 'project_id':project['id'], 'asset_type':'other','status':'uploaded',
         'metadata':{'contract':'scene_editor_recording/v1','sha256':sha(ASSETS/'dialogue.wav'),
                     'duration_seconds':len(pcm)/48000,'row_timeline':recording_timeline,
                     'scene_clocks':{8:{'start':0,'end':len(pcm)/48000}},'qualification':'local_technical_derivative',
                     'parent_recordings':originals}}
project['project_payload']['subtitles'] = rows
project['project_payload']['lipsync'] = {'enabled':True}
frame_meta, files = [], {'source':str(ASSETS/'source.png')}
cap = cv2.VideoCapture(str(native))
for key in ['seojin','dogyeom']:
    info = reviews['checks'][0]['faces'][key]
    cue = next(c for c in bindings[0]['receipt']['cues'] if c['mode']=='editor_mouth_motion' and c['character']==('서진' if key=='seojin' else '도겸'))
    assert cue['source_sha256'] == sha(source) and cue['render_review']['passed'] is True
    box = info['mouth_box']
    for pose in ['closed','half','open']:
        if pose == 'closed':
            cap.set(cv2.CAP_PROP_POS_FRAMES, info['state_review_frames']['closed'])
            ok, frame = cap.read(); assert ok
            crop = Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)).crop(tuple(box)).convert('RGBA')
        else:
            path = SOURCE/'patches'/f'{key}-mouth-{pose}-from-native-scene8.png'
            assert sha(path) == cue['patches'][['closed','half','open'].index(pose)]
            crop = Image.open(path).convert('RGBA')
            if pose == 'half' and REPAIR_HALF:
                # The inherited 55% opacity half pose has doubled lip outlines.
                # Version a local repair candidate from the same reviewed open
                # pixels: one monotonic vertical remap, no alpha blend of poses.
                opened = Image.open(SOURCE/'patches'/f'{key}-mouth-open-from-native-scene8.png').convert('RGBA')
                pixels = np.array(opened)
                h,w = pixels.shape[:2]
                yy,xx = np.mgrid[:h,:w].astype(np.float32)
                mapped_y = yy + .45*(h-1)/(2*np.pi)*np.sin(2*np.pi*(yy/(h-1)-.5))
                # First/last rows and side borders remain source-identical.
                envelope = np.sin(np.pi*xx/(w-1))**2
                crop = Image.fromarray(cv2.remap(pixels,xx,yy+(mapped_y-yy)*envelope,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE))
                repaired = np.array(crop)
                assert np.array_equal(repaired[[0,-1]],pixels[[0,-1]])
                assert np.array_equal(repaired[:,[0,-1]],pixels[:,[0,-1]])
        assert crop.size == (box[2]-box[0],box[3]-box[1])
        patch = Image.new('RGBA',(1920,1080));patch.paste(crop,(box[0],box[1]))
        name = f'{key}-{pose}';patch.save(ASSETS/(name+'.png'));files[name]=str(ASSETS/(name+'.png'))
    row = next(r for r in rows if r['dialogue_speaker']==cue['character'])
    cues = amplitude_cues((np.clip(pcm,-1,1)*32767).astype(np.int16).tolist(), [row], start=0,duration=len(pcm)/48000,fps=24,sample_rate=48000)
    frame_meta.append({'character':cue['character'],'key':key,'box':box,'row':rows.index(row),
                       'keys':[{'frame':round(c['at_seconds']*24),'pose':c['pose']}for c in cues],
                       'receipt':cue})
cap.release()
write('input.json', {'project':project,'scenes':[{'scene_number':8}],'image':image,'recording':{'audio':audio,'timeline':recording_timeline,'clocks':audio['metadata']['scene_clocks']},'frames':count,'faces':frame_meta,'files':files,
                    'pcm':{'sampleRate':48000,'sampleCount':len(pcm),'sha256':sha(ASSETS/'dialogue.f32le')},
                    'gap_samples':gap,'gap_basis':'Estimated actual speech offset/onset, existing silence counted; local derivative only',
                    'source_sha256':sha(source),'originals':originals,
                    'half_pose':'local monotonic-remap repair candidate from existing open pixels; visual approval required' if REPAIR_HALF else 'inherited reviewed opacity-blended half pose',
                    'approval':'Prior artwork/pose review is provenance, not approval of any new derivative or repair candidate'})
font=ImageFont.truetype('C:/Windows/Fonts/malgun.ttf',21)
sheet=Image.new('RGB',(1200,560),'#222');draw=ImageDraw.Draw(sheet)
base=Image.open(source).convert('RGBA')
for i,f in enumerate(frame_meta):
    b=f['box'];region=(b[0]-65,b[1]-130,b[2]+65,b[3]+45)
    for j,pose in enumerate(['closed','half','open']):
        img=Image.alpha_composite(base,Image.open(files[f['key']+'-'+pose]).convert('RGBA')).crop(region)
        img.thumbnail((380,230));sheet.paste(img.convert('RGB'),(j*400,i*280+40));draw.text((j*400+4,i*280+4),f['character']+' / '+pose,font=font,fill='white')
sheet.save(OUT/'dialogue-patch-review.jpg',quality=96)
print('Prepared existing saved dialogue/voices, same-source pixels and sample clock; no production approval')

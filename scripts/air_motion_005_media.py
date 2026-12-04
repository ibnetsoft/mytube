"""Actual decoded-pixel/audio QA for technical fixtures, not artwork approval."""
from pathlib import Path
import json,sys,subprocess,hashlib,math
import numpy as np
from PIL import Image,ImageDraw
from scipy.signal import correlate,correlation_lags
import imageio_ffmpeg
from air_motion_verify_media import timing
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'worker'))
from ambient_loop import frame_index_after_validation

def main():
 out=Path(sys.argv[1]).resolve();probe=sys.argv[2];ff=imageio_ffmpeg.get_ffmpeg_exe();files=json.loads((out/'asset-map.json').read_text());pcm=np.fromfile(out/'source-48k.f32le',dtype='<f4');results={};contact=[];cache={}
 def image(id):
  if id not in cache:cache[id]=Image.open(files[id]).convert('RGBA')
  return cache[id]
 def templates(ids,box):
  answer=[]
  for id in ids:
   base=image('character-reference').copy()
   if id:base.alpha_composite(image(id))
   answer.append(base.convert('RGB').crop(box))
  return answer
 for name,pname in [('c-expression','c-expression'),('d-final','d')]:
  video=out/f'motion005-{name}.mp4';p=json.loads((out/f'plan-{pname}.json').read_text());n=p['ledger']['frameCount'];info=json.loads(subprocess.check_output([probe,'-v','error','-count_frames','-show_streams','-show_format','-of','json',str(video)]));(out/(video.stem+'.ffprobe.json')).write_text(json.dumps(info,indent=2))
  v=next(x for x in info['streams']if x['codec_type']=='video');a=next(x for x in info['streams']if x['codec_type']=='audio');box=timing(video);vb=next(x for x in box.values()if x['handler']=='vide')
  assert v['r_frame_rate']==v['avg_frame_rate']=='24/1'and int(v['nb_read_frames'])==n and [v['width'],v['height']]==[1920,1080]and abs(float(v['duration'])-n/24)<1e-6
  assert vb['sample_count']==n and vb['duration_ticks']==[1000]and vb['timescale']==24000
  assert abs(float(v['duration'])-float(a['duration']))<1/24
  stream=np.frombuffer(subprocess.check_output([ff,'-v','error','-i',str(video),'-map','0:a:0','-ar','48000','-ac','1','-f','f32le','pipe:1']),dtype='<f4');x=pcm[::6].astype(float);y=stream[:len(pcm)+12000:6].astype(float);c=correlate(y,x,method='fft');lags=correlation_lags(len(y),len(x));ok=abs(lags)<=800;offset=int(lags[ok][np.argmax(c[ok])])*6;cor=float(np.corrcoef(pcm,stream[:len(pcm)])[0,1]);last=int(np.flatnonzero(abs(pcm)>.003)[-1]);tail=float(np.corrcoef(pcm[last-4800:last+1],stream[last-4800:last+1])[0,1]);assert offset==0 and cor>.98 and tail>.95
  process=subprocess.Popen([ff,'-v','error','-i',str(video),'-an','-vf','scale=960:540','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],stdout=subprocess.PIPE,stderr=subprocess.PIPE);errors=[];counts={'mouth_open':0,'mouth_half':0,'closed_eyes':0,'gif_frames':{},'state_switches':0,'protected_skin':0,'fixed_roots':0,'foreground_occlusion':0,'single_mask':0};centroids={'hair':[],'cloth':[]};cursor=0;previous=None
  try:
   for index in range(n):
    raw=process.stdout.read(960*540*3);assert len(raw)==960*540*3;actual=Image.frombytes('RGB',(960,540),raw);array=np.asarray(actual)
    while cursor<len(p['cuts'])-1 and index>=p['ledger']['boundaries'][cursor+1]:cursor+=1
    cut=p['cuts'][cursor];local=index-p['ledger']['boundaries'][cursor];animation=cut['animation'];state=next(s for s in animation['states']if s['start']<=local<s['end'])['assetId'];phase=min(1,max(0,(index/24-cut['start'])/(cut['end']-cut['start'])));scale=1+.04*phase;cam=.5+.03*phase
    if previous is not None and previous!=state:counts['state_switches']+=1
    previous=state
    def pos(x,y,layer='1'):
     dx=(.01*phase*960+.03*phase*960*.3)if layer=='1'else .03*phase*960*.7 if layer=='0'else 0
     return ((x+dx-cam*960)*scale+480,(y-270)*scale+270)
    def crop(box,layer='1'):
     a=pos(box[0],box[1],layer);b=pos(box[2],box[3],layer);return actual.crop(tuple(round(x)for x in(*a,*b)))
    def rgb(x,y,layer='1'):
     xx,yy=pos(x,y,layer);return array[round(yy)-1:round(yy)+2,round(xx)-1:round(xx)+2].mean(axis=(0,1))
    faces=[f for f in animation['faces']if f['sourceId']==state];mouth=next((f for f in faces if f['mode']=='mouth'),None);pose='closed';eye=False;eyepatches=[]
    for f in faces:
     active=any(r['start']<=local<r['end']for r in f['ranges'])
     if f['mode']=='mouth'and active:
      for k in f['keys']:
       if k['frame']>local:break
       pose=k['pose']
     if f['mode']!='mouth':
      eyepatches.extend(pp['assetId']for pp in f['patches']);eye=eye or active
    refs=templates([next(pp['assetId']for pp in mouth['patches']if pp['pose']==q)for q in ['closed','half','open']]if mouth else [None],(430,320,495,371));eyeimg=image('character-reference').copy()
    for id in dict.fromkeys(eyepatches):eyeimg.alpha_composite(image(id))
    refs2=[image('character-reference').convert('RGB').crop((387,211,574,256)),eyeimg.convert('RGB').crop((387,211,574,256))]
    def classify(c,refs):
     a=np.asarray(c).astype(float);return int(np.argmin([np.mean((a-np.asarray(r.resize(c.size,Image.Resampling.BILINEAR)).astype(float))**2)for r in refs]))
    found={'mouth':classify(crop((430,320,495,371)),refs),'eyes':classify(crop((387,211,574,256)),refs2)};expected={'mouth':['closed','half','open'].index(pose)if mouth else 0,'eyes':int(eye)if eyepatches else 0}
    loop=next(l for l in animation['ambient']if l['sourceId']==state);which=frame_index_after_validation({**loop,'enabled':True},local/24*1000);background='background-'+state[-1];gifrefs=[]
    for f in loop['frames']:
     base=image(background).copy();base.alpha_composite(image(f['assetId']));gifrefs.append(base.convert('RGB').crop((816,189,921,253)))
    found['gif']=classify(crop((816,189,921,253),'2'),gifrefs);expected['gif']=which
    expected_bg=[35,49,67]if state=='psd-a'else [39,61,80]
    checks={'protected_skin':np.max(abs(rgb(520,290)-[255,215,170]))<18,'fixed_roots':np.max(abs(rgb(337,109)-[148,64,208]))<20 and np.max(abs(rgb(617,369)-[230,139,38]))<20,'foreground_occlusion':np.max(abs(rgb(515,340,'0')-[40,124,80]))<14,'single_mask':np.max(abs(rgb(325,130)-(np.array([148,64,208])*.502+np.array(expected_bg)*.498)))<18,'state':np.max(abs(rgb(100,200,'2')-expected_bg))<12}
    if found!=expected or not all(checks.values()):errors.append({'frame':index,'actual':found,'expected':expected,'checks':checks,'skin':rgb(520,290).tolist(),'mask':rgb(325,130).tolist()})
    for k in counts:
     if k in checks:counts[k]+=int(checks[k])
    counts['mouth_open']+=pose=='open';counts['mouth_half']+=pose=='half';counts['closed_eyes']+=eye;counts['gif_frames'][str(which)]=counts['gif_frames'].get(str(which),0)+1
    for role,b in [('hair',(305,155,375,198)),('cloth',(580,415,660,458))]:
     region=np.asarray(crop(b)).astype(float);r,g,blue=region[:,:,0],region[:,:,1],region[:,:,2];mask=(r>90)&(blue>140)&(g<90)&(blue>r+15)if role=='hair'else (r>170)&(g>70)&(g<180)&(blue<100)&(r>g+40)
     yy,xx=np.where(mask)
     if len(xx):centroids[role].append({'frame':index,'source_x':float(b[0]+xx.mean()/scale),'pixels':len(xx)})
    if index in ([0,12,36,60,78,120,239]if n<1000 else[121,122,242,243,720,1439]):contact.append((name+' frame '+str(index),actual.resize((480,270))))
   stderr=process.stderr.read();assert process.wait()==0,stderr
  finally:
   if process.poll()is None:process.kill();process.wait()
  movement={role:max(x['source_x']for x in rows[:96])-min(x['source_x']for x in rows[:96])for role,rows in centroids.items()};assert all(x>2 for x in movement.values()),movement
  results[name]={'qualification':'technical_fixture_only','video_frames':n,'video_seconds':float(v['duration']),'audio_seconds':float(a['duration']),'sync_offset_samples':offset,'audio_correlation':cor,'last_spoken_100ms_correlation':tail,'full_decode':'PASS','mp4_boxes':box,'effect_counts':counts,'source_tip_x_range_first_4s':movement,'roi_errors':errors,'sha256':hashlib.sha256(video.read_bytes()).hexdigest(),'cut_boundaries':p['ledger']['boundaries'],'accumulated_drift_frames':0 if n==1440 else None}
  (out/'media-verification.json').write_text(json.dumps(results,indent=2));print(name,'errors',len(errors),'movement',movement,flush=True)
  assert not errors,errors[:3]
 sheet=Image.new('RGB',(960,math.ceil(len(contact)/2)*300),'#252525');draw=ImageDraw.Draw(sheet)
 for i,(label,img)in enumerate(contact):x=i%2*480;y=i//2*300;sheet.paste(img,(x,y+25));draw.text((x+5,y+6),label,fill='white')
 sheet.save(out/'decoded-contact-sheet.png');print('PASS decoded technical effects, roots/protection/mask/occlusion/CFR/audio')
if __name__=='__main__':main()

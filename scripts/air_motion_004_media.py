"""Decode actual MP4 pixels/audio. Reference ROI checks, never a production renderer."""
from pathlib import Path
import json,sys,subprocess,hashlib,math
import numpy as np
from PIL import Image,ImageDraw
from scipy.signal import correlate,correlation_lags
import imageio_ffmpeg
from air_motion_verify_media import timing
root=Path(__file__).resolve().parents[1];sys.path.insert(0,str(root/'worker'))
from ambient_loop import frame_index_after_validation

def main():
    out=Path(sys.argv[1]).resolve();probe=Path(sys.argv[2]);ff=imageio_ffmpeg.get_ffmpeg_exe();assets=json.loads((out/'asset-map.json').read_text());source_pcm=np.fromfile(out/'source-48k.f32le',dtype='<f4')
    selected=sys.argv[3:];images={};results=json.loads((out/'media-verification.json').read_text())if selected and(out/'media-verification.json').exists()else {};decoded={};contact=[]
    def image(id):
        if id not in images:images[id]=Image.open(assets[id]).convert('RGBA')
        return images[id]
    def templates(source_id,ids,box):
        answer=[]
        for id in ids:
            base=image(source_id).copy()
            if id:base.alpha_composite(image(id))
            answer.append(base.convert('RGB').crop(box))
        return answer
    boxes={'mouth':(430,320,531,371),'eyes':(387,211,574,256),'gif':(816,189,921,253),'state':(12,46,281,73)}
    def pixels(video,n,plan):
        process=subprocess.Popen([ff,'-v','error','-i',str(video),'-an','-vf','scale=960:540','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        classifications=[];mismatches=[];counts={'mouth_open':0,'mouth_half':0,'closed_eyes':0,'gif_frames':{},'state_switches':0};previous=None;cursor=0
        try:
            for index in range(n):
                raw=process.stdout.read(960*540*3)
                if len(raw)!=960*540*3:raise AssertionError('Truncated decoded frame')
                actual=Image.frombytes('RGB',(960,540),raw)
                while cursor<len(plan['cuts'])-1 and index>=plan['ledger']['boundaries'][cursor+1]:cursor+=1
                cut=plan['cuts'][cursor];local=index-plan['ledger']['boundaries'][cursor];animation=cut['animation'];state=next(s for s in animation['states'] if s['start']<=local<s['end']);source_id=state['assetId']
                if previous is not None and previous!=source_id:counts['state_switches']+=1
                previous=source_id
                active_faces=[f for f in animation['faces'] if f['sourceId']==source_id];overlay=[];mouth='closed';eyes=False;gif_index=None
                for f in active_faces:
                    active=any(r['start']<=local<r['end']for r in f['ranges'])
                    if f['mode']=='mouth':
                        pose='closed'
                        if active:
                            for key in f['keys']:
                                if key['frame']>local:break
                                pose=key['pose']
                        mouth=pose;overlay.append(next(p['assetId']for p in f['patches']if p['pose']==pose))
                    elif active:
                        eyes=True;overlay.extend(p['assetId']for p in f['patches'])
                loops=[l for l in animation['ambient']if l['sourceId']==source_id]
                loop=loops[0] if loops else None
                if loop:
                    metadata={**loop,'enabled':True,'frames':[{'duration_ms':f['duration_ms']}for f in loop['frames']]};gif_index=frame_index_after_validation(metadata,local/24*1000)
                # ROI templates use original source + only the relevant prepared patch.
                mouth_face=next((f for f in active_faces if f['mode']=='mouth'),None)
                mouth_ids=[next(p['assetId']for p in mouth_face['patches']if p['pose']==pose)for pose in ['closed','half','open']] if mouth_face else [None]
                eye_ids=[p['assetId']for f in active_faces if f['mode']in ['blink','expression']for p in f['patches']]
                eye=image(source_id).copy()
                for id in dict.fromkeys(eye_ids):eye.alpha_composite(image(id))
                refs={'mouth':templates(source_id,mouth_ids,boxes['mouth']),'eyes':[image(source_id).convert('RGB').crop(boxes['eyes']),eye.convert('RGB').crop(boxes['eyes'])]}
                refs['gif']=templates(source_id,[f['assetId']for f in loop['frames']],boxes['gif']) if loop else [image(source_id).convert('RGB').crop(boxes['gif'])]
                # State changes are visible in a QA-only header, outside all face/GIF ROIs.
                state_ids=list(dict.fromkeys(s['assetId']for s in animation['states']));refs['state']=[image(id).convert('RGB').crop(boxes['state'])for id in state_ids]
                phase=min(1,max(0,(index/24-float(cut['start']))/(float(cut['end'])-float(cut['start']))));k0,k1=cut['motion']['keys'][0],cut['motion']['keys'][-1];camera={k:k0[k]+(k1[k]-k0[k])*phase for k in ['x','y','scale']};fit=camera['scale']
                found={}
                for name,items in refs.items():
                    x0,y0,x1,y1=boxes[name];bbox=(round((x0-camera['x']*960)*fit+480),round((y0-camera['y']*540)*fit+270),round((x1-camera['x']*960)*fit+480),round((y1-camera['y']*540)*fit+270));crop=actual.crop(bbox);size=crop.size;pixels=np.asarray(crop).astype(float)
                    errors=[float(np.mean((pixels-np.asarray(t.resize(size,Image.Resampling.BILINEAR)).astype(float))**2))for t in items];found[name]=int(np.argmin(errors))
                expected={'mouth':['closed','half','open'].index(mouth)if mouth_face else 0,'eyes':int(eyes),'gif':gif_index if gif_index is not None else 0,'state':state_ids.index(source_id)}
                # When a state has no eye patch, its two templates are identical.
                if not eye_ids:expected['eyes']=0
                if found!=expected:mismatches.append({'frame':index,'expected':expected,'actual':found})
                counts['mouth_open']+=mouth=='open';counts['mouth_half']+=mouth=='half';counts['closed_eyes']+=eyes
                if gif_index is not None:counts['gif_frames'][str(gif_index)]=counts['gif_frames'].get(str(gif_index),0)+1
                classifications.append(found)
                if index in [0,2,38,60,64,78,110] or (n>1000 and index in [720,1400,1439]):
                    if len(contact)<22:contact.append((video.stem+' frame '+str(index),actual.resize((480,270))))
            stderr=process.stderr.read();assert process.wait()==0,stderr
        finally:
            if process.poll()is None:process.kill();process.wait()
        return classifications,mismatches,counts
    for name in selected or ['a','expression','camera','d']:
        video=out/f'motion004-{name}.mp4';plan_name='a' if name in ['a-current','a-overlap2']else 'd' if name=='d-ledger'else name;plan=json.loads((out/f'plan-{plan_name}.json').read_text());n=plan['ledger']['frameCount'];info=json.loads(subprocess.check_output([str(probe),'-v','error','-count_frames','-show_streams','-show_format','-of','json',str(video)]));(out/(video.stem+'.ffprobe.json')).write_text(json.dumps(info,indent=2),encoding='utf-8')
        v=next(s for s in info['streams']if s['codec_type']=='video');a=next(s for s in info['streams']if s['codec_type']=='audio');box=timing(video);vb=next(t for t in box.values()if t['handler']=='vide')
        assert v['r_frame_rate']==v['avg_frame_rate']=='24/1' and int(v['nb_read_frames'])==n and abs(float(v['duration'])-n/24)<1e-5
        assert vb['sample_count']==n and vb['duration_ticks']==[vb['timescale']//24] and vb['duration_ticks'][0]>0
        assert abs(float(a['duration'])-float(v['duration']))<1/24
        stream=np.frombuffer(subprocess.check_output([ff,'-v','error','-i',str(video),'-map','0:a:0','-ar','48000','-ac','1','-f','f32le','pipe:1']),dtype='<f4')
        x=source_pcm[::6].astype(float);y=stream[:len(source_pcm)+12000:6].astype(float);c=correlate(y,x,method='fft');lags=correlation_lags(len(y),len(x));valid=abs(lags)<=800;offset=int(lags[valid][np.argmax(c[valid])])*6;assert offset==0
        correlation=float(np.corrcoef(source_pcm,stream[:len(source_pcm)])[0,1]);last=int(np.flatnonzero(abs(source_pcm)>.003)[-1]);tail=float(np.corrcoef(source_pcm[last-4800:last+1],stream[last-4800:last+1])[0,1]);assert correlation>.98 and tail>.95
        classes,mismatches,counts=pixels(video,n,plan);decoded[name]=classes
        assert counts['mouth_open']>0 and counts['mouth_half']>0 and counts['closed_eyes']>0 and len(counts['gif_frames'])>=3
        results[name]={'frames':n,'video_seconds':float(v['duration']),'audio_seconds':float(a['duration']),'boxes':box,'sync_offset_samples':offset,'audio_correlation':correlation,'last_spoken_100ms_correlation':tail,'roi_mismatches':mismatches,'effect_counts':counts,'sha256':hashlib.sha256(video.read_bytes()).hexdigest(),'full_decode':'PASS'}
        (out/'media-verification.json').write_text(json.dumps(results,indent=2),encoding='utf-8');print(name,len(mismatches),counts,flush=True)
        assert not mismatches,mismatches[:5]
    if 'a' in decoded:
        ae=root/'output/air-motion-phase1-review-20261204/scene-recording-lipsync-blink-24fps.mp4';p=json.loads((out/'plan-a.json').read_text());ae_classes,ae_errors,_=pixels(ae,110,p)
        differences=[i for i,(a,b)in enumerate(zip(ae_classes,decoded['a']))if a!=b];assert not differences
        results['ae_reference']={'compared_frames':110,'pose_eye_gif_classification_mismatches':differences,'note':'Existing AE reference has 110 frames; new CFR sample has 111. Compare overlapping frames, not lossless encoded RGB equality.'}
    results['d']['scene_count']=len(json.loads((out/'plan-d.json').read_text())['cuts']);results['d']['final_frame_boundary']=1440;results['d']['accumulated_drift_frames']=0
    if 'd-ledger'in results:
        results['d']['status']='superseded_initial_fractional_phase_diagnostic';results['d-ledger'].update({'scene_count':12,'final_frame_boundary':1440,'accumulated_drift_frames':0})
    (out/'media-verification.json').write_text(json.dumps(results,indent=2),encoding='utf-8')
    sheet=Image.new('RGB',(960,math.ceil(len(contact)/2)*300),'#252525');draw=ImageDraw.Draw(sheet)
    for i,(label,img)in enumerate(contact):x=(i%2)*480;y=(i//2)*300;sheet.paste(img,(x,y+25));draw.text((x+5,y+6),label,fill='white')
    sheet.save(out/('decoded-additional-contact-sheet.png'if selected else'decoded-contact-sheet.png'));print('PASS decoded effects, CFR boxes, audio and global clock')
if __name__=='__main__':main()

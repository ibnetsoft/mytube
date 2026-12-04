"""Read-only MP4/PCM verification for the local MOTION-003B outputs."""
import json, struct, subprocess, sys, hashlib
from pathlib import Path
from fractions import Fraction
import numpy as np
from scipy.signal import correlate, correlation_lags
import imageio_ffmpeg

def boxes(data, start=0, end=None):
    end=len(data) if end is None else end
    while start+8<=end:
        size,kind=struct.unpack_from('>I4s',data,start);header=8
        if size==1:size=struct.unpack_from('>Q',data,start+8)[0];header=16
        if size==0:size=end-start
        if size<header or start+size>end:raise ValueError('Invalid MP4 box')
        yield kind.decode('ascii'),start+header,start+size
        start+=size

def timing(file):
    b=file.read_bytes();tracks={};defaults={};durations={}
    def children(start,end,kind):return [(s,e) for k,s,e in boxes(b,start,end) if k==kind]
    for kind,s,e in boxes(b):
        if kind!='moov':continue
        for ts,te in children(s,e,'trak'):
            ks,ke=children(ts,te,'tkhd')[0];track=struct.unpack_from('>I',b,ks+(20 if b[ks] else 12))[0]
            ms,me=children(ts,te,'mdia')[0];hs,he=children(ms,me,'hdlr')[0];handler=b[hs+8:hs+12].decode()
            ds,de=children(ms,me,'mdhd')[0];scale=struct.unpack_from('>I',b,ds+(20 if b[ds] else 12))[0]
            tracks[track]={'handler':handler,'timescale':scale};durations[track]=[]
            for ns,ne in children(ms,me,'minf'):
                for ss,se in children(ns,ne,'stbl'):
                    for us,ue in children(ss,se,'stts'):
                        count=struct.unpack_from('>I',b,us+4)[0]
                        for i in range(count):
                            n,d=struct.unpack_from('>II',b,us+8+8*i);durations[track].extend([d]*n)
        for vs,ve in children(s,e,'mvex'):
            for xs,xe in children(vs,ve,'trex'):
                track,desc,dur=struct.unpack_from('>III',b,xs+4);defaults[track]=dur
    for kind,s,e in boxes(b):
        if kind!='moof':continue
        for ts,te in children(s,e,'traf'):
            hs,he=children(ts,te,'tfhd')[0];flags=int.from_bytes(b[hs+1:hs+4],'big');track=struct.unpack_from('>I',b,hs+4)[0];p=hs+8
            if flags&1:p+=8
            if flags&2:p+=4
            default=struct.unpack_from('>I',b,p)[0] if flags&8 else defaults.get(track)
            for rs,re in children(ts,te,'trun'):
                flags=int.from_bytes(b[rs+1:rs+4],'big');n=struct.unpack_from('>I',b,rs+4)[0];p=rs+8+(4 if flags&1 else 0)+(4 if flags&4 else 0)
                for _ in range(n):
                    d=struct.unpack_from('>I',b,p)[0] if flags&0x100 else default
                    if d is None:raise ValueError('Missing sample duration')
                    durations[track].append(d)
                    p+=4*sum(bool(flags&x) for x in [0x100,0x200,0x400,0x800])
    return {str(k):{**t,'sample_count':len(durations[k]),'duration_ticks':sorted(set(durations[k])),'total_ticks':sum(durations[k])} for k,t in tracks.items()}

def main():
    out=Path(sys.argv[1]).resolve();probe=Path(sys.argv[2]).resolve();ffmpeg=imageio_ffmpeg.get_ffmpeg_exe();reference=np.fromfile(out/'source-48k.f32le',dtype='<f4');results={}
    for file in sorted(out.glob('*.mp4')):
        if 'partial' in file.name or 'failure' in file.name:continue
        length='60' if '-60s' in file.name else '10' if '-10s' in file.name else '4.625';plan=json.loads((out/f'plan-{length}.json').read_text())
        info=json.loads(subprocess.check_output([str(probe),'-v','error','-count_frames','-show_streams','-show_format','-of','json',str(file)]));(out/(file.stem+'.ffprobe.json')).write_text(json.dumps(info,indent=2),encoding='utf-8')
        v=next(s for s in info['streams'] if s['codec_type']=='video');a=next(s for s in info['streams'] if s['codec_type']=='audio');n=plan['ledger']['frameCount']
        assert v['r_frame_rate']==v['avg_frame_rate']=='24/1'
        assert int(v['nb_read_frames'])==n and [v['width'],v['height']]==[1920,1080]
        assert abs(float(v['duration'])-n/24)<1e-5
        assert abs(float(a['duration'])-float(v['duration']))<1/24
        box=timing(file);video=next(t for t in box.values() if t['handler']=='vide')
        assert video['sample_count']==n and video['duration_ticks']==[video['timescale']//24] and Fraction(video['duration_ticks'][0],video['timescale'])==Fraction(1,24)
        subprocess.run([ffmpeg,'-v','error','-i',str(file),'-f','null','-'],check=True,capture_output=True)
        decoded=np.frombuffer(subprocess.check_output([ffmpeg,'-v','error','-i',str(file),'-map','0:a:0','-ac','1','-ar','48000','-f','f32le','pipe:1']),dtype='<f4')
        # Codec timing is measured from samples, independently of packet metadata.
        x=reference[::6].astype(float);y=decoded[:len(reference)+12000:6].astype(float);corr=correlate(y,x,mode='full',method='fft');lags=correlation_lags(len(y),len(x));valid=abs(lags)<=800;lag=int(lags[valid][np.argmax(corr[valid])]);offset=lag*6
        aa=reference[max(0,-offset):];bb=decoded[max(0,offset):];size=min(len(aa),len(bb));coefficient=float(np.corrcoef(aa[:size],bb[:size])[0,1]);assert abs(offset)<2000 and coefficient>.98
        # Last voiced 100 ms before the original last non-silent PCM sample survives.
        voiced=np.flatnonzero(abs(reference)>.003);last=int(voiced[-1]);start=max(0,last-4800);tail=decoded[start+max(0,offset):last+max(0,offset)+1];assert len(tail)==last-start+1
        tail_corr=float(np.corrcoef(reference[start:last+1],tail)[0,1]);assert tail_corr>.95
        results[file.name]={'sha256':hashlib.sha256(file.read_bytes()).hexdigest(),'bytes':file.stat().st_size,'video_frames':n,'video_seconds':float(v['duration']),'audio_seconds':float(a['duration']),'audio_decoded_samples':len(decoded),'source_pcm_samples':len(reference),'sync_offset_samples':offset,'audio_correlation':coefficient,'last_spoken_sample':last,'last_100ms_correlation':tail_corr,'mp4_boxes':box,'full_decode':'PASS'}
    assert len(results)>=5
    (out/'media-verification.json').write_text(json.dumps(results,indent=2),encoding='utf-8');print(json.dumps(results,indent=2))
if __name__=='__main__':main()

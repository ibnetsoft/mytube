"""Validate actual native MP4s; preparation/AE receipts never approve output."""
from pathlib import Path
import hashlib,json,os,shutil,subprocess,sys,time
import numpy as np
from scipy.signal import correlate,correlation_lags
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
from air_motion_verify_media import timing
from ae_media_utils import ffmpeg

def digest(file):
    with Path(file).open('rb')as stream:return hashlib.file_digest(stream,'sha256').hexdigest()

def verify(file,plan,pcm,cancel=lambda:None):
    started=time.monotonic();timings={}
    from motion_runtime import executable
    probe=executable('ffprobe')or os.getenv('AIR_MOTION_FFPROBE')or shutil.which('ffprobe')
    if not probe:raise ValueError('preparation_required: ffprobe executable must be configured')
    flags={'creationflags':getattr(subprocess,'CREATE_NO_WINDOW',0)}
    probe_result=subprocess.run([probe,'-v','error','-count_frames','-show_streams','-show_format','-of','json',str(file)],capture_output=True,check=True,**flags)
    if probe_result.stderr.strip():raise ValueError('MP4 decoder reported errors')
    info=json.loads(probe_result.stdout);timings['full_video_decode_seconds']=time.monotonic()-started;cancel()
    v=next(x for x in info['streams']if x['codec_type']=='video');a=next(x for x in info['streams']if x['codec_type']=='audio');n=plan['ledger']['frameCount'];duration=n/24
    if v['r_frame_rate']!='24/1'or v['avg_frame_rate']!='24/1'or int(v['nb_read_frames'])!=n or [v['width'],v['height']]!=[plan['profile']['width'],plan['profile']['height']]or abs(float(v['duration'])-duration)>1e-6 or abs(float(a['duration'])-duration)>1/24:raise ValueError('MP4 CFR/frame/duration mismatch')
    boxes=timing(Path(file));video=next(x for x in boxes.values()if x['handler']=='vide')
    if video['sample_count']!=n or video['duration_ticks']!=[1000]or video['timescale']!=24000:raise ValueError('MP4 box sample duration mismatch')
    # ffprobe -count_frames decoded the entire video. Decode audio in a bounded
    # original-recording window; the final spoken tail is checked independently.
    audio_started=time.monotonic();original=np.memmap(pcm,dtype='<f4',mode='r');limit=min(len(original),480000)
    decoded=np.frombuffer(subprocess.check_output([ffmpeg(),'-v','error','-i',str(file),'-map','0:a:0','-t',str(limit/48000+.1),'-ac','1','-ar','48000','-f','f32le','pipe:1'],**flags),dtype='<f4');cancel()
    timings['audio_head_decode_seconds']=time.monotonic()-audio_started
    energy=np.flatnonzero(abs(original[:limit])>.003)
    offset=0;coefficient=None
    if len(energy):
        x=np.asarray(original[:limit:6],float);y=np.asarray(decoded[::6],float);c=correlate(y,x,method='fft');lags=correlation_lags(len(y),len(x));valid=abs(lags)<=800;offset=int(lags[valid][np.argmax(c[valid])])*6;coefficient=float(np.corrcoef(original[:limit],decoded[:limit])[0,1])
        if offset!=0 or coefficient<.98:raise ValueError('Original recording sync/integrity mismatch')
    # Search the original PCM backwards in 1s blocks, avoiding whole-file copies.
    last=None
    for end in range(len(original),0,-48000):
        start=max(0,end-48000);voiced=np.flatnonzero(abs(original[start:end])>.003)
        if len(voiced):last=int(start+voiced[-1]);break
    tail_corr=None;tail_reused=False;tail_started=time.monotonic()
    if last is not None:
        start=max(0,last-4800)
        if last<limit and last<len(decoded):
            # Same decoded AAC samples, same tail threshold: avoid decoding an
            # already-covered window in a second FFmpeg process.
            tail=decoded[start:last+1];tail_reused=True
        else:tail=np.frombuffer(subprocess.check_output([ffmpeg(),'-v','error','-i',str(file),'-ss',str(start/48000),'-t',str((last-start+1)/48000),'-map','0:a:0','-ac','1','-ar','48000','-f','f32le','pipe:1'],**flags),dtype='<f4')
        size=min(len(tail),last-start+1)
        if size<last-start:raise ValueError('Final spoken samples were truncated')
        tail_corr=float(np.corrcoef(original[start:start+size],tail[:size])[0,1])
        if tail_corr<.95:raise ValueError('Final spoken tail mismatch')
    timings['tail_check_seconds']=time.monotonic()-tail_started;timings['tail_reused_head_decode']=tail_reused
    timings['total_seconds']=time.monotonic()-started;cancel()
    return {'passed':True,'full_video_decode':True,'frame_count':n,'fps':'24/1','video_duration':float(v['duration']),'audio_presentation_duration':float(a['duration']),'sync_offset_samples':offset,'audio_correlation':coefficient,'last_spoken_tail_correlation':tail_corr,'mp4_boxes':boxes,'ffprobe':info,'verification_timings':timings}

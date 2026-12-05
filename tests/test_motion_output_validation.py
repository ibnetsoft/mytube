"""Decode reuse preserves the independent spoken-tail rejection, not just FPS."""
from pathlib import Path
import json,sys
from types import SimpleNamespace
import numpy as np
import pytest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'worker'))
import air_motion_output as output

def fixture(tmp_path,monkeypatch,samples=48000,corrupt_tail=False):
    original=(.1*np.sin(np.arange(samples)*2*np.pi/97)).astype('<f4')
    pcm=tmp_path/'voice.f32le';original.tofile(pcm);video=tmp_path/'result.mp4';video.write_bytes(b'fixture')
    frames=int(np.ceil(samples/2000));duration=frames/24
    plan={'ledger':{'frameCount':frames},'profile':{'width':1920,'height':1080}}
    info={'streams':[{'codec_type':'video','r_frame_rate':'24/1','avg_frame_rate':'24/1','nb_read_frames':str(frames),'width':1920,'height':1080,'duration':str(duration)},{'codec_type':'audio','duration':str(duration)}]}
    monkeypatch.setattr(output,'timing',lambda p:{'video':{'handler':'vide','sample_count':frames,'duration_ticks':[1000],'timescale':24000}})
    monkeypatch.setattr(output.subprocess,'run',lambda args,**kw:SimpleNamespace(stdout=json.dumps(info).encode(),stderr=b''))
    monkeypatch.setattr(output,'ffmpeg',lambda:'fixture-ffmpeg')
    import motion_runtime
    monkeypatch.setattr(motion_runtime,'executable',lambda name:'fixture-probe')
    calls=[]
    def decode(args,**kw):
        calls.append(args)
        if '-ss'in args:
            start=round(float(args[args.index('-ss')+1])*48000);return original[start:].tobytes()
        head=original[:min(samples,480000)].copy()
        if corrupt_tail:head[-200:]*=-1
        return head.tobytes()
    monkeypatch.setattr(output.subprocess,'check_output',decode)
    return video,plan,pcm,calls

def test_covered_tail_uses_same_decoded_samples_and_one_process(tmp_path,monkeypatch):
    video,plan,pcm,calls=fixture(tmp_path,monkeypatch)
    result=output.verify(video,plan,pcm)
    assert result['full_video_decode']and result['last_spoken_tail_correlation']>.99
    assert result['verification_timings']['tail_reused_head_decode']and len(calls)==1

def test_reused_decode_still_rejects_damaged_spoken_tail(tmp_path,monkeypatch):
    video,plan,pcm,calls=fixture(tmp_path,monkeypatch,corrupt_tail=True)
    with pytest.raises(ValueError,match='spoken tail'):output.verify(video,plan,pcm)
    assert len(calls)==1

def test_long_recording_keeps_separate_out_of_window_tail_decode(tmp_path,monkeypatch):
    video,plan,pcm,calls=fixture(tmp_path,monkeypatch,samples=600000)
    result=output.verify(video,plan,pcm)
    assert result['passed']and not result['verification_timings']['tail_reused_head_decode']
    assert len(calls)==2 and '-ss'in calls[1]

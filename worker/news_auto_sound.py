"""ElevenLabs source music, measured speech-first levels, ducking, and mix readback."""
import json,math,wave
from pathlib import Path
import numpy as np
from worker.foreign_shorts_source import SourceError,digest
from worker.political_news_plan import fingerprint
from worker.political_shorts_worker import acquire_audio

def prepare_music(job,plan,voice,total,directory,runner):
    home=Path(directory)/'sound';home.mkdir(exist_ok=True);cache=home/'direction.json'
    if job.row['settings'].get('reuse_job_id'):
        music=job.bridge(directory,'music',reuse_parent=True,duration=total,audio_sha256=voice['audio_sha256'])
        return music,acquire_audio(job,music,home)
    binding=fingerprint({'scenes':plan['scenes'],'audio':voice['audio_sha256'],'duration':total})
    if cache.exists():
        saved=json.loads(cache.read_text(encoding='utf-8'))
        if saved['binding']!=binding:raise SourceError('뉴스 음악 지시의 대본·녹음 연결이 변경됐습니다.')
        direction=saved['direction']
    else:
        direction=runner._stage('news-auto-sound-'+job.row['id'],'video_toon_foreign_news_sound_direction',{'scenes':plan['scenes'],'language':job.row['settings']['language'],'duration_seconds':min(total,600)},
            'Write ONE original instrumental background score prompt tailored to this factual news explainer. Return {prompt:string,reason:string}. Prompt English 80-220 words. '
            'Use restrained broadcast documentary music, subtle forward motion, no vocals/chant/choir/speech, no copied theme tune or artist imitation, no loud explosions/gunfire/alarms/trailer hits. '
            'Leave the speech midrange open, consistent moderate dynamics, sparse layers during factual comparisons, smooth natural development and a restrained ending. Match topic without political propaganda or sensationalism. State the supplied duration. If story is defense technology use focused low strings/synth pulse and soft percussion, not a heroic march. Do not generate files or call APIs.')
        if not isinstance(direction,dict) or not isinstance(direction.get('prompt'),str) or not 20<=len(direction['prompt'])<=3000:raise SourceError('자동 음악 지시를 확인하세요.')
        cache.write_text(json.dumps({'binding':binding,'direction':direction},ensure_ascii=False,indent=2),encoding='utf-8')
    music=job.bridge(directory,'music',prompt=direction['prompt'],duration=total,audio_sha256=voice['audio_sha256'])
    # The existing downloader checks HTTPS, GCS hostname, byte limit and actual SHA.
    path=acquire_audio(job,music,home)
    return music,path

def loudness(file,run):
    _,err=run(['-i',str(file),'-af','loudnorm=I=-16:TP=-2:LRA=7:print_format=json','-f','null','-'])
    text=err.decode('utf-8',errors='replace');value=json.loads(text[text.rfind('{'):text.rfind('}')+1])
    if not all(math.isfinite(float(value[k])) for k in ['input_i','input_tp','input_lra','input_thresh','target_offset']):raise SourceError('음악·녹음의 실제 음량을 확인하세요.')
    return value

def normalized(source,dest,target,total,run,loop=False,fade=False):
    measure=loudness(source,run)
    # Constant gain preserves the recorded performance and clock; cap by measured true peak.
    gain=min(target-float(measure['input_i']),-2-float(measure['input_tp']))
    filters=f'volume={gain:.5f}dB'
    if fade:filters+=f',afade=t=in:st=0:d=0.4,afade=t=out:st={max(0,total-2):.5f}:d=2'
    run(['-y','-v','error',*(['-stream_loop','-1'] if loop else []),'-i',str(source),'-vn','-af',filters,'-t',str(total),'-ar','48000','-ac','2','-c:a','pcm_s16le',str(dest)])
    return {'source':measure,'gain_db':gain,'target_lufs':target}

def mix(receipt,voice,audio,music,music_path,directory,run):
    home=Path(directory)/'sound';video=Path(receipt['file']);stem=home/'narration-stem.wav';bed=home/'music-bed.wav';duck=home/'ducked-bed.wav';full=home/'mixed-master.wav';out=Path(directory)/'final-with-music.mp4'
    if digest(audio)!=receipt['audio_sha256'] or digest(music_path)!=music['audio_sha256']:raise SourceError('믹싱할 실제 녹음·음악 원본이 변경됐습니다.')
    total=receipt['duration'];v=normalized(audio,stem,-16,total,run);b=normalized(music_path,bed,-29,total,run,loop=True,fade=True)
    run(['-y','-v','error','-i',str(bed),'-i',str(stem),'-filter_complex','[0:a][1:a]sidechaincompress=threshold=.02:ratio=6:attack=15:release=350:makeup=1[duck]','-map','[duck]','-c:a','pcm_s16le',str(duck)])
    run(['-y','-v','error','-i',str(stem),'-i',str(duck),'-filter_complex','[0:a][1:a]amix=inputs=2:duration=first:normalize=0,alimiter=limit=.89:level=false:latency=true[mix]','-map','[mix]','-c:a','pcm_s16le',str(full)])
    run(['-y','-v','error','-i',str(video),'-i',str(full),'-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','192k','-t',str(total),'-movflags','+faststart',str(out)])
    run(['-v','error','-i',str(out),'-f','null','-'])
    decoded=home/'mixed-readback.wav';run(['-y','-v','error','-i',str(out),'-vn','-ar','48000','-ac','2','-c:a','pcm_s16le',str(decoded)])
    def data(path):
        with wave.open(str(path),'rb') as w:return np.frombuffer(w.readframes(w.getnframes()),dtype='<i2').astype(np.float32)/32768,w.getframerate(),w.getnchannels()
    expected,sr,ch=data(full);actual,_,_=data(decoded);n=min(len(expected),len(actual));stride=max(1,n//1000000);corr=float(np.corrcoef(expected[:n:stride],actual[:n:stride])[0,1])
    if not math.isfinite(corr) or corr<.97 or abs(len(expected)-len(actual))/(sr*ch)>.15 or np.max(np.abs(expected))>=.99:raise SourceError('최종 뉴스 믹싱 파형·길이·클리핑 검증에 실패했습니다.')
    before,_=run(['-v','error','-i',str(video),'-map','0:v:0','-c:v','copy','-f','hash','-hash','sha256','-']);after,_=run(['-v','error','-i',str(out),'-map','0:v:0','-c:v','copy','-f','hash','-hash','sha256','-'])
    if before!=after:raise SourceError('음악 믹싱 중 영상 스트림이 변경됐습니다.')
    details={'provider':'elevenlabs','music_asset_id':music['asset_id'],'music_sha256':music['audio_sha256'],'narration_sha256':voice['audio_sha256'],'narration_component_sha256':digest(stem),'full_mix_sha256':digest(full),'reference_correlation':corr,'full_decode_passed':True,'video_stream_preserved':True,'narration':v,'music':b,'ducking':{'ratio':6,'attack_ms':15,'release_ms':350},'duration':total,'human_listening':False}
    (home/'mix-review.json').write_text(json.dumps(details,ensure_ascii=False,indent=2),encoding='utf-8')
    return {**receipt,'file':str(out.resolve()),'sha256':digest(out),'sound_mix':details,'quality_notes':receipt['quality_notes']+['ElevenLabs 인스트루멘털을 확정 녹음과 합성하고 음악 자동 덕킹·실제 파형·음량·영상 스트림 보존을 검사했습니다. 사람의 직접 청취 평가는 아닙니다.']}

"""Actual waveform input to the installed local Qwen audio model; no paid review API."""
from pathlib import Path
import base64,hashlib,json,os,secrets,socket,subprocess,time,wave,threading,queue
import requests

def sha(path): return hashlib.sha256(Path(path).read_bytes()).hexdigest()

def cancellable_request(send, fresh, owner):
    result=queue.Queue()
    def request():
        try:result.put((True,send()))
        except Exception as exc:result.put((False,exc))
    thread=threading.Thread(target=request,daemon=True);thread.start()
    while thread.is_alive():
        try:fresh()
        except Exception:
            owner.stop();thread.join(timeout=5);raise
        thread.join(timeout=.25)
    ok,value=result.get()
    if not ok:raise value
    return value

def review(files, directory, workspace, fresh, acoustic_review=False, language=None):
    from worker.ae_media_utils import ffmpeg
    directory=Path(directory);directory.mkdir(parents=True,exist_ok=True)
    runtime=Path(os.getenv('AIR_STORY_AUDIO_RUNTIME',str(Path(workspace)/'_dev/audio-qc-native-runtime')))
    executable=next((runtime/'bin').rglob('llama-server.exe'),None)
    model=(runtime/'omni7b/Qwen2.5-Omni-7B-Q4_K_M.gguf') if acoustic_review else runtime/'Qwen2.5-Omni-3B-Q4_K_M.gguf'
    projection=(runtime/'omni7b/mmproj-Qwen2.5-Omni-7B-Q8_0.gguf') if acoustic_review else runtime/'mmproj-Qwen2.5-Omni-3B-Q8_0.gguf'
    if not executable or not model.is_file() or not projection.is_file():raise RuntimeError('실제 오디오 검토 런타임이 없습니다. AIR_STORY_AUDIO_RUNTIME의 Qwen 음성 모델과 실행 파일을 확인하세요.')
    with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    key=secrets.token_hex(24);base=f'http://127.0.0.1:{port}'
    model_sha=sha(model)
    log=(directory/'audio-model.log').open('ab')
    args=[str(executable),'-m',str(model),'--mmproj',str(projection),'--host','127.0.0.1','--port',str(port),'--api-key',key,'-c','4096','-ngl','99','-t','4','-np','1','--no-webui','--jinja']
    from worker.codex_chat_process import OwnedExecution
    owner=OwnedExecution()
    (directory/'owned-audio-process.json').write_text(json.dumps({'process_name':owner.name}),encoding='utf-8')
    process=owner.start(args,stdin=subprocess.DEVNULL,stdout=log,stderr=log)
    reports=[]
    try:
        for _ in range(240):
            fresh()
            if process.poll() is not None:raise RuntimeError('로컬 실제 음성 검토 모델이 종료됐습니다. audio-model.log를 확인하세요.')
            try:
                if requests.get(base+'/health',timeout=2).status_code==200:break
            except requests.RequestException:pass
            time.sleep(1)
        else:raise RuntimeError('로컬 실제 음성 검토 모델 준비 시간이 초과됐습니다.')
        for item in files:
            fresh();source=Path(item['path']);source_sha=sha(source)
            pcm=directory/(source_sha+'.wav')
            if not pcm.is_file():subprocess.run([ffmpeg(),'-y','-v','error','-i',str(source),'-vn','-ar','16000','-ac','1','-c:a','pcm_s16le',str(pcm)],check=True,capture_output=True,timeout=120)
            with wave.open(str(pcm),'rb') as wav:
                rate=wav.getframerate();total=wav.getnframes();duration=total/rate
                for start in range(0,max(1,int(duration+.999)),30):
                    fresh();count=min(30*rate,total-start*rate)
                    if count<=0:continue
                    wav.setpos(start*rate);samples=wav.readframes(count)
                    chunk=directory/f'{source_sha}-{start:04d}.wav'
                    with wave.open(str(chunk),'wb') as out:out.setnchannels(1);out.setsampwidth(2);out.setframerate(rate);out.writeframes(samples)
                    prompt='Describe only the ACTUAL audible speech, tone, articulation, abrupt cutoffs, overlaps and masking. Identify concrete time-relative observations and uncertainty. Do not infer words, character suitability or visual events from supplied text. General praise is not evidence.'
                    if acoustic_review:
                        from worker.audio_quality_review import acoustic_review_prompt
                        prompt=acoustic_review_prompt(count/rate,language)
                    recipe=hashlib.sha256((model_sha+prompt).encode()).hexdigest()
                    checksum=sha(chunk);record=directory/(checksum+('-acoustic7b-'+recipe[:12] if acoustic_review else '')+'.json')
                    if record.is_file():response=json.loads(record.read_text(encoding='utf-8'))
                    else:
                        content=[{'type':'input_audio','input_audio':{'data':base64.b64encode(chunk.read_bytes()).decode(),'format':'wav'}},{'type':'text','text':prompt}]
                        if acoustic_review:content.reverse()
                        payload={'messages':[{'role':'system','content':'Review actual recorded audio. Unknown or uncertain is valid.'},{'role':'user','content':content}],'temperature':0,'max_tokens':2200 if acoustic_review else 420,'stream':False,'cache_prompt':False}
                        actual=cancellable_request(lambda:requests.post(base+'/v1/chat/completions',headers={'Authorization':'Bearer '+key},json=payload,timeout=600),fresh,owner);actual.raise_for_status()
                        answer=actual.json()['choices'][0]['message']['content']
                        if not isinstance(answer,str) or not answer.strip():raise RuntimeError('실제 오디오 모델 검토가 비어 있습니다.')
                        response={'source_sha256':source_sha,'input_sha256':checksum,'start':start,'end':start+count/rate,'method':'actual_waveform_local_qwen','model':model.name,'model_sha256':model_sha,'cache_prompt':False,'observations':answer}
                        if acoustic_review:
                            from worker.audio_quality_review import qualifies_as_audio_review
                            try:structured=json.loads(answer.strip().removeprefix('```json').removesuffix('```').strip())
                            except (ValueError,TypeError):structured={}
                            response.update(actual_audio_review=structured,qualified_audio_observations=qualifies_as_audio_review(structured,count/rate),human_listening=False,prompt_fingerprint=recipe,prompt=prompt)
                        record.write_text(json.dumps(response,ensure_ascii=False,indent=2),encoding='utf-8')
                    if response.get('input_sha256')!=checksum or response.get('source_sha256')!=source_sha:raise ValueError('실제 오디오 검토 캐시의 원본이 다릅니다.')
                    reports.append(response)
        (directory/'audio-inputs.json').write_text(json.dumps(reports,ensure_ascii=False,indent=2),encoding='utf-8')
        return reports
    finally:
        try:
            if not owner.stopped and not owner.stop():raise RuntimeError('이 작업의 오디오 모델 종료를 확인하지 못했습니다.')
        finally:owner.close();log.close()

"""Actual waveform review with an owned local Qwen audio server; no paid review API."""
import argparse,base64,hashlib,json,secrets,socket,subprocess,time
from pathlib import Path
import requests
import imageio_ffmpeg

def main():
 p=argparse.ArgumentParser();p.add_argument('jobs');p.add_argument('--runtime',required=True);p.add_argument('--out',required=True);a=p.parse_args()
 out=Path(a.out);out.mkdir(parents=True,exist_ok=True);runtime=Path(a.runtime);jobs=json.loads(Path(a.jobs).read_text(encoding='utf-8'))
 with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 key=secrets.token_hex(24);auth=out/'session.key';auth.write_text(key,encoding='utf-8');base=f'http://127.0.0.1:{port}'
 command=[str(runtime/'bin/llama-server.exe'),'-m',str(runtime/'Qwen2.5-Omni-3B-Q4_K_M.gguf'),'--mmproj',str(runtime/'mmproj-Qwen2.5-Omni-3B-Q8_0.gguf'),'--host','127.0.0.1','--port',str(port),'--api-key-file',str(auth),'-c','8192','-ngl','99','-t','6','-np','1','--no-webui','--jinja']
 log=(out/'server.log').open('w',encoding='utf-8');process=subprocess.Popen(command,stdout=log,stderr=log,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
 (out/'owned-server.json').write_text(json.dumps({'pid':process.pid,'port':port,'owned':True,'runtime':str(runtime),'ephemeral_key_retained':False}),encoding='utf-8')
 try:
  for _ in range(180):
   if process.poll() is not None:raise RuntimeError('Audio review runtime exited: '+(out/'server.log').read_text(encoding='utf-8',errors='replace')[-1200:])
   try:
    if requests.get(base+'/health',timeout=2).ok:break
   except requests.RequestException:pass
   time.sleep(1)
  else:raise RuntimeError('Local audio review readiness timed out')
  for job in jobs:
   files=job.get('files') or [job['file']];hashes=[hashlib.sha256(Path(f).read_bytes()).hexdigest() for f in files];target=out/(job['id']+'.json')
   if target.exists():
    saved=json.loads(target.read_text(encoding='utf-8'))
    if saved.get('source_sha256')==hashes and saved.get('prompt')==job['prompt']:continue
    raise RuntimeError('Preserve earlier audio review; use a new version directory')
   content=[];inputs=[]
   for i,f in enumerate(files):
    wave=out/(job['id']+'-'+str(i)+'.wav')
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),'-v','error','-y','-i',f,'-ss',str(job.get('start',0)),'-t',str(job.get('duration',30)),'-ac','1','-ar','16000','-c:a','pcm_s16le',str(wave)],check=True,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    raw=wave.read_bytes();inputs.append({'file':str(wave),'sha256':hashlib.sha256(raw).hexdigest()})
    content.extend([{'type':'text','text':'Recording '+chr(65+i)},{'type':'input_audio','input_audio':{'data':base64.b64encode(raw).decode(),'format':'wav'}}])
   content.append({'type':'text','text':job['prompt']})
   response=requests.post(base+'/v1/chat/completions',headers={'Authorization':'Bearer '+key},json={'messages':[{'role':'system','content':'You review actual recorded audio. Report only audible observations with specific evidence. State uncertainty. Do not infer images, use generic approval, or pretend to be a human listener.'},{'role':'user','content':content}],'max_tokens':420,'temperature':0,'stream':False,'cache_prompt':False},timeout=600);response.raise_for_status()
   record={**job,'source_sha256':hashes,'waveform_inputs':inputs,'actual_audio_input':True,'human_listening':False,'cache_prompt':False,'model':'Qwen2.5-Omni-3B Q4_K_M','runtime':'official llama.cpp Vulkan b12774','paid_calls':0,'answer':response.json()['choices'][0]['message']['content']}
   target.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps({'id':job['id'],'answer':record['answer']},ensure_ascii=False),flush=True)
 finally:
  process.terminate()
  try:process.wait(timeout=15)
  except subprocess.TimeoutExpired:process.kill();process.wait()
  log.close();auth.unlink(missing_ok=True)
if __name__=='__main__':main()

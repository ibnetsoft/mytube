from pathlib import Path
import json,zipfile,hashlib
root=Path.cwd();out=root/'output/air-motion-006-20261204';old=root/'output/air-motion-005-20261204';files=json.loads((old/'asset-map.json').read_text(encoding='utf-8'));voice=Path(json.loads((old/'fixture.json').read_text(encoding='utf-8'))['voice'])
for name in ['a','b','e']:
 plan=json.loads((out/f'plan-{name}.json').read_text(encoding='utf-8'));assets=[];entries={}
 for a in plan['assets']:
  file=Path(files[a['id']]);key='assets/'+a['sha256']+file.suffix;entries[key]=file;assets.append({'id':a['id'],'sha256':a['sha256'],'file':key})
 manifest={'contract':'air_motion_bundle/v1','qualification':'technical_fixture','plan':plan,'assets':assets,'audio':{'file':'audio/recording.mp3','sha256':plan['audio']['sha256']},'pcm':{'file':'audio/decoded.f32le','sha256':plan['audio']['pcm']['sha256']}}
 archive=out/f'input-{name}.zip'
 with zipfile.ZipFile(archive,'x',compression=zipfile.ZIP_DEFLATED)as z:
  z.writestr('motion-input.json',json.dumps(manifest));z.write(voice,'audio/recording.mp3')
  for key,file in entries.items():z.write(file,key)
 payload={'contract':'air_motion_job/v1','renderer':'air_worker_canvas_ffmpeg','project_id':plan['projectId'],'plan_sha256':plan['planHash'],'bundle_sha256':hashlib.sha256(archive.read_bytes()).hexdigest(),'bundle':{'local_path':str(archive)},'qualification':'technical_fixture'};(out/f'job-{name}.json').write_text(json.dumps(payload,indent=2),encoding='utf-8')
 print(name,plan['ledger']['frameCount'],archive.stat().st_size)

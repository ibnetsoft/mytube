"""Reuse existing 006 and locally authorized 007R assets; never generate media."""
from pathlib import Path
import hashlib,json,zipfile,sys,subprocess
ROOT=Path(__file__).resolve().parents[1]
out=Path(sys.argv[1]).resolve()
if not out.is_relative_to(ROOT/'output'):raise ValueError('Local output scope required')
assets=out/'m6-assets';assets.mkdir(exist_ok=False)
old=ROOT/'output/air-motion-006-20261204';actual=ROOT/'output/air-motion-007r-20261204/final'
files={}
with zipfile.ZipFile(old/'input-e.zip')as archive:
    m=json.loads(archive.read('motion-input.json'))
    for record in m['assets']:
        data=archive.read(record['file']);assert hashlib.sha256(data).hexdigest()==record['sha256']
        target=assets/Path(record['file']).name
        if target.exists():assert target.read_bytes()==data
        else:target.write_bytes(data)
        files[record['id']]=str(target)
    voice=out/'existing-m6-recording.mp3';voice.write_bytes(archive.read(m['audio']['file']))
files.update({'actual-'+key:value for key,value in json.loads((actual/'asset-map.json').read_text(encoding='utf-8')).items()})
(out/'asset-map.json').write_text(json.dumps(files,indent=2),encoding='utf-8')
(out/'audio-scope.json').write_text(json.dumps({'existing_voice_sha256':hashlib.sha256(voice.read_bytes()).hexdigest(),'input_voice_seconds':220107/48000,'technical_output_seconds':900,'audio_after_existing_voice':'Existing renderer pads silence; not15 minutes of dialogue or full-length PCM input stress','actual_007R_character_speech':'none; expression patches remain explicit technical pose charts','new_TTS':False},indent=2),encoding='utf-8')
print('Reused exact existing short PCM voice and both asset libraries; long visual schedule next')

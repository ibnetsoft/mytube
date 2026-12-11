"""Original music/Foley generation with request receipts, decoded files and actual-input review."""
from pathlib import Path
import hashlib,json,math,os,subprocess,uuid,wave
import requests

def generate(value,job,directory,fresh,upload):
    from worker.generated_sfx import generate as sfx_generate,decode
    from worker.ae_media_utils import ffmpeg
    from worker.story_audio_review import review
    cues=value.get('sfx',[]);music=value.get('music');rows=job['input']['subtitles']
    if not isinstance(cues,list) or len(cues)>120:raise ValueError('효과음 구성 수가 잘못됐습니다.')
    files=[];placements=[];assets=[];seen=set()
    def asset(path,role,scene=None):
        storage=upload(path,job,'audio/wav',fresh);ident=str(uuid.uuid5(uuid.UUID(job['id']),role+storage['sha256']))
        if ident in seen:return ident
        seen.add(ident)
        with wave.open(str(path),'rb') as wav:duration=wav.getnframes()/wav.getframerate()
        assets.append({'id':ident,'project_id':job['input']['project_id'],'scene_number':scene,'asset_type':'other','file_name':path.name,'mime_type':'audio/wav','file_size':path.stat().st_size,'status':'uploaded',
            'metadata':{**storage,'audio_role':role,'kind':'story_generated_sound','provider':'elevenlabs','duration_seconds':duration}})
        files.append({'path':str(path),'sha256':storage['sha256']});return ident
    for cue in cues:
        if not isinstance(cue.get('id'),str) or not cue['id'].strip() or any(c['id']==cue['id'] for c in placements):raise ValueError('효과음 큐 ID가 없거나 중복됐습니다.')
        index=cue.get('subtitle_index');offset=cue.get('offset_seconds');duration=cue.get('duration_seconds');volume=cue.get('volume_db')
        if type(index) is not int or not 0<=index<len(rows) or rows[index]['scene_number']!=cue.get('scene_number') or type(offset) not in (int,float) or not math.isfinite(offset) or offset<0 or type(duration) not in (int,float) or not .5<=duration<=30 or type(volume) not in (int,float) or not -60<=volume<=0 or not isinstance(cue.get('prompt'),str) or not 1<=len(cue['prompt'])<=2000 or not str(cue.get('reason','')).strip():raise ValueError('실제 대사 시계·재질에 연결된 효과음이 필요합니다.')
        row=rows[index];start=float(row.get('start_num',row.get('start_time',0)))+offset
        ends=[float(r.get('end_num',r.get('end_time',0))) for r in rows if r['scene_number']==row['scene_number']]
        if not ends or start>=max(ends):raise ValueError('효과음이 확정 씬 범위를 벗어납니다.')
        fingerprint=hashlib.sha256(json.dumps([cue['prompt'],duration]).encode()).hexdigest();raw=directory/(fingerprint+'.raw');clean=directory/(fingerprint+'.wav')
        fresh()
        if not clean.is_file():sfx_generate({**cue,'id':cue['id']},raw,directory/(fingerprint+'.request.json'));fresh();decode(raw,clean)
        ident=asset(clean,'sfx',cue['scene_number'])
        placements.append({'id':cue['id'],'asset_id':ident,'scene_number':cue['scene_number'],'subtitle_index':index,'subtitle_id':row.get('id'),'subtitle_text':row['text'],'start':start,'duration':min(duration,max(ends)-start),'volume_db':volume,'enabled':True})
    bgm=None
    if music is not None:
        if not isinstance(music,dict) or music.get('instrumental') is not True or not isinstance(music.get('prompt'),str) or not 20<=len(music['prompt'])<=2000 or type(music.get('duration_seconds')) is not int or not 30<=music['duration_seconds']<=180:raise ValueError('원본 멜로디를 복제하지 않는 인스트루멘털 음악 지시가 필요합니다.')
        raw=directory/'music.mp3';clean=directory/'music.wav';ticket=directory/'music-request.json'
        if not raw.is_file():
            if ticket.is_file():raise RuntimeError('이전 음악 생성 응답이 불명확합니다. 요청 영수증을 보존했으며 중복 결제하지 않았습니다.')
            key=os.getenv('ELEVENLABS_API_KEY')
            if not key:
                from config import Config
                key=Config.ELEVENLABS_API_KEY
            if not key:raise RuntimeError('ElevenLabs 음악 생성 연결 설정이 없습니다.')
            ticket.write_text(json.dumps({'state':'requesting','prompt':music['prompt'],'length_ms':music['duration_seconds']*1000}),encoding='utf-8')
            fresh();response=requests.post('https://api.elevenlabs.io/v1/music',headers={'xi-api-key':key},json={'prompt':music['prompt'],'music_length_ms':music['duration_seconds']*1000,'force_instrumental':True},timeout=(10,240))
            if response.status_code in (400,401,403,422,429):ticket.unlink(missing_ok=True)
            if not response.ok or not 100< len(response.content)<40_000_000:raise RuntimeError('ElevenLabs 음악 생성 응답 오류: '+str(response.status_code))
            raw.write_bytes(response.content);ticket.unlink(missing_ok=True)
        fresh()
        if not clean.is_file():subprocess.run([ffmpeg(),'-y','-v','error','-i',str(raw),'-vn','-ar','48000','-ac','2','-c:a','pcm_s16le',str(clean)],check=True,capture_output=True,timeout=120)
        bgm=asset(clean,'bgm')
    observations=review(files,directory/'generated-sound-review',Path(os.getenv('AIR_STORY_WORKSPACE',str(Path(__file__).resolve().parents[1]))),fresh) if files else []
    return {'assets':assets,'sfx_cues':placements,**({'bgm_asset_id':bgm} if bgm else {}),'quality_notes':value['quality_notes'],'actual_sound_inputs':observations}

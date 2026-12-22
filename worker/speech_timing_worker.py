"""Existing local worker's advisory role. Only its review queue may be written."""
from __future__ import annotations
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import copy
import math

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def quality_notes(rows, gaps):
    notes = []
    for row in rows:
        clock_difference=any(isinstance(row.get('editor_'+key),(int,float)) and abs(row['editor_'+key]-row[key])>1/24 for key in ('start','end'))
        if row.get('status') == 'measured' and not clock_difference:
            continue
        reasons = []
        if clock_difference:reasons.append('저장된 자막 시간표와 녹음 기준 시간표가 다릅니다')
        if row.get('missing_word_count') or row.get('missing_character_count'):reasons.append('일부 음절의 정렬 시점이 누락되었습니다')
        if row.get('ending_at_window_boundary'): reasons.append('말끝 추정이 저장된 구간 경계에 붙었습니다')
        if (row.get('minimum_ctc_score') or 0) < .5: reasons.append('일부 발음의 정렬 신뢰도가 낮습니다')
        if not row.get('activity_crosscheck', {}).get('ctc_agrees_within_60ms'): reasons.append('발화 검출과 정렬 시점이 다릅니다')
        notes.append({'kind': 'speech_timing_uncertain', 'row': row['row'], 'scene_number': row.get('scene_number'),
            'start': row['start'], 'end': row['end'], 'reasons': reasons,
            'message': ' · '.join(reasons) or '발화 시점을 확인해 주세요.', 'automatic_timing_change': False})
    for gap in gaps:
        if gap['status'] == 'within_one_frame': continue
        before = next(r for r in rows if r['row'] == gap['from_row'])
        after = next(r for r in rows if r['row'] == gap['to_row'])
        notes.append({'kind': 'speech_gap_uncertain', 'row': after['row'], 'scene_number': after.get('scene_number'),
            'start': before['end'], 'end': after['start'],
            'ctc_gap_seconds': gap.get('seconds'), 'vad_gap_seconds': gap.get('vad_seconds'),
            'message': '앞 대사와의 간격을 확인해 주세요. 모델 추정값이며 기존 간격은 유지됩니다.',
            'automatic_timing_change': False})
    return notes


def analyze(source, recording, work):
    """In the optional model venv, using a disposable derived WAV only."""
    import numpy as np
    import soundfile as sf
    from worker.whisperx_timing_review import run_review
    from worker.ae_media_utils import ffmpeg
    original_sha = hashlib.sha256(recording.read_bytes()).hexdigest()
    if original_sha != source['audio_sha256']: raise ValueError('Original recording SHA mismatch')
    rows=copy.deepcopy(source['rows'])
    offset=float(rows[0]['start']); ending=float(rows[-1]['end'])
    if not all(math.isfinite(v) for v in (offset,ending)) or offset<0 or not 0<ending-offset<=90:
        raise ValueError('Analysis window exceeds the bounded timing review range')
    derived = work / 'analysis-only.wav'
    subprocess.run([ffmpeg(), '-v', 'error', '-n', '-ss',str(offset),'-i', str(recording),'-t',str(ending-offset+.1), '-vn', '-ac', '1', '-ar', '48000',
        '-c:a', 'pcm_s16le', str(derived)], check=True, capture_output=True, timeout=90,
        creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    samples, rate = sf.read(derived, dtype='float32')
    for row in rows:
        row['start']-=offset;row['end']-=offset
    needed=round((ending-offset)*rate);padding=max(0,needed-len(samples))
    if padding>round(rate*.05):raise ValueError('Stored speech exceeds the decoded recording')
    if padding:
        samples=np.pad(samples,(0,padding));sf.write(derived,samples,rate,subtype='PCM_16')
    snapshot = {'contract': 'air_motion_snapshot/v1', 'cuts': [{'animation': {'faces': [{'mode': 'mouth', 'speech': rows}]}}],
        'audio': {'sha256': hashlib.sha256(derived.read_bytes()).hexdigest(), 'pcm': {'sampleRate': rate,
            'sampleCount': len(samples), 'sha256': hashlib.sha256(samples.astype('<f4').tobytes()).hexdigest()}}}
    file = work / 'snapshot.json'; file.write_text(json.dumps(snapshot, ensure_ascii=False), encoding='utf8')
    result = run_review(file, derived, work / 'alignment.json', language=source['language'].split('-')[0],
        model_dir=os.environ.get('AIR_SPEECH_TIMING_MODEL_CACHE'))
    if hashlib.sha256(recording.read_bytes()).hexdigest() != original_sha: raise ValueError('Original recording changed')
    # Bound queue size: keep uncertainty evidence, not the full CTC word tensors.
    keep = {'row','scene_number','start','end','editor_start','editor_end','status','measured_onset','measured_ending',
        'minimum_ctc_score','ending_at_window_boundary','missing_character_count','missing_word_count','activity_crosscheck'}
    for row in result['rows']:
        for field in ('start','end','measured_onset','measured_ending'):
            if row.get(field) is not None:row[field]+=offset
        for field in ('onset','ending'):
            if row.get('activity_crosscheck',{}).get(field) is not None:row['activity_crosscheck'][field]+=offset
    return {'rows': [{k:v for k,v in r.items() if k in keep} for r in result['rows']],
        'gaps': result['gaps'], 'model': result['model'], 'versions': result['versions'],
        'original_audio_sha256': original_sha, 'derived_analysis_audio_sha256': result['audio_sha256'],
        'analysis_origin_seconds':offset,'analysis_padding_samples':padding}


def rpc(name, values):
    import requests
    from worker import worker_config  # existing connection loader, no secrets printed
    base=(os.getenv('NEXT_PUBLIC_SUPABASE_URL') or os.getenv('SUPABASE_URL') or '').rstrip('/')
    key=os.getenv('SUPABASE_SERVICE_ROLE_KEY', '')
    if not base or not key: raise RuntimeError('Worker database connection unavailable')
    response=requests.post(base+'/rest/v1/rpc/'+name,json=values,
        headers={'apikey':key,'Authorization':'Bearer '+key},timeout=(5,25))
    response.raise_for_status(); return response.json()


def run_once():
    from worker import worker_config
    from worker.ae_highlight_worker import _download_gcs_file, GcsRef
    claimed=rpc('claim_std_speech_timing',{})
    if not claimed: return {'idle':True}
    job=claimed[0]; source=job['input']; previous=job.get('result') or {}
    finish={'p_id':job['id'],'p_token':job['lease_token']}
    try:
        executable=Path(os.getenv('AIR_SPEECH_TIMING_PYTHON',''))
        if not executable.is_file(): raise RuntimeError('WhisperX local runtime unavailable')
        home=Path(os.getenv('AIR_SPEECH_TIMING_WORK_DIR',str(worker_config.OUTPUT_DIR/'speech-timing')))
        work=home/job['id']/job['lease_token']; work.mkdir(parents=True,exist_ok=True)
        recording=home/'recordings'/source['audio_sha256']/'recording.bin'
        if not recording.exists() or hashlib.sha256(recording.read_bytes()).hexdigest()!=source['audio_sha256']:
            download=work/'recording.download'
            _download_gcs_file(GcsRef(source['gcs_bucket'],source['gcs_path']),download)
            if hashlib.sha256(download.read_bytes()).hexdigest()!=source['audio_sha256']:raise ValueError('Downloaded recording SHA mismatch')
            recording.parent.mkdir(parents=True,exist_ok=True);download.replace(recording)
        done=previous.get('reviewed_rows',[]); offset=len(done)
        batch={**source,'rows':source['rows'][offset:offset+8]}
        while len(batch['rows'])>1 and batch['rows'][-1]['end']-batch['rows'][0]['start']>90:batch['rows'].pop()
        request=work/'source.json';request.write_text(json.dumps(batch,ensure_ascii=False),encoding='utf8')
        env={**os.environ,'HF_HUB_OFFLINE':os.getenv('AIR_SPEECH_TIMING_OFFLINE','0'),'HF_HUB_DISABLE_TELEMETRY':'1','PYTHONIOENCODING':'utf-8',
            'HF_HOME':os.getenv('AIR_SPEECH_TIMING_HF_HOME',str(home/'models')),
            'NLTK_DATA':os.getenv('AIR_SPEECH_TIMING_NLTK_DATA',str(home/'nltk')),
            'TEMP':str(work),'TMP':str(work)}
        call=subprocess.run([str(executable),'-m','worker.speech_timing_worker','--analyze',str(request),
            '--recording',str(recording),'--work',str(work)],cwd=ROOT,env=env,capture_output=True,timeout=180,
            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        (work/'analysis.stderr').write_bytes(call.stderr)
        if call.returncode: raise RuntimeError('WhisperX alignment did not complete; see local evidence')
        measured=json.loads((work/'result.json').read_text(encoding='utf8'))
        rows=done+measured['rows'];gaps=(previous.get('gaps') or [])+measured['gaps']
        if done and measured['rows']:
            a,b=done[-1],measured['rows'][0]
            ctc=None if a.get('measured_ending') is None or b.get('measured_onset') is None else b['measured_onset']-a['measured_ending']
            va,vb=a.get('activity_crosscheck',{}),b.get('activity_crosscheck',{})
            vad=None if va.get('ending') is None or vb.get('onset') is None else vb['onset']-va['ending']
            supported=a['status']==b['status']=='measured' and ctc is not None
            status=('within_one_frame' if abs(ctc-.17)<=1/24 else 'review_gap') if supported else 'uncertain'
            gaps.append({'from_row':a['row'],'to_row':b['row'],'seconds':ctc,'vad_seconds':vad,
                         'status':status,'automatic_timing_change':False})
        result={'contract':'std_speech_timing_result/v1','source_hash':job['source_hash'],
            'reviewed_rows':rows,'gaps':gaps,'quality_notes':quality_notes(rows,gaps),
            'model':measured['model'],'versions':measured['versions'],'automatic_timing_changes':False,
            'evidence_sha256':hashlib.sha256((work/'alignment.json').read_bytes()).hexdigest()}
        accepted=rpc('finish_std_speech_timing',{**finish,'p_result':result,'p_complete':len(rows)==len(source['rows'])})
        return {'job_id':job['id'],'accepted':accepted,'reviewed':len(rows),'total':len(source['rows'])}
    except Exception as error:
        # Only this queue is written. Missing runtime/models/decoder/network never
        # change narration, timing, production readiness or existing quality notes.
        rpc('finish_std_speech_timing',{**finish,'p_result':None,'p_error':str(error)[:250]})
        return {'job_id':job['id'],'retry_wait':True,'error_type':type(error).__name__}


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--once',action='store_true')
    parser.add_argument('--analyze',type=Path);parser.add_argument('--recording',type=Path);parser.add_argument('--work',type=Path)
    args=parser.parse_args()
    if args.analyze:
        result=analyze(json.loads(args.analyze.read_text(encoding='utf8')),args.recording,args.work)
        (args.work/'result.json').write_text(json.dumps(result,ensure_ascii=False),encoding='utf8')
    else: print(json.dumps(run_once()))

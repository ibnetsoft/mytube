"""Read-only verification of a chat-bound, registered replacement scene clip."""
import hashlib
import json
import re
from datetime import datetime
from pathlib import Path
from urllib.parse import quote


def manifest_path(root, request_id):
    return Path(root) / 'chat' / 'results' / (hashlib.sha256(request_id.encode()).hexdigest() + '.json')


def registered_file_hash(metadata, expected_size, check_cancel=lambda:None):
    import requests
    from worker.gcs_media_storage import _gcs_credentials
    bucket, path = metadata.get('gcs_bucket'), metadata.get('gcs_path')
    if not isinstance(bucket, str) or not bucket or not isinstance(path, str) or not path:
        raise ValueError('웹에 등록된 영상 저장소를 확인하지 못했습니다.')
    credentials, _ = _gcs_credentials()
    url = 'https://storage.googleapis.com/storage/v1/b/' + quote(bucket, safe='') + '/o/' + quote(path, safe='') + '?alt=media'
    digest, size = hashlib.sha256(), 0
    with requests.get(url, headers={'Authorization': 'Bearer ' + credentials.token}, stream=True, timeout=(10, 60)) as response:
        if response.status_code != 200:
            raise ValueError('웹에 등록된 영상 파일을 읽지 못했습니다.')
        for block in response.iter_content(1024 * 1024):
            check_cancel()
            size += len(block)
            if size > expected_size:
                raise ValueError('웹 영상과 로컬 결과의 파일 크기가 다릅니다.')
            digest.update(block)
    return digest.hexdigest(), size


def verify_result(task, manifest, workspace, store=None, probe=None, remote_hash=None, check_cancel=lambda:None, output_root=None):
    from worker.script_worker_store import ScriptStore
    check_cancel()
    if task.get('_scene_tool_plan_file'):
        from worker.scene_tool_orchestrator import CONTRACT,DONE
        plan_file=Path(task['_scene_tool_plan_file']).resolve()
        allowed=(Path(output_root)/'chat'/'execution'/task['id']/str(task.get('_artifact_attempt',task.get('attempt',1)))).resolve() if output_root else None
        if not allowed or plan_file.parent!=allowed or not plan_file.is_file() or plan_file.stat().st_size>1000000:
            raise ValueError('현재 실행의 씬 복합 연출 계획과 실행 기록을 확인하지 못했습니다.')
        graph=json.loads(plan_file.read_text(encoding='utf-8'))
        if graph.get('contract')!=CONTRACT or not graph.get('steps') or any(s.get('state') not in DONE for s in graph['steps'].values()):
            raise ValueError('씬 복합 연출의 실제 도구 실행이 완료되지 않았습니다.')
        reviews=[graph['steps'].get(s['id'],{}).get('result',{}) for s in graph.get('plan',{}).get('steps',[]) if s.get('tool')=='output_review']
        if not any(r.get('actual_frames_reviewed') is True and r.get('actual_audio_reviewed') is True and any(f.get('sha256')==manifest.get('sha256') for f in r.get('files',[])) for r in reviews):
            raise ValueError('현재 완료 영상 SHA의 실제 화면·청취 검토가 연결되지 않았습니다.')
        final=(graph['steps'].get(graph.get('plan',{}).get('final_output')) or {}).get('result') or {}
        shas=[final.get('sha256'),(final.get('result') or {}).get('sha256'),(final.get('rendered_output') or {}).get('sha256')]
        if manifest.get('sha256') not in shas:raise ValueError('중간 출력이 최종 복합 렌더 대신 연결되었습니다.')
    context, receipt = task['context'], task['receipt']
    expected = {'contract': 'ai_chat_scene_result/v1', 'request_id': task['id'],
                'project_id': context['project_id'], 'scene_number': context['scene_number'],
                'direction_revision': receipt['draft_revision'], 'kind': 'video'}
    if task.get('_attempt_id'):
        expected.update(attempt_id=task['_attempt_id'],attempt=task.get('_artifact_attempt',task.get('attempt',1)))
    if any(manifest.get(key) != value for key, value in expected.items()):
        raise ValueError('결과의 요청·프로젝트·씬 연결이 일치하지 않습니다.')
    asset_id, sha = manifest.get('asset_id', ''), manifest.get('sha256', '')
    if (not re.fullmatch(r'[a-f0-9-]{36}', asset_id) or not re.fullmatch(r'[a-f0-9]{64}', sha)
            or manifest.get('reviewed_sha256') != sha or not isinstance(manifest.get('review_notes'), str)
            or not manifest['review_notes'].strip()):
        raise ValueError('결과 파일과 검수 기록을 확인하지 못했습니다.')
    path = Path(manifest.get('local_path', '')).resolve()
    allowed = [Path(workspace).resolve()]
    if output_root is not None:
        allowed.append((Path(output_root)/'chat'/'execution'/task['id']).resolve())
    try:
        from worker import worker_config
        allowed.extend([worker_config.OUTPUT_DIR.resolve(), worker_config.TEMP_DIR.resolve()])
    except ImportError:
        pass
    if path.suffix.lower() != '.mp4' or not any(path.is_relative_to(root) for root in allowed) or not path.is_file():
        raise ValueError('완료된 로컬 영상 파일을 확인하지 못했습니다.')
    before = path.stat()
    if before.st_size <= 0:
        raise ValueError('결과 영상이 비어 있습니다.')
    digest = hashlib.sha256()
    with path.open('rb') as source:
        for block in iter(lambda: source.read(1024 * 1024), b''):
            check_cancel();digest.update(block)
    if digest.hexdigest() != sha:
        raise ValueError('결과 영상의 SHA가 등록 기록과 다릅니다.')
    if probe is None:
        from imageio_ffmpeg import count_frames_and_secs
        probe = count_frames_and_secs
    check_cancel();frames, duration = probe(str(path));check_cancel()
    if frames <= 0 or duration <= 0:
        raise ValueError('결과 영상을 재생 가능한 파일로 확인하지 못했습니다.')
    expected_duration = task.get('_baseline', {}).get('duration_seconds')
    if expected_duration and abs(float(expected_duration) - duration) > .12:
        raise ValueError('결과 영상이 확정된 씬 길이와 다릅니다.')
    store = store or ScriptStore()
    check_cancel()
    rows, _ = store.request('GET', 'std_project_scenes', params={
        'select': 'scene_number,video_asset_id:metadata->>video_asset_id,preview:metadata->director_visual_preview',
        'project_id': 'eq.' + context['project_id'], 'scene_number': 'eq.' + str(context['scene_number']), 'limit': '1'})
    row = rows[0] if rows else {}
    preview = row.get('preview') or {}
    if row.get('video_asset_id') != asset_id or preview.get('asset_id') != asset_id or preview.get('sha256') != sha:
        raise ValueError('완료 영상이 해당 웹 씬에 선택되어 있지 않습니다.')
    if task.get('_baseline', {}).get('asset_id') == asset_id:
        raise ValueError('수정 전 영상을 새 완료 결과로 사용할 수 없습니다.')
    check_cancel()
    assets, _ = store.request('GET', 'std_project_assets', params={'select': 'id,metadata,status,created_at',
        'project_id': 'eq.' + context['project_id'], 'scene_number': 'eq.' + str(context['scene_number']),
        'asset_type': 'eq.video', 'id': 'eq.' + asset_id, 'limit': '1'})
    asset = assets[0] if assets else {}
    metadata = asset.get('metadata') or {}
    if task.get('_attempt_id') and metadata.get('ai_chat_attempt_id')!=task['_attempt_id']:
        raise ValueError('다른 실행 회차의 결과입니다.')
    if (asset.get('status') not in ('uploaded', 'ready', 'completed') or metadata.get('sha256') != sha
            or metadata.get('ai_chat_request_id') != task['id']
            or metadata.get('source_draft_revision') != receipt['draft_revision']):
        raise ValueError('영상 자산이 이번 수정 요청에 연결되지 않았습니다.')
    try:
        created = datetime.fromisoformat(asset['created_at'].replace('Z', '+00:00')).timestamp()
        if created < task['created_at'] - 1:
            raise ValueError()
    except (ValueError, KeyError, TypeError):
        raise ValueError('수정 요청 이전의 영상 자산입니다.')
    check_cancel()
    remote_sha, remote_size = remote_hash(metadata,before.st_size) if remote_hash else registered_file_hash(metadata,before.st_size,check_cancel)
    check_cancel()
    if remote_sha != sha or remote_size != before.st_size:
        raise ValueError('웹 영상과 검증한 로컬 결과의 SHA가 다릅니다.')
    after = path.stat()
    if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
        raise ValueError('검증 중 결과 파일이 변경되었습니다.')
    return {'kind': 'video', 'asset_id': asset_id, 'sha256': sha, 'duration_seconds': duration,
            'review_notes': manifest['review_notes'][:2000], '_local_path': str(path),
            '_size': after.st_size, '_mtime_ns': after.st_mtime_ns}


def read_manifest(path):
    path = Path(path)
    if path.stat().st_size > 64000:
        raise ValueError('결과 영수증이 너무 큽니다.')
    result = json.loads(path.read_text(encoding='utf-8'))
    if not isinstance(result, dict):
        raise ValueError('결과 영수증 형식을 확인해 주세요.')
    return result

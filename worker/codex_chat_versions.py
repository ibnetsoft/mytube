"""Compare immutable chat source/results and select a version with scene CAS."""
import hashlib
import re
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote


def scene(store, task):
    rows, _ = store.request('GET', 'std_project_scenes', params={
        'select': 'id,updated_at,metadata', 'project_id': 'eq.'+task['context']['project_id'],
        'scene_number': 'eq.'+str(task['context']['scene_number']), 'limit': '1'})
    if not rows: raise ValueError('대상 씬을 찾지 못했습니다.')
    return rows[0]


def asset(store, task, identity):
    if not re.fullmatch(r'[a-f0-9-]{36}', identity or ''):
        raise ValueError('수정 전 영상이 기록되지 않은 요청입니다.')
    rows, _ = store.request('GET', 'std_project_assets', params={
        'select': 'id,status,metadata,file_size', 'project_id': 'eq.'+task['context']['project_id'],
        'scene_number': 'eq.'+str(task['context']['scene_number']), 'asset_type': 'eq.video',
        'id': 'eq.'+identity, 'limit': '1'})
    if not rows or rows[0]['status'] not in ('uploaded', 'assigned'):
        raise ValueError('이 씬의 보관된 영상 버전을 찾지 못했습니다.')
    row = rows[0]
    metadata = row.get('metadata') or {}
    media = {**(metadata.get('result') or {}), **metadata}
    if not re.fullmatch(r'[a-f0-9]{64}', media.get('sha256', '')) or not media.get('gcs_bucket') or not media.get('gcs_path'):
        raise ValueError('보관된 영상의 파일 검증 정보를 찾지 못했습니다.')
    return row, media


def versions(store, task):
    if task.get('state') != 'completed' or not task.get('result'):
        raise ValueError('완료된 수정 작업에서 비교할 수 있습니다.')
    before_id = task.get('_baseline', {}).get('asset_id')
    after, after_media = asset(store, task, task['result']['asset_id'])
    if (after_media.get('ai_chat_request_id') != task['id']
            or after_media['sha256'] != task['result']['sha256']):
        raise ValueError('수정 결과와 요청의 연결이 바뀌었습니다.')
    if task.get('_attempt_id') and after_media.get('ai_chat_attempt_id') != task['_attempt_id']:
        raise ValueError('수정 결과의 실행 회차가 바뀌었습니다.')
    revision = task.get('receipt', {}).get('draft_revision')
    if revision and after_media.get('source_draft_revision') != revision:
        raise ValueError('수정 결과의 지시 연결이 바뀌었습니다.')
    before, before_media = asset(store, task, before_id)
    expected = task.get('_baseline', {}).get('sha256') or after_media.get('source_prior_sha256')
    if expected and expected != before_media['sha256']:
        raise ValueError('수정 전 영상의 파일 기록이 바뀌었습니다.')
    if before['id'] == after['id']: raise ValueError('비교할 서로 다른 영상이 없습니다.')
    return {'before': (before, before_media), 'after': (after, after_media)}


def comparison(store, task):
    pair = versions(store, task)
    row = scene(store, task)
    current = row.get('metadata') or {}
    pointer = current.get('director_visual_preview') or {}
    selected = next((key for key, (item, media) in pair.items() if item['id'] == current.get('video_asset_id')
                     and pointer.get('asset_id') == item['id'] and pointer.get('sha256') == media['sha256']), 'other')
    marker = current.get('ai_chat_video_selection') or {}
    return {'revision': row['updated_at'], 'selected': selected,
            'can_restore': selected == 'after',
            'can_reapply': selected == 'before' and marker.get('request_id') == task['id'],
            **{key: {'asset_id': item['id'], 'sha256': media['sha256']} for key, (item, media) in pair.items()}}


def cached_video(store, task, root, version='before'):
    if version not in ('before', 'after'): raise ValueError('올바르지 않은 영상 버전입니다.')
    _, media = versions(store, task)[version]
    path = Path(root)/'chat'/'comparison'/hashlib.sha256(task['id'].encode()).hexdigest()/(media['sha256']+'.mp4')
    def digest(file):
        h = hashlib.sha256()
        with file.open('rb') as source:
            for block in iter(lambda: source.read(1024*1024), b''): h.update(block)
        return h.hexdigest()
    if path.is_file() and digest(path) == media['sha256']: return path
    import requests
    from worker.gcs_media_storage import _gcs_credentials
    credentials, _ = _gcs_credentials()
    url = 'https://storage.googleapis.com/storage/v1/b/'+quote(media['gcs_bucket'], safe='')+'/o/'+quote(media['gcs_path'], safe='')+'?alt=media'
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix('.tmp')
    try:
        size = 0
        with requests.get(url, headers={'Authorization': 'Bearer '+credentials.token}, stream=True, timeout=(10, 60)) as response:
            response.raise_for_status()
            with temp.open('wb') as target:
                for block in response.iter_content(1024*1024):
                    size += len(block)
                    if size > 2*1024**3: raise ValueError('비교 영상의 허용 크기를 초과했습니다.')
                    target.write(block)
        if digest(temp) != media['sha256']: raise ValueError('보관된 영상의 실제 파일 SHA가 다릅니다.')
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)
    return path


def select_version(store, task, version, expected_revision):
    if version not in ('before', 'after'): raise ValueError('올바르지 않은 영상 버전입니다.')
    pair = versions(store, task)
    row = scene(store, task)
    metadata = row.get('metadata') or {}
    item, media = pair[version]
    pointer = metadata.get('director_visual_preview') or {}
    if metadata.get('video_asset_id') == item['id'] and pointer.get('asset_id') == item['id'] and pointer.get('sha256') == media['sha256']:
        return comparison(store, task)  # A lost response / duplicate click is safe.
    if row['updated_at'] != expected_revision:
        raise ValueError('비교 후 씬이 변경되었습니다. 현재 버전을 다시 확인해 주세요.')
    other_item, other_media = pair['after' if version == 'before' else 'before']
    other = other_item['id']
    if metadata.get('video_asset_id') != other or pointer.get('asset_id') != other or pointer.get('sha256') != other_media['sha256']:
        raise ValueError('다른 작업의 영상이 선택되어 있어 덮어쓰지 않았습니다.')
    if version == 'after' and (metadata.get('ai_chat_video_selection') or {}).get('request_id') != task['id']:
        raise ValueError('이 요청에서 되돌린 영상만 다시 적용할 수 있습니다.')
    stamp = datetime.now(timezone.utc).isoformat()
    url = '/api/std/projects/'+task['context']['project_id']+'/assets/file?assetId='+item['id']
    preview = media.get('scene_directed_preview')
    if version == 'before':
        preview = task.get('_baseline', {}).get('preview') or preview
        if not preview:
            preview = next((entry.get('previous_director_visual_preview') for entry in reversed(metadata.get('scene_video_version_history') or [])
                            if entry.get('previous_video_asset_id') == item['id'] and entry.get('new_asset_id') == pair['after'][0]['id']), None)
    # Preserve source-bound media review receipts; never restore old scene edits.
    binding = dict(preview) if preview and preview.get('asset_id') == item['id'] and preview.get('sha256') == media['sha256'] else {
        key: media[key] for key in ('storage_provider','gcs_bucket','gcs_path','width','height','fps','frames','duration_seconds','renderer') if key in media}
    binding.update(asset_id=item['id'], sha256=media['sha256'])
    marker = {'request_id': task['id'], 'version': version, 'asset_id': item['id'], 'at': stamp}
    history = list(metadata.get('scene_video_version_history') or [])
    history.append({'captured_at': stamp, 'reason': 'AI채팅 이전 영상 복원' if version == 'before' else 'AI채팅 수정 영상 다시 적용',
                    'request_id': task['id'], 'previous_video_asset_id': metadata.get('video_asset_id'),
                    'previous_video_url': metadata.get('video_url'), 'previous_director_visual_preview': pointer,
                    'new_asset_id': item['id']})
    updated = {**metadata, 'video_asset_id': item['id'], 'video_url': url, 'director_visual_preview': binding,
               'ai_chat_video_selection': marker, 'scene_video_version_history': history}
    rows, _ = store.request('PATCH', 'std_project_scenes', params={
        'id': 'eq.'+row['id'], 'project_id': 'eq.'+task['context']['project_id'], 'updated_at': 'eq.'+row['updated_at'],
        'metadata->>video_asset_id': 'eq.'+other}, body={'metadata': updated, 'updated_at': stamp}, prefer='return=representation')
    if not rows: raise ValueError('다른 편집이 먼저 저장되어 복원을 적용하지 않았습니다. 비교를 다시 열어 주세요.')
    result = comparison(store, task)
    if result['selected'] != version: raise ValueError('영상 선택 결과를 재확인하지 못했습니다. 비교를 다시 열어 주세요.')
    return result

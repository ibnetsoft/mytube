"""Compact dashboard rows for individually requested scene renders."""


def scene_request_jobs(query):
    rows = query('std_project_assets', {
        'select': ('id,scene_number,created_at,updated_at,project_id,state:metadata->>state,'
                   'action:metadata->current_activity->>action,active_effects:metadata->current_activity->effects,'
                   'selected:metadata->scene_effect_directions,result_effects:metadata->result->effects,'
                   'sha:metadata->result->>sha256,path:metadata->result->>gcs_path,bucket:metadata->result->>gcs_bucket,'
                   'error:metadata->>error,project:std_projects!inner(id,title,topic_queue_id,status)'),
        'metadata->>kind': 'eq.wuxia_scene_ae', 'status': 'in.(assigned,uploaded)',
        'project.status': 'not.in.(canceled,cancelled)', 'order': 'created_at.desc,id.desc', 'limit': '100',
    })
    jobs = []
    for row in rows:
        project = row['project']
        state = row['state']
        ready = state == 'ready' and bool(row.get('path') and row.get('bucket') and row.get('sha'))
        effects = (row.get('result_effects') if ready else row.get('active_effects')) or [
            choice['label'] for choice in (row.get('selected') or []) if choice.get('label')]
        group = ('completed' if ready else 'working' if state == 'processing'
                 else 'waiting' if state == 'queued' else 'failed')
        jobs.append({
            'id': row['id'], 'kind': 'wuxia_scene_ae', 'project_id': project['id'], 'title': project['title'],
            'topic_queue_id': project['topic_queue_id'], 'scene_number': row['scene_number'],
            'created_at': row['created_at'], 'updated_at': row['updated_at'], 'group': group,
            'state': state if state != 'ready' or ready else 'failed',
            'message': ' · '.join(filter(None, [row.get('action'), ', '.join(effects)])),
            'error': ('결과 영상의 저장 위치와 해시를 확인해 주세요.' if state == 'ready' and not ready else row.get('error')),
            'total': 1, 'done': int(ready), 'generated': int(ready), 'skipped': 0,
        })
    return jobs

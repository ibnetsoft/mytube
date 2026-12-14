"""Add a reviewed private version to a completed chat run without changing the submitted cut."""
from pathlib import Path
import hashlib
import uuid


def _sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def register_reviewed_version(store, owner, run_id, project_id, output, review, upload, download):
    output = Path(output)
    sha = _sha(output)
    if (not owner or not output.is_file() or review['render_sha256'] != sha
            or review.get('decoded') is not True or review.get('audio_source_verified') is not True
            or not review.get('notes') or not review.get('source_sha256') or not review.get('final_voice_sha256')):
        raise ValueError('An actual reviewed cut and its verified source are required')

    def find(table, columns, **filters):
        rows, _ = store.request('GET', table, params={'select': columns, 'limit': 1,
                                **{k:'eq.'+str(v) for k,v in filters.items()}}, prefer='')
        return rows[0] if rows else None

    def check_source():
        run = find('std_ai_chat_production_runs',
                   'id,project_id,state,stage,cancel_requested,render_job_id,final_asset_id,final_sha256,voice_sha256',
                   id=run_id, project_id=project_id, owner_email=owner)
        if (not run or run['state']!='completed' or run['stage']!='done' or run['cancel_requested']
                or run['final_sha256']!=review['source_sha256'] or run['voice_sha256']!=review['final_voice_sha256']
                or sha==run['final_sha256']):
            raise ValueError('The reviewed source is not the current completed run')
        project = find('std_projects', 'id,status', id=project_id, employee_email=owner)
        if not project or project['status'] in ('approved','completed','paid','cancelled','canceled'):
            raise ValueError('The project is closed')
        master = find('std_project_assets','id,metadata',id=run['final_asset_id'],project_id=project_id,asset_type='video')
        meta = (master or {}).get('metadata',{})
        if (meta.get('job_id')!=run['render_job_id'] or meta.get('kind')!='motion_final'
                or meta.get('sha256')!=run['final_sha256']
                or meta.get('review',{}).get('final_voice_sha256')!=run['voice_sha256']):
            raise ValueError('The final asset or its approved narration changed')
        return run,meta['gcs_bucket']

    run, bucket = check_source()
    key = f"std-motion/{run['render_job_id']}/versions/{run['final_sha256']}/{sha}.mp4"
    ident = str(uuid.uuid5(uuid.UUID(run_id),key))
    def readback():
        asset = find('std_project_assets','id,metadata',id=ident,project_id=project_id,asset_type='other')
        if asset:
            meta=asset['metadata']
            if (meta.get('sha256')!=sha or meta.get('gcs_path')!=key or meta.get('gcs_bucket')!=bucket
                    or meta.get('production_run_id')!=run_id or meta.get('kind')!='story_finish_version'):
                raise ValueError('Version identity conflict')
        return asset
    existing=readback()
    if not existing:
        saved_bucket,saved_key,_=upload(output,key,'video/mp4')
        if (saved_bucket,saved_key)!=(bucket,key):raise ValueError('Storage location changed')
    if hashlib.sha256(download(bucket,key)).hexdigest()!=sha:
        raise ValueError('Version storage readback failed')
    if check_source()!=(run,bucket):raise ValueError('Run changed during upload')
    if not existing:
        metadata=dict(kind='story_finish_version',contract='story_finish_version/v1',production_run_id=run_id,
                      source_asset_id=run['final_asset_id'],job_id=run['render_job_id'],source_sha256=run['final_sha256'],
                      final_voice_sha256=run['voice_sha256'],gcs_bucket=bucket,gcs_path=key,sha256=sha,
                      upload_excluded=True,review=review)
        body=dict(id=ident,project_id=project_id,asset_type='other',status='uploaded',
                  file_name='story-reviewed-cut.mp4',mime_type='video/mp4',file_size=output.stat().st_size,metadata=metadata)
        store.request('POST','std_project_assets',body=body,prefer='return=minimal')
    if not readback():raise ValueError('Registration not confirmed')
    return ident

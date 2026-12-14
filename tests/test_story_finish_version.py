import hashlib
import uuid
import pytest
from worker.story_finish_version import register_reviewed_version


def test_register_scopes_version_and_preserves_existing_master(tmp_path):
    owner='fixture@example.test'
    run=dict(id=str(uuid.uuid4()),project_id='p',state='completed',stage='done',cancel_requested=False,
             final_sha256='a'*64,voice_sha256='b'*64,render_job_id='job',final_asset_id='final',owner_email=owner)
    master=dict(id='final',project_id='p',asset_type='video',metadata=dict(job_id='job',kind='motion_final',
                sha256=run['final_sha256'],review=dict(final_voice_sha256=run['voice_sha256']),gcs_bucket='private'))
    tables={'std_ai_chat_production_runs':[run],'std_projects':[dict(id='p',employee_email=owner,status='review_requested')],
            'std_project_assets':[master]}
    class Store:
        def request(self,method,table,params=None,body=None,prefer=None):
            if method=='POST':
                assert table=='std_project_assets' and body['asset_type']=='other'
                tables[table].append(body)
                return [],1
            assert params['limit']==1
            return [r for r in tables[table] if all('eq.'+r[k]==v for k,v in params.items() if k not in ['limit','select'])],1
    file=tmp_path/'fixture'
    file.write_bytes(b'fixture')
    review=dict(source_sha256=run['final_sha256'],final_voice_sha256=run['voice_sha256'],render_sha256=hashlib.sha256(file.read_bytes()).hexdigest(),
                decoded=True,audio_source_verified=True,notes=['test only'])
    objects={}
    def upload(path,key,mime):
        objects[key]=path.read_bytes()
        return 'private',key,None
    def publish(email=owner,download=lambda b,k:objects[k]):
        return register_reviewed_version(Store(),email,run['id'],'p',file,review,upload,download)
    with pytest.raises(ValueError):publish('unrelated@example.test')
    run['cancel_requested']=True
    with pytest.raises(ValueError):publish()
    run['cancel_requested']=False
    assert not objects
    with pytest.raises(ValueError):publish(download=lambda b,k:b'bad')
    assert len(tables['std_project_assets'])==1
    assert publish()==publish()
    assert len(tables['std_project_assets'])==2 and tables['std_project_assets'][0]==master
    assert tables['std_project_assets'][1]['metadata']['upload_excluded']

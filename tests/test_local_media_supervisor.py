from pathlib import Path
import pytest
from worker import local_media_supervisor as media
from scripts.build_script_worker_bundle import build
import zipfile

@pytest.fixture
def isolated(monkeypatch, tmp_path):
    monkeypatch.setattr(media, 'HOME', tmp_path/'state')
    monkeypatch.setattr(media, 'LOGS', tmp_path/'logs')
    monkeypatch.setattr(media, 'busy_processes', lambda: [])
    return tmp_path

def test_no_overlapping_children_and_alternating_roles(isolated):
    running = []
    order = []
    class Child:
        pid = 123
        returncode = 0
        def poll(self):
            running.clear()
            return self.returncode
    def spawn(command, **kwargs):
        assert not running, 'AE and render must never overlap'
        running.append(command)
        order.append(command)
        return Child()
    manager = media.Supervisor(spawn=spawn)
    manager.execute(manager.choose(['ae','render']))
    manager.execute(manager.choose(['ae','render']))
    assert 'ae_mouth_worker.py' in order[0][2]
    assert 'remote_drive_worker.py' in order[1][2]


def test_resource_wait_checks_locally_without_requerying_database(isolated,monkeypatch):
    manager=media.Supervisor(queue=lambda:(_ for _ in ()).throw(AssertionError('Blocked queue was queried')))
    manager.state['status']='resources_busy'
    monkeypatch.setattr(media,'busy_processes',lambda:[{'ProcessId':123,'Name':'aerender.exe'}])
    manager.run(once=True)
    assert manager.state['status']=='stopped'


def test_resource_release_reenables_discovery_without_touching_other_apps(isolated,monkeypatch):
    manager=media.Supervisor();manager.state.update(status='resources_busy',busy_processes=[{'ProcessId':123}])
    monkeypatch.setattr(media,'busy_processes',lambda:[])
    assert not manager.resources_blocked()
    assert 'busy_processes' not in manager.state


def test_discovery_projects_are_scoped_but_full_asset_json_is_not_selected(monkeypatch):
    import requests
    monkeypatch.setenv('SUPABASE_URL','https://fixture.invalid');monkeypatch.setenv('SUPABASE_SERVICE_ROLE_KEY','fixture')
    seen=[]
    class Response:
        def raise_for_status(self):pass
        def json(self):return []
    def get(url,**kwargs):seen.append((url,kwargs['params']));return Response()
    monkeypatch.setattr(requests.Session,'get',staticmethod(get));monkeypatch.setattr(requests.Session,'post',lambda *a,**kw:Response())
    assert media.pending_roles()==[]
    for url,params in seen:
        if url.endswith('/std_project_assets'):
            assert '*' not in params['select'] and params['limit']=='1'
            if 'workflow_project.submitted_at' in params:
                assert params['select']=='id,workflow_project:std_projects!inner(id)'
                assert 'workflow_project.status' in params


def test_unified_media_lane_never_starts_competing_chat_consumer(isolated,monkeypatch):
    monkeypatch.setenv('AIR_UNIFIED_NO_CHAT','1')
    monkeypatch.setattr('worker.codex_cloud_chat.start',lambda *a,**kw:(_ for _ in ()).throw(AssertionError('Duplicate chat')))
    manager=media.Supervisor();manager.stop.set();manager.run()
    assert manager.state['status']=='stopped'

def test_failed_role_waits_for_backoff_and_render_pause_is_preserved(isolated,monkeypatch):
    manager = media.Supervisor()
    manager.failures['ae'] = 3
    monkeypatch.setattr(media.time,'monotonic',lambda:100)
    manager.retry_after['ae']=190
    assert manager.choose(['ae','render']) == 'render'
    media.HOME.mkdir()
    (media.HOME/'pause-render').touch()
    assert manager.choose(['ae','render']) is None
    monkeypatch.setattr(media.time,'monotonic',lambda:190)
    assert manager.choose(['ae','render'])=='ae'

def test_region_jobs_use_separate_serialized_worker(isolated):
    assert media.role_command('region')[2].endswith('ae_region_motion_worker.py')
    manager = media.Supervisor()
    assert manager.choose(['region', 'render']) == 'region'
    manager.last_role = 'region'
    assert manager.choose(['region', 'render']) == 'render'

def test_ready_region_video_still_requires_review():
    from worker.local_media_dashboard import summarize
    assert summarize({'id':'r','scene_number':13,'metadata':{'kind':'region_motion_plan','state':'ready'}})['group'] == 'review'

def test_dashboard_exposes_actionable_failure_and_canceled_state():
    from worker.local_media_dashboard import summarize
    stopped = summarize({'id':'a','metadata':{'kind':'motion_automation','state':'needs_review','error':'1번 씬 영상 길이 부족','progress':'보완 필요'}})
    assert stopped['group'] == 'review' and stopped['error'] == '1번 씬 영상 길이 부족'
    assert summarize({'id':'b','metadata':{'kind':'ae_mouth_job','state':'canceled'}})['group'] == 'failed'

def test_singleton_rejects_second_manager(isolated):
    with media.singleton():
        with pytest.raises(RuntimeError, match='already running'):
            with media.singleton(): pass

def test_archive_excludes_credentials_and_assets(tmp_path):
    root=tmp_path/'source'
    (root/'worker').mkdir(parents=True)
    for name in ['launch.py','connection.env','.env','auth.json','credential.pem','settings.json']:
        (root/'worker'/name).write_text('test', encoding='utf-8')
    (root/'worker/output').mkdir()
    (root/'worker/output/private.py').write_text('secret', encoding='utf-8')
    archive=tmp_path/'bundle.zip'
    build(archive,root)
    with zipfile.ZipFile(archive) as bundle:
        assert set(bundle.namelist()) == {'worker/launch.py','bundle-manifest.json'}

def test_dashboard_does_not_count_discovery_as_completed():
    from worker.local_media_dashboard import summarize
    job = summarize({'id':'job', 'metadata':{'kind':'ae_mouth_job','state':'review_pending',
        'input':{'scenes':[{}, {}, {}]}, 'results':[
            {'status':'direction_pending'}, {'status':'review_pending'}, {'status':'skipped'}],
        'secret':'private-key'}})
    assert job['group'] == 'review'
    assert job['done'] == 1 and job['analyzed'] == 3
    assert 'metadata' not in job and 'secret' not in job

def test_dashboard_preserves_last_snapshot_on_connection_failure(monkeypatch):
    from worker import local_media_dashboard as dashboard
    snapshot = dashboard.Snapshot()
    monkeypatch.setattr(dashboard, 'fetch_jobs', lambda: [{'id':'existing'}])
    first = snapshot.read()
    snapshot.next_poll = 0
    def fail(): raise TimeoutError('secret connection string')
    monkeypatch.setattr(dashboard, 'fetch_jobs', fail)
    failed = snapshot.read()
    assert failed['jobs'] == first['jobs']
    assert failed['updated_at'] == first['updated_at']
    assert failed['error'] == 'TimeoutError'


@pytest.mark.parametrize('role',['coordinates','video_tail','highlight'])
def test_retired_or_preparation_roles_cannot_start_in_media_supervisor(role):
    assert media.Supervisor().choose([role]) is None
    with pytest.raises(ValueError):media.role_command(role)


def test_all_role_commands_resolve_to_tracked_entrypoints():
    for role in ['story_supervision','scene_ae','motion2d','motion_automation','motion_preview','webtoon','ae','region','render']:
        entry=next(arg for arg in media.role_command(role) if arg.endswith('.py'))
        assert Path(entry).is_file(), role


def test_render_queue_only_checks_submitted_unfinished_projects(monkeypatch):
    import requests
    monkeypatch.setenv('SUPABASE_URL', 'https://database.example')
    monkeypatch.setenv('SUPABASE_SERVICE_ROLE_KEY', 'fixture')
    calls = []
    class Response:
        def raise_for_status(self): pass
        def __init__(self,rows):self.rows=rows
        def json(self):return self.rows
    def get(url, **kwargs):
        calls.append((url, kwargs['params']))
        return Response([{'std_web_project_id':'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'}] if url.endswith('/remote_render_queue') else [])
    monkeypatch.setattr(requests.Session,'get',staticmethod(get))
    monkeypatch.setattr(requests.Session,'post',lambda self,url,**kw: Response([]))
    assert media.pending_roles() == []
    project_filter = next(params for url, params in calls if url.endswith('/std_projects'))
    assert project_filter['submitted_at']=='not.is.null'
    assert project_filter['id']=='in.(aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee)'
    assert project_filter['status'] == 'not.in.(approved,canceled,cancelled,completed,paid)'


def test_pending_mouth_job_selects_mouth_process_without_coordinate_prerequisite(monkeypatch, isolated):
    import requests
    monkeypatch.setenv('SUPABASE_URL', 'https://database.example')
    monkeypatch.setenv('SUPABASE_SERVICE_ROLE_KEY', 'fixture')
    class Response:
        def __init__(self, rows): self.rows = rows
        def raise_for_status(self): pass
        def json(self): return self.rows
    def get(url, **kwargs):
        params = kwargs['params']
        if params.get('metadata->>kind') == 'eq.ae_mouth_job':
            assert 'updated_at.lt.' in params['or']
            return Response([{'id': 'submitted-job'}])
        return Response([])
    monkeypatch.setattr(requests.Session,'get',staticmethod(get))
    monkeypatch.setattr(requests.Session,'post',lambda self,url,**kw: Response([]))
    roles = media.pending_roles()
    assert roles == ['ae']
    assert media.Supervisor().choose(roles) == 'ae'
    assert media.role_command('ae')[-2:] == ['--once', '--mouth-only']


def test_post_submission_region_layer_job_is_polled(monkeypatch):
    import requests
    monkeypatch.setenv('SUPABASE_URL', 'https://database.example')
    monkeypatch.setenv('SUPABASE_SERVICE_ROLE_KEY', 'fixture')
    seen=[]
    class Response:
        def __init__(self, rows): self.rows=rows
        def raise_for_status(self): pass
        def json(self): return self.rows
    def get(url, **kwargs):
        params=kwargs['params'];seen.append(params)
        if params.get('metadata->>kind')=='eq.region_layer_package':
            assert params['metadata->>workflow_stage']=='eq.postproduction'
            assert params['workflow_project.submitted_at']=='not.is.null'
            return Response([{'id':'pending-layers'}])
        return Response([])
    monkeypatch.setattr(requests.Session,'get',staticmethod(get))
    monkeypatch.setattr(requests.Session,'post',lambda self,url,**kw: Response([]))
    assert media.pending_roles()==['region']


def test_approved_mouth_output_counts_as_completed():
    from worker.local_media_dashboard import summarize
    assert summarize({'id':'job','metadata':{'kind':'ae_mouth_job','results':[{'status':'approved'}]}})['done'] == 1

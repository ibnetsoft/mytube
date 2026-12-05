import sys
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
WORKER_DIR = ROOT / 'worker'
if str(WORKER_DIR) not in sys.path:
    sys.path.insert(0, str(WORKER_DIR))

import dashboard_app
import manager
import worker_config


def test_manager_default_profile_starts_all_child_scripts():
    assert worker_config.WORKER_PROFILE == 'full'
    assert 'remote_drive_worker' in manager.ALWAYS_ON_CHILD_SCRIPTS
    assert 'render_worker' in manager.ALWAYS_ON_CHILD_SCRIPTS
    assert 'hermes_worker' in manager.ALWAYS_ON_CHILD_SCRIPTS
    assert 'local_api' in manager.ALWAYS_ON_CHILD_SCRIPTS


def test_worker_profiles_split_generation_and_rendering_roles():
    assert worker_config.normalize_worker_profile('content-only') == 'content_only'
    assert worker_config.normalize_worker_profile('render') == 'render_only'
    assert worker_config.normalize_worker_profile('script_only') == 'content_only'
    assert worker_config.normalize_worker_profile('bad-value') == 'full'
    assert worker_config.PROFILE_CHILD_SCRIPTS['full'] == (
        'render_worker',
        'remote_drive_worker',
        'hermes_worker',
        'local_api',
    )
    assert worker_config.PROFILE_CHILD_SCRIPTS['content_only'] == ('hermes_worker', 'local_api')
    assert worker_config.PROFILE_CHILD_SCRIPTS['render_only'] == ('render_worker', 'remote_drive_worker', 'local_api')


def test_entrypoint_supports_split_worker_roles():
    source = (WORKER_DIR / 'air_worker_entry.py').read_text(encoding='utf-8')

    assert '"render_worker"' in source
    assert '"remote_drive_worker"' in source
    assert 'import render_worker as mod' in source
    assert 'import remote_drive_worker_process as mod' in source
    assert '--profile' in source


def test_dashboard_hides_script_nav_in_render_only_profile():
    source = (WORKER_DIR / 'dashboard_app.py').read_text(encoding='utf-8')

    assert 'data-worker-scope="script"' in source
    assert 'data-worker-scope="all"' in source
    assert "profile === 'render_only'" in source
    assert "hiddenScopes.has(scope)" in source
    assert "profile === 'content_only'" in source
    assert "RENDER_JOB_TYPES" in source
    assert "RENDER_PROCESS_NAMES" in source
    assert "filterJobsForWorkerProfile" in source


def test_api_rendering_jobs_endpoint_returns_combined_queue_structure(authenticated_dashboard):
    client = authenticated_dashboard(dashboard_app)
    response = client.get('/api/rendering-jobs?limit=10')
    assert response.status_code == 200
    data = response.json()
    assert 'jobs' in data
    assert 'active_job' in data
    assert 'active_count' in data
    assert 'pending_count' in data
    assert 'total_count' in data
    assert isinstance(data['jobs'], list)


def test_history_jobs_merges_remote_renders_and_deduplicates_local_mirrors(monkeypatch, authenticated_dashboard):
    local_job = {
        'job_id': 'local-1',
        'remote_job_id': 'remote-1',
        'job_type': 'render_video',
        'status': 'COMPLETED',
        'source': 'central_server',
        'payload': {},
        'created_at': 100.0,
    }
    remote_duplicate = {
        'job_id': 'remote-1',
        'raw_id': 'remote-1',
        'job_type': 'drive_api_render',
        'status': 'COMPLETED',
        'source': 'web_std',
        'created_at': '2026-09-14T00:00:00+00:00',
    }
    remote_history = {
        'job_id': 'remote-2',
        'raw_id': 'remote-2',
        'job_type': 'drive_api_render',
        'status': 'FAILED',
        'source': 'web_std',
        'created_at': '2026-09-15T00:00:00+00:00',
    }
    monkeypatch.setattr(dashboard_app.job_store, 'list_jobs', lambda status=None, limit=100: [local_job])
    monkeypatch.setattr(
        dashboard_app,
        '_fetch_remote_drive_render_queue',
        lambda limit=100: [remote_history, remote_duplicate],
    )

    client = authenticated_dashboard(dashboard_app)
    response = client.get('/api/history-jobs?limit=100')

    assert response.status_code == 200
    jobs = response.json()['jobs']
    assert [job['job_id'] for job in jobs] == ['remote-2', 'local-1']
    assert sum(job.get('remote_job_id') == 'remote-1' or job['job_id'] == 'remote-1' for job in jobs) == 1

    filtered = client.get('/api/history-jobs?limit=100&status=FAILED&job_type=drive_api_render')
    assert [job['job_id'] for job in filtered.json()['jobs']] == ['remote-2']


def test_render_history_keeps_legacy_rows_after_gcs_migration(monkeypatch):
    import remote_drive_worker
    class FakeWorker:
        queue_url = 'https://test.invalid/queue'
        def _request(self, method, url, params):
            assert params['render_mode'] == 'in.(gcs_api,drive_api)'
            return [
                {'id': 'old', 'render_mode': 'drive_api', 'status': 'completed', 'metadata': {}},
                {'id': 'new', 'render_mode': 'gcs_api', 'status': 'completed', 'metadata': {}},
            ]
    monkeypatch.setattr(remote_drive_worker, 'RemoteDriveWorker', FakeWorker)
    assert [row['job_id'] for row in dashboard_app._fetch_remote_drive_render_queue()] == ['old', 'new']

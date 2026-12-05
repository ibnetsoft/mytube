"""Only the queue owner may retry; billing/cancellation cannot be auto-restarted."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
import hermes_worker as worker


@pytest.mark.parametrize('source,remote,message,initial,expected,retries', [
    ('local_api', None, 'insufficient credits', 'CLAIMED', ['FAILED'], 0),
    ('central_server', 'remote', 'ordinary failure', 'CLAIMED', ['FAILED'], 0),
    ('central_server', None, 'ordinary failure', 'CLAIMED', ['FAILED'], 0),
    ('local_api', None, 'ordinary failure', 'CLAIMED', ['FAILED', 'QUEUED'], 0),
    ('local_api', None, 'ordinary failure', 'CLAIMED', ['FAILED'], 2),
    ('local_api', None, 'ordinary failure', 'CANCELED', [], 0),
    ('local_api', None, 'ordinary failure', 'COMPLETED', [], 0),
])
def test_failure_retry_owner_and_budget(monkeypatch, source, remote, message, initial, expected, retries):
    from config import Config
    state = {'status': initial, 'retry_count': retries, 'max_retries': 3}
    changes = []
    reports = []
    class Log:
        def info(self, *a): pass
        def error(self, *a): pass
        def warning(self, *a): pass
    monkeypatch.setattr(worker, 'get_job_logger', lambda *_: Log())
    monkeypatch.setattr(worker, '_start_lease_renewal', lambda *a: (None, None))
    monkeypatch.setattr(worker, 'write_state', lambda *a, **k: None)
    monkeypatch.setattr(worker, 'ensure_project_root_on_path', lambda: None)
    monkeypatch.setattr(Config, 'refresh_remote_keys_if_stale', lambda: None)
    monkeypatch.setattr(Config, 'validate_generation_models', lambda: [])
    monkeypatch.setattr(worker.job_store, 'get_job', lambda _: dict(state))
    def transition(_, status, **kwargs):
        changes.append(status)
        state.update(status=status, **kwargs)
        if status == 'FAILED': state['retry_count'] += 1
    monkeypatch.setattr(worker.job_store, 'transition', transition)
    monkeypatch.setattr(worker, '_report_remote_outcome', lambda *a, **k: reports.append(k))
    def fail(*a): raise RuntimeError(message)
    monkeypatch.setattr(worker, '_process_topic_research', fail)
    worker.process_one_job({'job_id': 'own', 'job_type': 'topic_research', 'source': source,
        'remote_job_id': remote, 'payload': {}})
    assert changes == expected
    if 'credits' in message:
        assert state['error_code'] == worker.job_store.CREDIT_EXHAUSTED_ERROR_CODE
    if initial in ['CANCELED', 'COMPLETED']:
        assert reports == []

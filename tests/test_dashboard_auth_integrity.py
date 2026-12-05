"""Real local token verification on the complete dashboard, including subrouters."""
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
import dashboard_app as dashboard
import local_api_token


@pytest.mark.parametrize('method,path', [
    ('GET', '/api/jobs'), ('GET', '/api/rendering-jobs'),
    ('POST', '/api/jobs/fixture/retry-credit-exhausted'),
    ('POST', '/api/voice-studio/generate'),
    ('GET', '/api/voice-studio/voices'), ('GET', '/api/voicebox/audio/test.mp3'),
])
def test_missing_or_invalid_auth_never_reaches_api(dashboard_token, monkeypatch, method, path):
    def forbidden(*a, **k):
        pytest.fail('unauthenticated request reached a job action')
    monkeypatch.setattr(dashboard.job_store, 'retry_after_credit_recharge', forbidden)
    client = TestClient(dashboard.app)
    absent = client.request(method, path)
    invalid = client.request(method, path, headers={'Authorization': 'Bearer invalid-local-fixture'})
    assert absent.status_code == invalid.status_code == 401
    assert absent.json() == invalid.json() == {'detail': 'Missing or invalid Authorization token'}


@pytest.mark.parametrize('transport', ['bearer', 'cookie'])
def test_valid_token_reaches_retry_once(dashboard_token, monkeypatch, transport):
    seen = []
    def retry(job_id):
        seen.append(job_id)
        return {'job_id': job_id, 'status': 'QUEUED'}
    monkeypatch.setattr(dashboard.job_store, 'retry_after_credit_recharge', retry)
    client = TestClient(dashboard.app)
    headers = {'Authorization': 'Bearer ' + dashboard_token} if transport == 'bearer' else {'Cookie': 'dashboard_token=' + dashboard_token}
    response = client.post('/api/jobs/fixture/retry-credit-exhausted', headers=headers)
    assert response.status_code == 200
    assert response.json() == {'success': True, 'job': {'job_id': 'fixture', 'status': 'QUEUED'}}
    assert seen == ['fixture']


def test_rotation_revokes_cookie_and_bearer_immediately(dashboard_token, monkeypatch):
    monkeypatch.setattr(dashboard.job_store, 'list_jobs', lambda **k: [])
    client = TestClient(dashboard.app)
    replacement = local_api_token.reissue_token()
    assert replacement != dashboard_token
    for headers in [{'Authorization': 'Bearer ' + dashboard_token}, {'Cookie': 'dashboard_token=' + dashboard_token}]:
        assert client.get('/api/jobs', headers=headers).status_code == 401
    # A real authenticated route with no job-store dependency.
    assert client.get('/api/voice-studio/voices', headers={'Authorization': 'Bearer ' + replacement}).status_code == 200


def test_existing_login_sets_protected_cookie(dashboard_token):
    client = TestClient(dashboard.app)
    assert client.post('/auth/login', json={'token': 'invalid-local-fixture'}).json().get('error')
    response = client.post('/auth/login', json={'token': dashboard_token})
    assert response.status_code == 200 and response.json() == {'ok': True}
    cookie = response.headers['set-cookie'].lower()
    assert 'httponly' in cookie and 'samesite=strict' in cookie
    assert client.get('/api/voice-studio/voices').status_code == 200
    client.post('/auth/logout')
    assert client.get('/api/voice-studio/voices').status_code == 401

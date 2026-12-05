"""Optional authenticated dashboard client; production authentication stays active."""
import pytest


@pytest.fixture
def dashboard_token(monkeypatch, tmp_path):
    import local_api_token
    monkeypatch.setattr(local_api_token, 'TOKEN_FILE_DPAPI', tmp_path / 'token.dpapi')
    monkeypatch.setattr(local_api_token, 'TOKEN_FILE_PLAIN', tmp_path / 'token.txt')
    return local_api_token.get_or_create_token()


@pytest.fixture
def authenticated_dashboard(dashboard_token):
    from fastapi.testclient import TestClient
    return lambda module: TestClient(module.app, headers={'Authorization': 'Bearer ' + dashboard_token})

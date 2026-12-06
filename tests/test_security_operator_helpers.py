"""Import/write guards use only in-memory SDK/network doubles."""
import importlib.util
from pathlib import Path
from types import SimpleNamespace
import sys

import pytest


def load(name):
    spec = importlib.util.spec_from_file_location('test_legacy_' + name, Path(__file__).resolve().parents[1] / '_dev' / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_lookup_import_and_missing_configuration_never_create_an_admin_client(monkeypatch):
    calls = []
    monkeypatch.setitem(sys.modules, 'supabase', SimpleNamespace(create_client=lambda *a: calls.append(a)))
    monkeypatch.delenv('NEXT_PUBLIC_SUPABASE_URL', raising=False)
    monkeypatch.delenv('SUPABASE_SERVICE_ROLE_KEY', raising=False)
    module = load('find_user')
    assert calls == []
    with pytest.raises(KeyError):module.get_first_user()
    assert calls == []


def test_lookup_uses_only_explicit_https_server_configuration(monkeypatch):
    calls = []
    client = SimpleNamespace(auth=SimpleNamespace(admin=SimpleNamespace(list_users=lambda: [])))
    monkeypatch.setitem(sys.modules, 'supabase', SimpleNamespace(create_client=lambda *a: calls.append(a) or client))
    monkeypatch.setenv('NEXT_PUBLIC_SUPABASE_URL', 'http://untrusted.invalid')
    monkeypatch.setenv('SUPABASE_SERVICE_ROLE_KEY', 'synthetic-server-only')
    module = load('find_user')
    with pytest.raises(ValueError):module.get_first_user()
    assert calls == []
    monkeypatch.setenv('NEXT_PUBLIC_SUPABASE_URL', 'https://fixture.invalid')
    module.get_first_user()
    assert calls == [('https://fixture.invalid', 'synthetic-server-only')]


def test_legacy_upload_import_and_missing_apply_or_credentials_never_post(monkeypatch):
    calls = []
    monkeypatch.setitem(sys.modules, 'httpx', SimpleNamespace(post=lambda *a, **k: calls.append((a, k))))
    monkeypatch.delenv('AIR_STUDIO_OPERATOR_APPLY', raising=False)
    module = load('upload_exe')
    assert calls == []
    with pytest.raises(RuntimeError, match='approval'):module.main()
    monkeypatch.setenv('AIR_STUDIO_OPERATOR_APPLY', '1')
    monkeypatch.delenv('SUPABASE_SERVICE_ROLE_KEY', raising=False)
    with pytest.raises(KeyError):module.main()
    assert calls == []


def test_failed_upload_does_not_print_reflected_secret_or_follow_redirects(monkeypatch, tmp_path, capsys):
    reflected = 'synthetic-response-not-for-output'
    calls = []
    def post(url, **kwargs):
        calls.append((url, kwargs))
        return SimpleNamespace(status_code=409 if len(calls) == 1 else 500, text=reflected)
    monkeypatch.setitem(sys.modules, 'httpx', SimpleNamespace(post=post))
    for key, value in {'AIR_STUDIO_OPERATOR_APPLY': '1', 'NEXT_PUBLIC_SUPABASE_URL': 'https://fixture.invalid', 'SUPABASE_SERVICE_ROLE_KEY': 'synthetic-server-only', 'AIR_STUDIO_LEGACY_UPLOAD_FILE': str(tmp_path / 'fixture.bin')}.items():monkeypatch.setenv(key, value)
    (tmp_path / 'fixture.bin').write_bytes(b'not an executable')
    module = load('upload_exe')
    with pytest.raises(RuntimeError) as result:module.main()
    assert reflected not in str(result.value) + capsys.readouterr().out
    assert len(calls) == 2 and all(c[1]['follow_redirects'] is False for c in calls)

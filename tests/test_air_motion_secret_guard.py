"""Release confidentiality checks use synthetic data and never live credentials."""
import base64
import io
import json
from pathlib import Path
import zipfile

import pytest

from scripts import air_motion_secret_guard as guard
from scripts import build_air_worker_isolated as builder


@pytest.mark.parametrize('name', ['.env', 'app/.env.local', 'data/.wallet_key'])
def test_pyinstaller_gate_rejects_private_config_before_compression(tmp_path, name):
    file = tmp_path / 'input.txt'
    file.write_text('non-secret content')
    with pytest.raises(ValueError, match='Private configuration'):
        guard.assert_safe_pyinstaller_inputs([(name, str(file), 'DATA')])
    assert file.read_text() == 'non-secret content'


def test_pyinstaller_gate_checks_pure_modules_and_never_reflects_secret_material(tmp_path):
    file = tmp_path / 'module.py'
    token = service_token()
    file.write_bytes(b'KEY = "' + token + b'"')
    with pytest.raises(ValueError, match='supabase_privileged_jwt') as result:
        guard.assert_safe_pyinstaller_inputs([('worker.module', str(file), 'PYMODULE')])
    assert token.decode() not in str(result.value)


def test_pyinstaller_gate_preserves_public_anon_keys_and_fails_on_missing_inputs(tmp_path):
    file = tmp_path / 'public.py'
    token = b'.'.join([encoded({'alg': 'HS256'}), encoded({'role': 'anon'}), b'synthetic-signature-never-signed'])
    file.write_bytes(token)
    guard.assert_safe_pyinstaller_inputs([('worker.public', str(file), 'PYMODULE')])
    with pytest.raises(ValueError, match='readable file'):
        guard.assert_safe_pyinstaller_inputs([('worker.absent', str(tmp_path / 'absent.py'), 'PYMODULE')])


def test_pyinstaller_gate_does_not_reflect_a_file_read_error(monkeypatch, tmp_path):
    file = tmp_path / 'source.py'
    file.write_text('non-secret input')
    reflected = 'synthetic-secret-from-file-error'
    def fail(*args, **kwargs):
        raise OSError(reflected)
    monkeypatch.setattr(guard, 'scan_file', fail)
    with pytest.raises(ValueError, match='Cannot inspect distribution input') as result:
        guard.assert_safe_pyinstaller_inputs([('worker.source', str(file), 'PYMODULE')])
    assert reflected not in str(result.value)


def test_underscore_provider_key_is_blocked_in_frozen_source_without_disclosure(tmp_path):
    token = 'sk_' + 'c1' * 24
    file = tmp_path / 'provider.py'
    file.write_text("api_key = '" + token + "'")
    findings = guard.scan_bytes(file.read_bytes(), 'provider.py')
    assert any(f['kind'] == 'provider_api_key' and f['material_present'] for f in findings)
    assert token not in json.dumps(findings)
    with pytest.raises(ValueError, match='provider_api_key') as result:
        guard.assert_safe_pyinstaller_inputs([('provider', str(file), 'PYMODULE')])
    assert token not in str(result.value)


def test_pyinstaller_gate_rejects_env_source_renamed_in_the_destination(tmp_path):
    file = tmp_path / '.env'
    file.write_text('SMTP_PASS=synthetic-app-password')
    with pytest.raises(ValueError, match='Private configuration'):
        guard.assert_safe_pyinstaller_inputs([('innocent.cfg', str(file), 'DATA')])


def encoded(value):
    return base64.urlsafe_b64encode(json.dumps(value).encode()).rstrip(b'=')


def service_token():
    return b'.'.join([encoded({'alg': 'HS256'}), encoded({'role': 'service_role'}), b'synthetic-signature-never-signed'])


def test_renamed_wallet_json_is_blocked_without_disclosing_the_value(tmp_path):
    secret = '0x' + 'a1' * 32
    file = tmp_path / 'innocent.json'
    file.write_text(json.dumps({'private_key': secret}))
    with pytest.raises(ValueError) as result:
        builder.validate_payload_file(tmp_path, file.name)
    assert 'wallet_private_key' in str(result.value)
    assert secret not in str(result.value)


@pytest.mark.parametrize('kind,data', [
    ('supabase_privileged_jwt', service_token()),
    ('worker_token', b'awt_' + b'syntheticid_' + b'abcdef12' * 8),
    ('supabase_secret_key', b'sb_secret_' + b'synthetic' * 5),
    ('provider_api_key', b'sk-proj-' + b'synthetic' * 5),
    ('private_key_pem', b'-----BEGIN PRIVATE KEY-----'),
])
def test_sensitive_types_are_detected_with_no_value_in_the_report(kind, data):
    findings = guard.scan_bytes(b'header\n' + data, 'safe-label')
    assert any(f['kind'] == kind for f in findings)
    assert data.decode() not in json.dumps(findings)
    assert all(f['line'] == 2 for f in findings)


def test_public_anon_jwt_and_license_prose_are_not_privileged_credentials():
    token = b'.'.join([encoded({'alg': 'HS256'}), encoded({'role': 'anon'}), b'synthetic-signature-never-signed'])
    assert guard.scan_bytes(token + b'\nSUPABASE_SERVICE_ROLE_KEY is server-only\nCopyright notice', 'public') == []


def test_zip_is_inspected_without_extracting_paths_or_leaving_files(tmp_path):
    file = tmp_path / 'review.zip'
    with zipfile.ZipFile(file, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('../../outside.json', json.dumps({'private_key': 'a1' * 32}))
    assert any(f['kind'] == 'wallet_private_key' for f in guard.scan_file(file))
    assert sorted(p.name for p in tmp_path.iterdir()) == ['review.zip']


def test_nested_and_malformed_archives_fail_closed_without_cleanup(tmp_path):
    nested = io.BytesIO()
    with zipfile.ZipFile(nested, 'w') as z:z.writestr('safe.txt', 'safe')
    file = tmp_path / 'outer.zip'
    with zipfile.ZipFile(file, 'w') as z:z.writestr('inner.zip', nested.getvalue())
    with pytest.raises(ValueError, match='Nested archive'):guard.scan_file(file)
    file.write_bytes(b'not a zip')
    with pytest.raises(zipfile.BadZipFile):guard.scan_file(file)


def test_archive_size_limit_cannot_be_reported_as_a_clean_scan(tmp_path, monkeypatch):
    file = tmp_path / 'oversized.zip'
    with zipfile.ZipFile(file, 'w') as z:z.writestr('large.txt', 'a' * 100)
    monkeypatch.setattr(guard, 'MAX_MEMBER', 50)
    with pytest.raises(ValueError, match='size limit'):guard.scan_file(file)


def test_token_crossing_a_stream_boundary_and_secret_in_source_name_are_redacted(tmp_path):
    token = b'awt_' + b'syntheticid_' + b'abcdef12' * 8
    file = tmp_path / 'binary.bin'
    file.write_bytes(b'\0' * (2 * 1024 * 1024 - 10) + token)
    findings = guard.scan_file(file, token.decode())
    assert any(f['kind'] == 'worker_token' for f in findings)
    assert token.decode() not in json.dumps(findings)


def test_missing_payload_is_an_error_and_known_exposed_bytes_are_not_printed(tmp_path):
    with pytest.raises(FileNotFoundError):guard.scan_file(tmp_path / 'absent')
    secret = b'only-a-synthetic-comparison'
    result = guard.scan_bytes(secret, 'fixture', (secret,))
    assert result[0]['kind'] == 'known_exposed_secret'
    assert secret.decode() not in json.dumps(result)


def test_pem_marker_is_audited_but_only_material_blocks_a_legitimate_document(tmp_path):
    file = tmp_path / 'documentation.txt'
    marker = b'-----BEGIN PRIVATE KEY-----'
    file.write_bytes(marker + b' followed by your key; never include it in a release')
    assert guard.scan_file(file)[0]['material_present'] is False
    guard.assert_no_embedded_credentials(file, file.name)
    for newline in [b'\n', b'\\n']:
        file.write_bytes(marker + newline + b'M' * 128 + newline + b'-----END PRIVATE KEY-----')
        assert guard.scan_file(file)[0]['material_present'] is True
        with pytest.raises(ValueError, match='private_key_pem'):
            guard.assert_no_embedded_credentials(file, file.name)


def test_css_mask_and_ssh_algorithm_names_do_not_become_api_credentials(tmp_path):
    file = tmp_path / 'vendor-help.txt'
    file.write_bytes(b'mask-linear-gradient-to-bottom-transparent-background\n'
                     b'sk-ecdsa-sha2-nistp256-cert-v01@openssh.com')
    findings = guard.scan_file(file)
    assert not any(f['material_present'] for f in findings)
    guard.assert_no_embedded_credentials(file, file.name)


def test_pyinstaller_namespace_sentinel_has_no_file_payload(tmp_path):
    guard.assert_safe_pyinstaller_inputs([('setuptools._vendor', '-', 'PYMODULE')])
    with pytest.raises(ValueError, match='readable file'):
        guard.assert_safe_pyinstaller_inputs([('payload', '-', 'DATA')])
    with pytest.raises(ValueError, match='readable file'):
        guard.assert_safe_pyinstaller_inputs([('module', str(tmp_path / 'missing.py'), 'PYMODULE')])


def test_vendor_source_change_cannot_inherit_public_literal_review(tmp_path):
    source = tmp_path / 'cybrary.py'
    source.write_text('API_KEY = ' + repr('AIza' + 'a1' * 17 + 'a'))
    with pytest.raises(ValueError, match='provider_api_key'):
        guard.assert_safe_pyinstaller_inputs([('yt_dlp.extractor.cybrary', str(source), 'PYMODULE')])

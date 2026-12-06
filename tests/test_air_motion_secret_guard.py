"""Release confidentiality checks use synthetic data and never live credentials."""
import base64
import io
import json
from pathlib import Path
import zipfile

import pytest

from scripts import air_motion_secret_guard as guard
from scripts import build_air_worker_isolated as builder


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

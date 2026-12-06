"""Local, redacted credential checks for release/review payloads.

No network, credential lookup, deletion or history mutation. Findings contain
locations and types only. This is a high-confidence detector, not proof that
arbitrary encrypted/encoded credentials or Git history are clean.
"""
from __future__ import annotations

import base64
import hashlib
import io
import json
from pathlib import Path
import re
import zipfile


PATTERNS = {
    'private_key_pem': rb'-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----',
    'wallet_private_key': rb'''["']?(?:private_key|privateKey|WALLET_PRIVATE_KEY)["']?\s*[:=]\s*["'](?:0x)?[a-fA-F0-9]{64}["']''',
    'worker_token': rb'awt_[A-Za-z0-9_-]{4,64}?_[A-Za-z0-9_-]{32,128}(?![A-Za-z0-9_-])',
    'supabase_secret_key': rb'sb_secret_[A-Za-z0-9_-]{20,}',
    'provider_api_key': rb'(?<![A-Za-z0-9_])(?:sk_[A-Za-z0-9_-]{32,}|sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[A-Z0-9]{16})',
}
JWT = re.compile(rb'eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}')
MAX_MEMBER = 64 * 1024 * 1024
MAX_EXPANDED = 512 * 1024 * 1024


def safe_label(source: str) -> str:
    """A hostile archive member name must not turn a finding into a key leak."""
    value = str(source).replace('\n', '?').replace('\r', '?')
    for pattern in (*PATTERNS.values(), JWT.pattern, rb'(?:0x)?[a-fA-F0-9]{64}'):
        value = re.sub(pattern, b'[redacted]', value.encode('utf-8')).decode('utf-8')
    return value[:400]


def scan_bytes(data: bytes, source: str, known_secrets: tuple[bytes, ...] = ()) -> list[dict]:
    findings = []

    def record(kind: str, offset: int, candidate: bytes, material_present: bool = True):
        findings.append({'kind': kind, 'source': safe_label(source),
                         'line': data.count(b'\n', 0, offset) + 1,
                         'fingerprint': hashlib.sha256(candidate).hexdigest()[:16],
                         'material_present': material_present})

    for kind, pattern in PATTERNS.items():
        for match in re.finditer(pattern, data):
            # A UI placeholder or crypto documentation may name a PEM header
            # without containing key material. Keep that marker in the audit;
            # block PEM material, including JSON-escaped newline encoding.
            material = kind != 'private_key_pem' or bool(re.match(
                rb'(?:[ \t\r\n]|\\n)+(?:[A-Za-z0-9+/=](?:[ \t\r\n]|\\n)?){64,}',
                data[match.end():match.end() + 16384]))
            if kind == 'provider_api_key' and match.group().startswith(b'sk-'):
                value = match.group()
                # "mask-..." is excluded by the token boundary. SSH security-key
                # algorithm names and SPDX identifiers are broad candidates, not
                # credentials. Preserve candidates for review; block provider
                # prefixes, legacy random-key shape, or explicit API-key fields.
                body = value[3:]
                material = value.startswith((b'sk-proj-', b'sk-ant-')) or (
                    len(body) >= 48 and all(re.search(p, body) for p in (rb'[A-Z]', rb'[a-z]', rb'[0-9]'))
                ) or bool(re.search(rb'api[_-]?key[\s"\x27:=]*$', data[max(0, match.start() - 80):match.start()], re.I))
            record(kind, match.start(), match.group(), material)
    for match in JWT.finditer(data):
        try:
            segment = match.group().split(b'.')[1]
            payload = json.loads(base64.urlsafe_b64decode(segment + b'=' * (-len(segment) % 4)))
        except (ValueError, UnicodeError):
            continue
        if isinstance(payload, dict) and payload.get('role') in ('service_role', 'supabase_admin'):
            record('supabase_privileged_jwt', match.start(), match.group())
    for secret in known_secrets:
        if len(secret) < 16:
            raise ValueError('Known-secret comparison requires at least 16 bytes')
        offset = data.find(secret)
        if offset >= 0:
            record('known_exposed_secret', offset, secret)
    return findings


def scan_file(file: Path, source: str | None = None, known_secrets: tuple[bytes, ...] = ()) -> list[dict]:
    """Read only. Inspect ZIP members in memory without extracting or deleting.

    Large raw runtime binaries are streamed. Malformed, oversized or nested
    archives fail closed; callers cannot report them as a successful scan.
    Executable packer/PYZ inspection requires the separate build audit.
    """
    file = Path(file)
    label = source or file.name
    findings = []
    line_base = 0
    with file.open('rb') as handle:
        while block := handle.read(2 * 1024 * 1024):
            chunk_findings = scan_bytes(block, label, known_secrets)
            for finding in chunk_findings:
                finding['line'] += line_base
            findings.extend(chunk_findings)
            # Keep boundary-spanning tokens in view without buffering a runtime.
            position = handle.tell()
            if len(block) == 2 * 1024 * 1024:
                handle.seek(position - 4096)
                line_base += block[:-4096].count(b'\n')
    if file.suffix.lower() == '.zip':
        with zipfile.ZipFile(file) as archive:
            total = 0
            for member in archive.infolist():
                if member.is_dir():
                    continue
                total += member.file_size
                if member.file_size > MAX_MEMBER or total > MAX_EXPANDED:
                    raise ValueError('Archive scan size limit exceeded: ' + safe_label(label))
                data = archive.read(member)  # Also checks CRC; never materialize member paths.
                member_label = label + '!' + member.filename
                findings.extend(scan_bytes(data, member_label, known_secrets))
                if zipfile.is_zipfile(io.BytesIO(data)):
                    raise ValueError('Nested archive requires explicit separate audit: ' + safe_label(member_label))
    return findings


def assert_no_embedded_credentials(file: Path, source: str) -> None:
    findings = [f for f in scan_file(file, source) if f['material_present']]
    if findings:
        kinds = ', '.join(sorted({f['kind'] for f in findings}))
        raise ValueError('Credential content in pristine payload (' + kinds + '): ' + safe_label(source))


def assert_safe_pyinstaller_inputs(*tables) -> None:
    """Check Analysis TOCs before PYZ compression hides source literals.

    Does not execute a packaged module, extract archives or mutate inputs. The
    installed-payload audit is still required: this is an additional build gate.
    Vendor literals require exact source and candidate fingerprints reviewed
    against public upstream; changed files and every other secret remain blocked.
    """
    privileged = {'supabase_privileged_jwt', 'supabase_secret_key',
                  'wallet_private_key', 'private_key_pem', 'worker_token',
                  'provider_api_key'}
    checked = set()
    for table in tables:
        for destination, source, *entry_type in table:
            # PyInstaller represents namespace packages with no payload as "-".
            # This sentinel is valid only for PYMODULE; all real inputs stay scanned.
            if source == "-" and entry_type == ["PYMODULE"]:
                continue
            label = safe_label(destination)
            file = Path(source)
            parts = Path(str(destination).replace('\\', '/')).parts + (file.name, file.resolve().name)
            if any(p.lower() == '.wallet_key' or p.lower() == '.env'
                   or (p.lower().startswith('.env.') and p.lower() != '.env.example')
                   for p in parts):
                raise ValueError('Private configuration in distribution: ' + label)
            if not file.is_file():
                raise ValueError('Distribution input is not a readable file: ' + label)
            identity = file.resolve()
            if identity in checked:
                continue
            checked.add(identity)
            try:
                findings = [f for f in scan_file(file, label)
                            if f['material_present'] and f['kind'] in privileged]
            except (OSError, ValueError, zipfile.BadZipFile):
                raise ValueError('Cannot inspect distribution input: ' + label) from None
            if findings:
                # Reviewed third-party public client constants, never an allowlist
                # for a directory, provider prefix or arbitrary credential value.
                policy = json.loads(Path(__file__).with_name('air_motion_public_vendor_literals.json').read_text(encoding='utf-8'))
                reviewed = policy.get('modules', {}).get(destination, {})
                if reviewed and hashlib.sha256(file.read_bytes()).hexdigest() == reviewed.get('sha256'):
                    findings = [f for f in findings if not (
                        f['kind'] == 'provider_api_key' and f['fingerprint'] in reviewed.get('provider_fingerprints', []))]
                if findings:
                    kinds = ', '.join(sorted({f['kind'] for f in findings}))
                    raise ValueError('Server credential in distribution (' + kinds + '): ' + label)

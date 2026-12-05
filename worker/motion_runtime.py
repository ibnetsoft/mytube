"""Resolve the existing native renderer's bundled tools without host PATH fallback."""
from pathlib import Path
import hashlib
import json
import sys

ROOT = Path(__file__).resolve().parents[1]


def load_runtime(root=None):
    root = Path(root or ROOT).resolve()
    manifest = root / 'runtime' / 'motion-runtime.json'
    if not manifest.exists():
        if (root/'isolated-package.json').exists() or getattr(sys,'_air_worker_isolated_build',False):
            raise ValueError('Bundled runtime manifest missing; host fallback refused')
        return None
    data = json.loads(manifest.read_text(encoding='utf-8'))
    if data.get('contract') != 'air_motion_runtime/v1' or data.get('distribution_allowed') is not False:
        raise ValueError('Unapproved Motion runtime manifest')
    tools = {}
    for name in ('node', 'chromium', 'ffmpeg', 'ffprobe'):
        item = data.get('tools', {}).get(name, {})
        relative = item.get('path')
        if not isinstance(relative, str) or not relative or '\\' in relative or ':' in relative:
            raise ValueError('Invalid bundled runtime path: ' + name)
        file = (root / relative).resolve()
        if not file.is_relative_to(root) or not file.is_file() or not item.get('version'):
            raise ValueError('Missing/scoped bundled runtime: ' + name)
        with file.open('rb') as stream:
            actual = hashlib.file_digest(stream, 'sha256').hexdigest()
        if actual != item.get('sha256'):
            raise ValueError('Bundled runtime SHA mismatch: ' + name)
        tools[name] = str(file)
    return {'root': str(root), 'version': data['version'], 'tools': tools, 'manifest': data}


def executable(name):
    runtime = load_runtime()
    return runtime['tools'][name] if runtime else None

"""Resolve operator-mounted source images for one owned shopping script job."""
import json
import re
from pathlib import Path


def reference_path(value, workspace, job_id=None):
    path=Path(value).resolve()
    base=(Path(workspace)/'output/codex-local-console').resolve()
    if path.is_file() and path.is_relative_to(base):return path
    identity=str(job_id or '').removeprefix('shopping-').removeprefix('manual-')
    if not re.fullmatch('[a-f0-9]{32}',identity):raise ValueError('Invalid local character reference path')
    job=base/identity;receipt=job/'source-root.json'
    if not receipt.is_file() or receipt.is_symlink():raise ValueError('Missing operator source location')
    data=json.loads(receipt.read_text(encoding='utf-8'))
    target=Path(data.get('root','')).resolve();mount=job/'product-sources'
    if (data.get('contract')!='shopping_source_root/v1' or data.get('job_id')!=identity
            or not target.is_relative_to(Path('G:/WorkData/TestOutputs').resolve())
            or not mount.is_junction() or mount.resolve()!=target
            or not path.is_relative_to(target) or not path.is_file()
            or path.suffix.lower() not in ('.png','.jpg','.jpeg','.webp')):
        raise ValueError('Invalid job-bound shopping source location')
    return path

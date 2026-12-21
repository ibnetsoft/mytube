"""Versioned private recovery copies; never apply remote contents to the live local job."""
import json
from pathlib import Path
import uuid


def preserve_conflict(directory, bundle, remote_row=None):
    root = Path(directory)
    target = root / 'sync-conflicts' / uuid.uuid4().hex
    target.mkdir(parents=True, exist_ok=False)
    for name, value in [('local', bundle), *([('remote', remote_row)] if remote_row is not None else [])]:
        temporary = target / (name + '.tmp')
        temporary.write_text(json.dumps(value, ensure_ascii=False), encoding='utf-8')
        temporary.replace(target / (name + '.json'))
    return str(target.relative_to(root))

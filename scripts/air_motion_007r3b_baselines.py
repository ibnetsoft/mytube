"""Export read-only commit sources for fixed-184 contract comparisons, no git reset."""
from pathlib import Path, PurePosixPath
import hashlib
import json
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'output/air-motion-007r3b-20261205'
old = json.loads((ROOT / 'docs/AIR_MOTION_007R3_FAILURE_ANALYSIS.json').read_text(encoding='utf-8'))
ids = [c['nodeid'] for c in old['expanded_remaining']['cases']]
assert len(set(ids)) == 184
modules = sorted({n.split('::')[0] for n in ids})
source_files = json.loads((ROOT / 'output/air-motion-007r3-20261205/snapshot-v5-files.json').read_text(encoding='utf-8'))
roots = sorted({n.split('/')[0] for n in source_files if not n.startswith('.') or n == '.env.example'})
roots.append('.env.example')
inventory = []
for name, rev in [('pre-motion', '50d4716b763d35333bee0f20d155ccb4e8324348'),
                  ('motion006', 'f377acca357f17f9f29ea7d0a94f834477c027ed'),
                  ('motion007r3', 'b70bf70b4ce7550cf98db4d84133439e7076d585')]:
    target = OUT / 'baselines' / name
    target.mkdir(parents=True, exist_ok=False)
    available = set(subprocess.check_output(['git', 'ls-tree', '--name-only', rev], cwd=ROOT, text=True).splitlines())
    selected = sorted(set(roots) & available)
    archive = OUT / (name + '-sources.zip')
    subprocess.run(['git', 'archive', '--format=zip', '-o', str(archive), rev, *selected], cwd=ROOT, check=True)
    exported = []
    with zipfile.ZipFile(archive) as z:
        for item in z.infolist():
            path = PurePosixPath(item.filename)
            if item.is_dir(): continue
            if path.is_absolute() or '..' in path.parts: raise ValueError('Unsafe archive member')
            if path.name in {'.wallet_key', '.token_balance'} or path.suffix in {'.db', '.sqlite', '.dpapi'}: continue
            if path.name.startswith('.env') and not path.name.endswith('.example'): continue
            destination = target.joinpath(*path.parts)
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(z.read(item))
            exported.append(item.filename)
    # The same current test contract is applied to each historical product.
    # Its fixtures are explicit; this is not claimed to be that commit's own suite.
    transplanted = []
    for rel in [*modules, 'tests/conftest.py']:
        data = (ROOT / rel).read_bytes()
        destination = target / rel
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(data)
        transplanted.append({'path': rel, 'sha256': hashlib.sha256(data).hexdigest()})
    inventory.append({'name': name, 'commit': rev, 'root': str(target),
                      'method': 'git archive, fixed current 184 test IDs and test modules; same installed dependencies; credentials/SQLite not exported',
                      'exported_files': len(exported), 'test_contract': transplanted})
    print('Prepared', name, len(exported), flush=True)
(OUT / 'baseline-inventory.json').write_text(json.dumps(inventory, ensure_ascii=False, indent=2), encoding='utf-8')
(OUT / 'fixed-184-ids.json').write_text(json.dumps(ids, ensure_ascii=False, indent=2), encoding='utf-8')

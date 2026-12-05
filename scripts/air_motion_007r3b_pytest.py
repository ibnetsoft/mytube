"""Run local Python QA with explicit inventory and forbidden live I/O reported as errors."""
from pathlib import Path
import json
import os
import socket
import sys
import time
import weakref

# Setting PYTHONUTF8 after startup does not change Windows' file encoding.
# Restart this test-only process once so fixtures/subprocesses share UTF-8.
if not sys.flags.utf8_mode:
    os.execv(sys.executable, [sys.executable, '-X', 'utf8', *sys.argv])

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(sys.argv[1]).resolve()
if not OUT.is_relative_to(ROOT / 'output'):
    raise ValueError('Dedicated checkout output required')
OUT.mkdir(parents=True, exist_ok=True)
home = OUT / 'worker-home'
local_temp = OUT / 'os-temp'
local_temp.mkdir(exist_ok=True)
for key in list(os.environ):
    if any(part in key.upper() for part in ['API_KEY', 'SERVICE_ROLE', 'WORKER_TOKEN', 'DATABASE_URL', 'GOOGLE_APPLICATION_CREDENTIALS', 'PRIVATE_KEY', 'CLIENT_SECRET', 'ACCESS_TOKEN', 'REFRESH_TOKEN']):
        os.environ.pop(key)
os.environ.update(TEMP=str(local_temp), TMP=str(local_temp), LOCALAPPDATA=str(OUT / 'legacy-localappdata'), SERMON_FONT_PATH='C:/Windows/Fonts/malgun.ttf',
    AIRWORKER_PROJECT_ROOT=str(Path.cwd()), AIRWORKER_HOME=str(home),
    AIR_WORKER_SCRATCH_DIR=str(home / 'scratch'), AIR_WORKER_TEMP_DIR=str(home / 'temp'),
    AIR_WORKER_OUTPUT_DIR=str(home / 'output'), AIR_WORKER_LOG_DIR=str(home / 'logs'),
    AIRWORKER_CENTRAL_SERVER_URL='http://127.0.0.1:9', AIR_MOTION_ISOLATED_TEST='1',
    AIRWORKER_LOCAL_API_PORT='18793',
    NEXT_PUBLIC_SUPABASE_URL='http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY='local-test-only',
    NEXT_PUBLIC_SUPABASE_ANON_KEY='local-test-only', HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1',
    PYTHONUTF8='1')
sys.path.insert(0, str(Path.cwd()))
blocked = []
listeners = []
sqlite_access = []


def audit(event, args):
    if event == 'sqlite3.connect':
        target = str(args[0])
        if target != ':memory:' and not target.startswith('file::memory:'):
            if target.startswith('file:'):
                raise PermissionError('QA refuses non-memory SQLite URI paths')
            resolved = Path(target).resolve()
            if not (resolved.is_relative_to(OUT) or resolved.is_relative_to(Path.cwd())):
                raise PermissionError('QA refuses SQLite outside the isolated source/output roots')
            sqlite_access.append(str(resolved))
    if event == 'socket.bind':
        listeners.append(weakref.ref(args[0]))
    if event in ['socket.connect', 'socket.getaddrinfo']:
        address = args[1] if event == 'socket.connect' else args[0]
        host = address[0] if isinstance(address, tuple) else address
        if host and str(host).lower() not in ['localhost', '::1'] and not str(host).startswith('127.'):
            blocked.append({'event': event, 'host': str(host)})
            raise PermissionError('QA forbids live external networking; mock the integration')
        if event == 'socket.connect' and isinstance(address, tuple):
            owned = []
            for ref in listeners:
                listener = ref()
                if listener is not None:
                    try:
                        owned.append(listener.getsockname()[1])
                    except OSError:
                        pass
            if address[1] not in owned:
                blocked.append({'event': event, 'host': str(host), 'port': address[1]})
                raise PermissionError('QA refuses an unowned local service/queue')
    if event == 'subprocess.Popen' and Path(str(args[0])).name.lower() in ['afterfx.exe', 'aerender.exe', 'afterfx', 'aerender']:
        blocked.append({'event': event, 'executable': Path(str(args[0])).name})
        raise PermissionError('QA forbids launching After Effects')


sys.addaudithook(audit)
import pytest


class Results:
    def __init__(self):
        self.cases, self.collection_errors, self.ids = {}, [], []

    def pytest_collectreport(self, report):
        if report.failed:
            self.collection_errors.append({'nodeid': report.nodeid, 'error': str(report.longrepr)})

    def pytest_collection_finish(self, session):
        self.ids = [item.nodeid for item in session.items]
        (OUT / 'collected-ids.json').write_text(json.dumps(self.ids, ensure_ascii=False), encoding='utf-8')

    def pytest_runtest_logstart(self, nodeid, location):
        (OUT / 'last-started-test.txt').write_text(nodeid, encoding='utf-8')

    def pytest_runtest_logreport(self, report):
        item = self.cases.setdefault(report.nodeid, {'nodeid': report.nodeid, 'phases': []})
        item['phases'].append({'when': report.when, 'outcome': report.outcome,
            'duration': report.duration, 'error': str(report.longrepr) if report.longrepr else None,
            'wasxfail': getattr(report, 'wasxfail', None), 'subtest': str(getattr(report, 'context', ''))})
        with (OUT / 'test-events.jsonl').open('a', encoding='utf-8') as f:
            f.write(json.dumps({'nodeid': report.nodeid, **item['phases'][-1]}, ensure_ascii=False) + '\n')


results = Results()
start = time.monotonic()
arguments = sys.argv[2:] or ['tests', '--continue-on-collection-errors', '-q']
base_temp = OUT / ('path-probe-' + 'x' * 90) / 'pytest-temp' if os.getenv('AIR_QA_LONG_PATH_PROBE') == '1' else OUT / 'pytest-temp'
base_temp.parent.mkdir(parents=True, exist_ok=True)
arguments = [*arguments, '--basetemp', str(base_temp)]
code = pytest.main(arguments, plugins=[results])
counts = {'passed': 0, 'failed': 0, 'skipped': 0, 'xfail': 0, 'xpass': 0, 'setup_teardown_errors': 0}
for case in results.cases.values():
    phases = case['phases']
    if any(p['outcome'] == 'failed' and p['when'] != 'call' for p in phases):
        counts['setup_teardown_errors'] += 1
    elif any(p['outcome'] == 'failed' for p in phases):
        counts['failed'] += 1
    elif any(p['wasxfail'] and p['outcome'] == 'skipped' for p in phases):
        counts['xfail'] += 1
    elif any(p['wasxfail'] and p['outcome'] == 'passed' for p in phases):
        counts['xpass'] += 1
    elif any(p['outcome'] == 'skipped' for p in phases):
        counts['skipped'] += 1
    elif any(p['when'] == 'call' and p['outcome'] == 'passed' for p in phases):
        counts['passed'] += 1
data = {'args': sys.argv[2:], 'exit_code': int(code), 'seconds': time.monotonic() - start,
    'collected': len(results.ids), 'executed_cases': len(results.cases), **counts,
    'failed_reports_including_subtests': sum(p['outcome'] == 'failed' for c in results.cases.values() for p in c['phases']),
    'collection_error_count': len(results.collection_errors), 'collection_errors': results.collection_errors,
    'blocked_live_io': blocked, 'sqlite_access': sorted(set(sqlite_access)), 'collected_ids': results.ids, 'cases': list(results.cases.values())}
(OUT / 'pytest-results.json').write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
print('QA TOTALS', json.dumps({k: v for k, v in data.items() if k not in ['cases', 'collected_ids', 'collection_errors', 'blocked_live_io', 'sqlite_access']}), flush=True)
raise SystemExit(code)

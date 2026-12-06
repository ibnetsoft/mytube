"""Quarantine guard for the explicitly marked 008A test installation only.

Ordinary/source and production Worker installations retain their existing roles,
settings, mutex, networking and update behaviour.
"""
from pathlib import Path
import hashlib
import json
import os
import sys
import socket
import weakref

_ACTIVE = None


def activate(root=None):
    global _ACTIVE
    if _ACTIVE:
        return _ACTIVE
    root = Path(root or (Path(sys.executable).parent if getattr(sys, 'frozen', False) else Path(__file__).resolve().parents[1])).resolve()
    marker = root / 'isolated-package.json'
    if not marker.exists():
        if getattr(sys, '_air_worker_isolated_build', False):
            raise RuntimeError('Isolated package marker missing; execution refused')
        runtime = root/'runtime/motion-runtime.json'
        if runtime.exists():
            ordinary = root/'air-worker-package.json'
            try:
                data = json.loads(ordinary.read_text(encoding='utf-8'))
                valid = (getattr(sys, '_air_worker_ordinary_build', False) is True
                    and data.get('contract') == 'air_worker_pilot_package/v1'
                    and data.get('mode') == 'internal_pilot'
                    and data.get('distribution_allowed') is False
                    and data.get('runtime_sha256') == hashlib.sha256(runtime.read_bytes()).hexdigest())
            except (OSError, ValueError):
                valid = False
            if not valid:
                raise RuntimeError('Isolated package marker missing; execution refused')
            # Only a separately frozen ordinary Worker can use this manifest.
            # The immutable isolated hook above always wins, even with a forged
            # ordinary marker. Runtime tools are still SHA-pinned per job.
        return None
    data = json.loads(marker.read_text(encoding='utf-8'))
    if data.get('contract') != 'air_worker_isolated_package/v1' or data.get('distribution_allowed') is not False:
        raise RuntimeError('Invalid isolated package marker')
    api, dashboard = data.get('local_api_port'), data.get('dashboard_port')
    if type(api) is not int or type(dashboard) is not int or not (40000 <= api < 60000 and 40000 <= dashboard < 60000) or api == dashboard:
        raise RuntimeError('Dedicated package ports required')
    home = root/'isolated-data'
    home.mkdir(exist_ok=True)
    for key in list(os.environ):
        if any(part in key.upper() for part in ('API_KEY','TOKEN','SECRET','PASSWORD','GOOGLE_APPLICATION_CREDENTIALS','SUPABASE','DATABASE_URL')):
            os.environ.pop(key)
    os.environ.update(AIRWORKER_HOME=str(home), AIR_WORKER_ENV_FILE=str(home/'.env'),
        AIRWORKER_PROJECT_ROOT=str(root), AIRWORKER_CENTRAL_SERVER_URL='http://127.0.0.1:9', DASHBOARD_URL='http://127.0.0.1:9',
        AIRWORKER_LOCAL_API_PORT=str(api), AIRWORKER_DASHBOARD_PORT=str(dashboard),
        AIR_MOTION_ISOLATED_TEST='1', AIR_MOTION_TEST_INPUT_ROOT=str(home/'inputs'),
        AIR_WORKER_SCRATCH_DIR=str(home/'scratch'), AIR_WORKER_TEMP_DIR=str(home/'temp'),
        AIR_WORKER_OUTPUT_DIR=str(home/'output'), AIR_WORKER_LOG_DIR=str(home/'logs'),
        LOCALAPPDATA=str(home/'localappdata'), PYTHONUTF8='1', PYTHONIOENCODING='utf-8',
        HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1')
    (home/'inputs').mkdir(exist_ok=True)
    from isolated_connection import load as load_connection, addresses
    connection=load_connection(home,(api,dashboard))
    peers=addresses(connection,socket.getaddrinfo)if connection else set()
    dns_hosts={v[1]for v in connection['origins']}if connection else set()
    if connection:
        config=connection['config']
        os.environ.update(AIRWORKER_CENTRAL_SERVER_URL=config['central_origin'],
            AIRWORKER_STORAGE_ORIGIN=config['storage_origin'],AIRWORKER_TOKEN=connection['token'],
            AIRWORKER_ID=config['worker_id'],AIR_MOTION_CENTRAL_ENABLED='1')
        if config['mode']=='staging':os.environ.pop('AIR_MOTION_ISOLATED_TEST',None)
    os.chdir(root)
    # Enforce isolation on every real child, before configuration imports.
    listeners=weakref.WeakSet()
    def audit(event, args):
        if event=='socket.bind':
            host=args[1][0] if isinstance(args[1],tuple) else None
            if host not in ('localhost','127.0.0.1','::1'):
                raise PermissionError('Isolated package binds loopback only')
            listeners.add(args[0])
        if event in ('socket.connect', 'socket.getaddrinfo'):
            address = args[1] if event == 'socket.connect' else args[0]
            host = address[0] if isinstance(address, tuple) else address
            if event=='socket.getaddrinfo' and host in dns_hosts:return
            if event=='socket.connect' and isinstance(address,tuple)and address[:2]in peers:return
            if host and str(host).lower() not in ('localhost','127.0.0.1','::1'):
                raise PermissionError('Isolated package refuses external networking')
            if event == 'socket.connect' and isinstance(address, tuple) and address[1] not in (api, dashboard):
                # Windows asyncio's socketpair connects to an ephemeral listener
                # created by THIS process. Do not permit arbitrary local services.
                owned=False
                for listener in list(listeners):
                    try:
                        bound=listener.getsockname()
                        if bound[:2]==address[:2] and listener.getsockopt(socket.SOL_SOCKET,socket.SO_ACCEPTCONN):owned=True;break
                    except OSError:continue  # closed socket cannot authorize a connection
                if not owned:raise PermissionError('Isolated package refuses an unowned local service')
        if event == 'subprocess.Popen' and Path(str(args[0])).name.lower() in ('afterfx.exe','aerender.exe','afterfx','aerender'):
            raise PermissionError('After Effects is not allowed in the isolated package test')
        if event == 'sqlite3.connect' and str(args[0]) != ':memory:':
            target = str(args[0])
            if target.startswith('file:') or not Path(target).resolve().is_relative_to(home):
                raise PermissionError('Isolated package refuses a database outside its data root')
    sys.addaudithook(audit)
    _ACTIVE = {**data, 'root':str(root), 'home':str(home), 'verified_central_connection':bool(connection)}
    return _ACTIVE


def active():
    return bool(_ACTIVE)


def remote_claim_allowed():
    # An environment variable alone cannot unlock an offline test package.
    # activate() validates the connection, DPAPI token and network scope first.
    return not _ACTIVE or _ACTIVE.get('verified_central_connection')is True


def selected_roles(ordinary):
    if not _ACTIVE:
        return ordinary
    roles = _ACTIVE.get('test_roles', ['render_worker','local_api'])
    if not isinstance(roles, list) or not roles or any(r not in ordinary for r in roles) or len(set(roles)) != len(roles):
        raise RuntimeError('Isolated roles must be a subset of the existing Worker profile')
    return tuple(roles)


def mutex_name(ordinary):
    if not _ACTIVE:
        return ordinary
    suffix=hashlib.sha256(_ACTIVE['home'].encode()).hexdigest()[:20]
    return 'Local\\AIRWorker_Isolated008A_'+suffix

"""Start an independent server; offline unless --connect and an explicit env file."""
import argparse
import contextlib
import json
import logging
import os
import signal
import sys
import threading
from pathlib import Path
from .service import Server
from .api import serve


@contextlib.contextmanager
def singleton(home):
    home.mkdir(parents=True,exist_ok=True)
    with (home/'server.lock').open('a+b') as file:
        file.seek(0,2)
        if not file.tell():file.write(b'0');file.flush()
        file.seek(0)
        try:
            if os.name=='nt':
                import msvcrt
                msvcrt.locking(file.fileno(),msvcrt.LK_NBLCK,1)
            else:
                import fcntl
                fcntl.flock(file,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except OSError:raise SystemExit('This server is already running')
        yield


def main(argv=None):
    pre=argparse.ArgumentParser(add_help=False);pre.add_argument('--config',type=Path);initial,_=pre.parse_known_args(argv)
    settings={}
    if initial.config:
        settings=json.loads(initial.config.read_text(encoding='utf-8-sig'))
        allowed={'workspace','state_dir','port','parallel','connect','accept_users','env_file','legacy_ae','air_motion','script_services','log_file'}
        if set(settings)-allowed:raise SystemExit('Unknown server configuration keys')
    p=argparse.ArgumentParser(description=__doc__,parents=[pre]);p.add_argument('--workspace',type=Path,default=Path(__file__).resolve().parents[2]);p.add_argument('--state-dir',type=Path)
    p.add_argument('--port',type=int,default=3005);p.add_argument('--parallel',type=int,default=4);p.add_argument('--connect',action='store_true');p.add_argument('--accept-users',action='store_true');p.add_argument('--env-file',type=Path)
    p.add_argument('--legacy-ae',action='store_true');p.add_argument('--air-motion',action='store_true')
    p.add_argument('--script-services',action='store_true')
    p.add_argument('--log-file',type=Path)
    p.set_defaults(**settings)
    a=p.parse_args(argv)
    for name in ('workspace','state_dir','env_file','log_file'):
        if getattr(a,name,None) is not None:setattr(a,name,Path(getattr(a,name)).resolve())
    if a.log_file:
        a.log_file.parent.mkdir(parents=True,exist_ok=True);sys.stdout=a.log_file.open('a',encoding='utf-8',buffering=1);sys.stderr=sys.stdout
    logging.basicConfig(stream=sys.stderr,level=logging.INFO,format='%(asctime)s %(levelname)s %(message)s')
    if a.connect and (not a.env_file or not a.env_file.is_file()):p.error('--connect requires an explicit --env-file')
    home=a.state_dir or Path(os.getenv('LOCALAPPDATA',str(Path.home()/'.local/share')))/'AIRStudio'/'ExecutionServer'
    store=None
    if a.connect:
        from dotenv import load_dotenv
        os.environ['AIR_WORKER_ENV_FILE']=str(a.env_file.resolve());load_dotenv(a.env_file,override=False)
        # Only connect mode loads operational worker configuration.
        code=Path(__file__).resolve().parents[2];sys.path.insert(0,str(code/'worker'))
        from worker.script_worker_store import ScriptStore
        store=ScriptStore()
    with singleton(home):
        server=Server(home,a.workspace,store=store,connect=a.connect,accept_users=a.accept_users,total=a.parallel,legacy_ae=a.legacy_ae,air_motion=a.air_motion,script_services=a.script_services)
        if a.connect:server.heartbeat()  # Fail closed before starting any consumer.
        http=serve(server,a.port);http.timeout=.5;server.start()
        for name in ('SIGINT','SIGTERM'):
            if hasattr(signal,name):signal.signal(getattr(signal,name),lambda *_:server.stop())
        print('AIR Studio server: http://127.0.0.1:'+str(a.port),flush=True)
        try:
            while server.thread.is_alive():http.handle_request()
        finally:
            server.stop();server.thread.join();http.server_close();server.journal.close()

if __name__=='__main__':main()

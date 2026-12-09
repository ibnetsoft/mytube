"""Host the installed script/translation/preparation services, without chat duplication."""
import argparse
import json
import sys
import threading
import time
from pathlib import Path


def main():
    p=argparse.ArgumentParser();p.add_argument('--home',type=Path,required=True);p.add_argument('--workspace',type=Path,required=True);a=p.parse_args()
    sys.path.insert(0,str(a.workspace));sys.path.insert(0,str(a.workspace/'worker'))
    # This is an adapter at the existing startup boundary, not a second queue.
    import worker.codex_cloud_chat as chat
    class HostedChat:
        def stop(self):pass
    chat.start=lambda *args,**kwargs:HostedChat()
    from worker.codex_local_console import app,PORT,jobs
    active={};activity_lock=threading.Lock();original_submit=jobs.pool.submit
    def submit(function,*args,**kwargs):
        def observed():
            key=threading.get_ident()
            with activity_lock:active[key]=(getattr(function,'__module__','')+'.'+getattr(function,'__name__','task'),time.monotonic())
            try:return function(*args,**kwargs)
            finally:
                with activity_lock:active.pop(key,None)
        return original_submit(observed)
    jobs.pool.submit=submit
    import uvicorn
    server=uvicorn.Server(uvicorn.Config(app,host='127.0.0.1',port=PORT,access_log=False,log_level='warning'))
    done=threading.Event()
    def state(status,detail):
        temp=a.home/'state.tmp';temp.write_text(json.dumps({'status':status,'detail':detail,'signal':time.time(),'pid':__import__('os').getpid()},ensure_ascii=False),encoding='utf-8');temp.replace(a.home/'state.json')
    def watch():
        last=None
        while not done.wait(.5):
            if(a.home/'stop').exists():server.should_exit=True;return
            with activity_lock:running=[name for name,started in active.values() if time.monotonic()-started>.5]
            busy=bool(running or getattr(jobs,'inflight',set()));status='working' if busy else 'idle'
            signature=(status,tuple(running))
            if signature!=last:state(status,'대본·번역·준비 서비스 '+('실행 중: '+', '.join(running) if busy else '요청 대기'));last=signature
    state('starting','기존 대본·번역·준비 서비스 연결 중')
    threading.Thread(target=watch,daemon=True).start()
    try:server.run()
    finally:
        done.set();jobs.pool.shutdown(wait=True);state('stopped','대본 서비스 정리 후 종료')

if __name__=='__main__':main()

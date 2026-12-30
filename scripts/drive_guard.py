"""Bounded cache housekeeping during sync-ack. No web-provided paths or shell commands."""
from contextlib import contextmanager
import hashlib
import hmac
import json
import os
import re
import shutil
import time
from pathlib import Path

KEY = 'air_center_v1:drive'
GIB = 1024**3
LOW = 50
CRITICAL = 20
MAX_BATCH = 3 * GIB
MAX_FILES = 200
DAYS = 7
ROOTS = (Path('G:/WorkData/Temp/CodexPrep'), Path('G:/AIRStudio/WorkData/Codex/tmp'))
# Enumerate known disposable build layouts only. Never descend into arbitrary project trees.
LAYOUTS = ('', 'auth-web', 'src/auth-web', 'repo/auth-web', 'build/auth-web', 'build', 'web/auth-web')
PACK = re.compile(r'(?:index|\d+)\.pack(?:\.old|\.br|\.gz)?')
BUCKET = re.compile(r'(?:client|server|edge-server)-(?:production|development)(?:-fallback)?')


def policy_value(secret, enabled, revision, key=KEY):
    message = f'{key}|{int(enabled)}|{revision}'.encode()
    return dict(enabled=enabled, revision=revision,
                signature=hmac.new(secret.encode(), message, hashlib.sha256).hexdigest())


def policy(api, key=KEY):
    from dotenv import dotenv_values
    rows = api.remote('GET', params={'select':'value', 'key':'eq.'+key})
    if len(rows) != 1:
        return None
    raw = json.loads(rows[0]['value'])
    if type(raw['enabled']) is not bool or type(raw['revision']) is not int:
        return None
    secret = dotenv_values(api.REPO/'.env')['SUPABASE_SERVICE_ROLE_KEY']
    expected = policy_value(secret,raw['enabled'],raw['revision'],key)
    if hmac.compare_digest(expected['signature'],raw['signature']):
        return expected
    return None


def safe(path):
    """Reject redirection at any existing component, even when it points back into the tree."""
    for part in (path,*path.parents):
        if getattr(part.lstat(),'st_file_attributes',0) & 1024 or part.is_symlink():
            return False
    return path.resolve(strict=True) == path


def info(entry, cutoff):
    s = entry.stat(follow_symlinks=False)
    if (getattr(s,'st_file_attributes',0) & (1|1024) or s.st_nlink!=1 or not s.st_ino
            or not entry.is_file() or entry.is_symlink() or max(s.st_mtime,s.st_ctime)>cutoff):
        return None
    return (s.st_ino,s.st_size,s.st_mtime_ns)


def find_packs(roots,cutoff,deadline):
    found = []
    skipped = 0
    for root in roots:
        try:
            if not root.exists() or not safe(root):
                continue
            for job in root.iterdir():
                if time.monotonic()>=deadline:
                    return found,skipped,True
                if not job.is_dir() or not safe(job) or job.stat().st_mtime>cutoff:
                    continue
                for layout in LAYOUTS:
                    if time.monotonic()>=deadline:
                        return found,skipped,True
                    cache = job/layout/'.next/cache/webpack'
                    if (not cache.is_dir() or not safe(cache) or cache.stat().st_mtime>cutoff
                            or cache.parents[1].stat().st_mtime>cutoff):
                        continue
                    for bucket in cache.iterdir():
                        if not BUCKET.fullmatch(bucket.name) or not bucket.is_dir() or not safe(bucket):
                            continue
                        if bucket.stat().st_mtime>cutoff:
                            continue
                        packs = []
                        for file in bucket.iterdir():
                            if time.monotonic()>=deadline:
                                return found,skipped,True
                            meta = info(file,cutoff) if PACK.fullmatch(file.name) else None
                            if not meta:
                                skipped+=1
                                break
                            packs.append((file,meta))
                        else:
                            if packs:
                                found.append((bucket,packs))
        except OSError:
            skipped+=1
    return found,skipped,False


def sweep(roots,free,now,deadline):
    cutoff=now-DAYS*86400
    groups,skipped,partial=find_packs(roots,cutoff,deadline)
    eligible=sum(meta[1] for _,items in groups for _,meta in items)
    count=removed=0
    # Skip oversized buckets. Recheck every entry before removing the index first.
    if free<LOW*GIB:
        for bucket,items in groups:
            if time.monotonic()>=deadline:
                partial=True
                break
            size=sum(m[1] for _,m in items)
            if size+removed>MAX_BATCH or len(items)+count>MAX_FILES:
                skipped+=1
                continue
            try:
                if (not safe(bucket) or bucket.stat().st_mtime>cutoff
                        or set(bucket.iterdir())!={f for f,_ in items}
                        or not all(info(f,cutoff)==m for f,m in items)):
                    skipped+=1
                    continue
                for f,m in sorted(items,key=lambda x:not x[0].name.startswith('index')):
                    if time.monotonic()>=deadline or not safe(f) or info(f,cutoff)!=m:
                        partial=True
                        break
                    f.unlink()
                    count+=1
                    removed+=m[1]
            except OSError:
                skipped+=1
    return dict(scanned=int(now*1000),eligible=eligible-removed,removed=removed,count=count,
                skipped=skipped,partial=partial)


def busy(items, now):
    for item in items:
        if item['status']=='off':
            continue
        if item['status'] in ('working','due','retry','verify','unknown'):
            return True
        h,m=map(int,item['start'].split(':'))
        offset=(now.hour*60+now.minute-h*60-m)%1440
        if offset>=1410 or offset<(120 if item.get('external') else 30):
            return True
    return False


def volumes():
    results=[]
    for letter in 'GDC':
        try:
            size=shutil.disk_usage(letter+':/')
            results.append(dict(letter=letter,free=size.free,total=size.total))
        except OSError:
            pass
    return results


@contextmanager
def exclusive(home):
    # The OS releases this lock even after a failed sync or a PC restart.
    with (home/'drive-scan.lock').open('a+b') as handle:
        if os.name=='nt':
            import msvcrt
            handle.seek(0)
            msvcrt.locking(handle.fileno(),msvcrt.LK_NBLCK,1)
        else:
            import fcntl
            fcntl.flock(handle,fcntl.LOCK_EX|fcntl.LOCK_NB)
        yield


def tick(api,items,now):
    try:
        with exclusive(api.HOME):
            return refresh(api,items,now)
    except (OSError,ValueError):
        return dict(volumes=volumes(),state='unverified',revision=0,last=None,history=[])


def refresh(api,items,now):
    state_path=api.HOME/'drive-status.json'
    previous=json.loads(state_path.read_text(encoding='utf8')) if state_path.exists() else {}
    report={'volumes':volumes(),'last':previous.get('last'),'history':previous.get('history',[])[:5],
            'low':LOW,'critical':CRITICAL,'days':DAYS,'revision':0,'state':'unverified'}
    try:
        config=policy(api)
        if not config:
            return report
        report['revision']=config['revision']
        if not config['enabled']:
            return {**report,'state':'off'}
        free=next(v['free'] for v in report['volumes'] if v['letter']=='G')
        if busy(items,now):
            return {**report,'state':'deferred'}
        interval=3600 if free<LOW*GIB else 6*3600
        last=report['last']
        if (last and last['scanned']>=config['revision'] and
                0<=now.timestamp()-last['scanned']/1000<interval and
                not (last.get('free',0)>=LOW*GIB and free<LOW*GIB)):
            return {**report,'state':'idle'}
        result=sweep(ROOTS,free,now.timestamp(),time.monotonic()+4)
        result['free']=shutil.disk_usage('G:/').free
        report['volumes']=volumes()
        report['last']=result
        if result['count']:
            report['history']=[result,*report['history']][:5]
        tmp=state_path.with_suffix('.new')
        tmp.write_text(json.dumps(dict(last=result,history=report['history'])),encoding='utf8')
        tmp.replace(state_path)
        report['state']='idle'
    except Exception:
        report['state']='unverified'
    return report

"""Resolve the existing native renderer's bundled tools without host PATH fallback."""
from pathlib import Path
import hashlib
import json
import sys
import os
import time
import copy
from contextlib import ExitStack, contextmanager
from contextvars import ContextVar

ROOT = Path(__file__).resolve().parents[1]
_PINNED = ContextVar('motion_runtime_pinned', default=None)


def load_runtime(root=None):
    root = Path(root or ROOT).resolve()
    pinned = _PINNED.get()
    if pinned and pinned['active'] and pinned['root'] == str(root) and pinned['pid'] == os.getpid():
        return copy.deepcopy(pinned['runtime'])
    return _verify_runtime(root)


def _verify_runtime(root, stack=None):
    manifest = root / 'runtime' / 'motion-runtime.json'
    if not manifest.exists():
        if (root/'isolated-package.json').exists() or getattr(sys,'_air_worker_isolated_build',False):
            raise ValueError('Bundled runtime manifest missing; host fallback refused')
        return None
    locked_dirs = set()
    def pin_directories(directory):
        if stack is None:return
        import win32file, win32con
        for folder in [root, *reversed(directory.relative_to(root).parents), directory]:
            folder = folder if folder.is_absolute() else root/folder
            if folder in locked_dirs:continue
            handle=win32file.CreateFile(str(folder),win32con.GENERIC_READ,
                win32con.FILE_SHARE_READ|win32con.FILE_SHARE_WRITE,None,
                win32con.OPEN_EXISTING,win32con.FILE_FLAG_BACKUP_SEMANTICS,None)
            stack.callback(handle.Close);locked_dirs.add(folder)
    def open_verified(file):
        if stack is None:return file.open('rb')
        import win32file, win32con, msvcrt
        pin_directories(file.parent)
        handle=win32file.CreateFile(str(file),win32con.GENERIC_READ,
            win32con.FILE_SHARE_READ,None,win32con.OPEN_EXISTING,
            win32con.FILE_FLAG_SEQUENTIAL_SCAN,None)
        raw=None
        try:
            actual=win32file.GetFinalPathNameByHandle(handle,0)
            if actual.startswith('\\\\?\\'):actual=actual[4:]
            if Path(actual).resolve()!=file.resolve():raise ValueError('Runtime path changed during pin')
            raw=handle.Detach()
            descriptor=msvcrt.open_osfhandle(raw,os.O_RDONLY|os.O_BINARY)
        except Exception:
            if raw is None:handle.Close()
            else:
                import win32api
                win32api.CloseHandle(raw)
            raise
        stream=os.fdopen(descriptor,'rb');stack.callback(stream.close)
        # The stack retains a SECOND handle for the entire operation. The caller
        # may close its read stream normally, but replacement/write remains denied.
        keeper=win32file.CreateFile(str(file),win32con.GENERIC_READ,
            win32con.FILE_SHARE_READ,None,win32con.OPEN_EXISTING,0,None)
        stack.callback(keeper.Close)
        return stream
    with open_verified(manifest) as stream:data=json.load(stream)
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
        with open_verified(file) as stream:
            actual = hashlib.file_digest(stream, 'sha256').hexdigest()
        if actual != item.get('sha256'):
            raise ValueError('Bundled runtime SHA mismatch: ' + name)
        tools[name] = str(file)
    return {'root': str(root), 'version': data['version'], 'tools': tools, 'manifest': data}


@contextmanager
def verified_runtime(root=None):
    """Hash once per job while Windows denies writes, deletes and path replacement.

    No stat-only/global cache. Outside this scope every call still hashes normally.
    Other platforms retain strict per-call verification rather than advisory locks.
    """
    root=Path(root or ROOT).resolve();existing=_PINNED.get()
    if existing and existing['active']and existing['root']==str(root)and existing['pid']==os.getpid():
        yield copy.deepcopy(existing['runtime']);return
    if os.name!='nt':yield load_runtime(root);return
    started=time.monotonic()
    with ExitStack()as stack:
        runtime=_verify_runtime(root,stack)
        if runtime is None:yield None;return
        runtime['verification_seconds']=time.monotonic()-started
        scope={'root':str(root),'pid':os.getpid(),'runtime':runtime,'active':True}
        token=_PINNED.set(scope)
        try:yield copy.deepcopy(runtime)
        finally:scope['active']=False;_PINNED.reset(token)


def executable(name):
    runtime = load_runtime()
    return runtime['tools'][name] if runtime else None

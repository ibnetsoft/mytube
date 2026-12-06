"""Own only one chat execution's process tree; never terminate shared apps."""
import os
import signal
import subprocess
import uuid


class ChatCancelled(Exception):
    pass


class OwnedExecution:
    def __init__(self, name=None):
        self.process = None
        self.name = name or ('AIR-Codex-Chat-' + str(uuid.uuid4()))
        self.handle = None
        self.stopped = False; self.blocked_reason = ''
        if os.name == 'nt':
            import ctypes as c
            from ctypes import wintypes as w
            self.c, self.w = c, w
            self.k = c.WinDLL('kernel32', use_last_error=True)
            specs = {'CreateJobObjectW': ([c.c_void_p, w.LPCWSTR], w.HANDLE),
                     'OpenJobObjectW': ([w.DWORD, w.BOOL, w.LPCWSTR], w.HANDLE),
                     'AssignProcessToJobObject': ([w.HANDLE, w.HANDLE], w.BOOL),
                     'TerminateJobObject': ([w.HANDLE, w.UINT], w.BOOL),
                     'CloseHandle': ([w.HANDLE], w.BOOL),
                     'CreateToolhelp32Snapshot': ([w.DWORD, w.DWORD], w.HANDLE),
                     'OpenThread': ([w.DWORD, w.BOOL, w.DWORD], w.HANDLE),
                     'ResumeThread': ([w.HANDLE], w.DWORD),
                     'OpenProcess': ([w.DWORD, w.BOOL, w.DWORD], w.HANDLE),
                     'IsProcessInJob': ([w.HANDLE, w.HANDLE, c.POINTER(w.BOOL)], w.BOOL),
                     'QueryInformationJobObject': ([w.HANDLE, c.c_int, c.c_void_p, w.DWORD, c.POINTER(w.DWORD)], w.BOOL)}
            for method, (args, result) in specs.items():
                function = getattr(self.k, method); function.argtypes = args; function.restype = result
            self.handle = self.k.OpenJobObjectW(0x000C, False, self.name) if name else self.k.CreateJobObjectW(None, self.name)
            if not self.handle and not name: raise OSError('Cannot isolate chat process')

    def start(self, command, **kwargs):
        if os.name == 'nt': kwargs['creationflags'] = subprocess.CREATE_NO_WINDOW | 0x00000004  # CREATE_SUSPENDED
        else: kwargs['start_new_session'] = True
        process = subprocess.Popen(command, **kwargs)
        self.process = process
        if os.name == 'nt':
            try:
                if not self.k.AssignProcessToJobObject(self.handle, int(process._handle)): raise OSError('Cannot assign chat process')
                self._resume(process.pid)
            except Exception:
                process.kill(); process.wait(); self.close(); raise
        return process

    def _resume(self, pid):
        c, w = self.c, self.w
        class Entry(c.Structure):
            _fields_ = [(name, kind) for name, kind in [('size', w.DWORD), ('usage', w.DWORD), ('tid', w.DWORD),
                        ('pid', w.DWORD), ('priority', w.LONG), ('delta', w.LONG), ('flags', w.DWORD)]]
        for name in ('Thread32First', 'Thread32Next'):
            fn = getattr(self.k, name); fn.argtypes = [w.HANDLE, c.POINTER(Entry)]; fn.restype = w.BOOL
        snapshot = self.k.CreateToolhelp32Snapshot(4, 0)
        if snapshot in (None, c.c_void_p(-1).value): raise OSError('Cannot inspect suspended chat thread')
        try:
            entry = Entry(); entry.size = c.sizeof(entry)
            found = self.k.Thread32First(snapshot, c.byref(entry))
            while found:
                if entry.pid == pid:
                    thread = self.k.OpenThread(2, False, entry.tid)
                    if not thread: raise OSError('Cannot open chat thread')
                    try:
                        if self.k.ResumeThread(thread) == 0xFFFFFFFF: raise OSError('Cannot resume chat thread')
                        return
                    finally: self.k.CloseHandle(thread)
                found = self.k.Thread32Next(snapshot, c.byref(entry))
            raise OSError('Chat thread missing')
        finally: self.k.CloseHandle(snapshot)

    def _visible_owned_app(self):
        c, w = self.c, self.w
        user = c.WinDLL('user32', use_last_error=True)
        callback_type = c.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
        user.EnumWindows.argtypes = [callback_type, w.LPARAM]; user.EnumWindows.restype = w.BOOL
        user.IsWindowVisible.argtypes = [w.HWND]; user.IsWindowVisible.restype = w.BOOL
        user.GetWindowThreadProcessId.argtypes = [w.HWND, c.POINTER(w.DWORD)]
        visible = []
        @callback_type
        def visit(window, _):
            if user.IsWindowVisible(window):
                pid = w.DWORD(); user.GetWindowThreadProcessId(window, c.byref(pid))
                process = self.k.OpenProcess(0x1000, False, pid.value)
                if process:
                    try:
                        owned = w.BOOL()
                        if self.k.IsProcessInJob(process, self.handle, c.byref(owned)) and owned.value: visible.append(pid.value)
                    finally: self.k.CloseHandle(process)
            return True
        user.EnumWindows(visit, 0)
        return bool(visible)

    def active_count(self):
        if os.name!='nt': return 0 if self.process and self.process.poll() is not None else None
        if not self.handle: return 0 if self.stopped else None
        buffer=self.c.create_string_buffer(65536);length=self.w.DWORD()
        if not self.k.QueryInformationJobObject(self.handle,3,buffer,len(buffer),self.c.byref(length)): return None
        return int.from_bytes(buffer.raw[:4],'little')

    def stop(self):
        if os.name == 'nt':
            if not self.handle:
                if not self.stopped: self.blocked_reason='이전 실행의 연결이 끊겨 종료를 확인할 수 없습니다.'
                return self.stopped
            if self._visible_owned_app():
                self.blocked_reason='열려 있는 작업 앱을 보존했습니다. 앱의 저장 상태를 확인한 뒤 다시 시도해 주세요.'
                if self.process and self.process.poll() is None: self.process.terminate()
                return False  # Preserve an interactive app and any unsaved-work dialog.
            if not self.k.TerminateJobObject(self.handle, 1): raise OSError('Cannot stop chat process tree')
        elif self.process:
            if self.process.poll() is not None:
                self.blocked_reason='이전 실행의 프로세스 그룹을 확인할 수 없습니다.';return False
            try: os.killpg(self.process.pid, signal.SIGKILL)
            except ProcessLookupError: pass
        if self.process:
            try: self.process.wait(timeout=5)
            except subprocess.TimeoutExpired: return False
        self.stopped=True;self.close()
        return True

    def close(self):
        if self.handle:
            self.k.CloseHandle(self.handle); self.handle = None

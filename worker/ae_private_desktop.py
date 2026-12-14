"""Run worker-owned Adobe processes on a noninteractive Windows desktop.

The interactive window station and the user's current desktop are never switched.
"""
import os
import subprocess
import uuid
from contextlib import ExitStack


class PrivateAdobeProcess:
    def __init__(self, command, cwd, log):
        import msvcrt
        import win32api
        import win32con
        import win32process
        import win32service

        self.args = list(map(str, command))
        self.returncode = None
        self.name = 'AIRStudio-Render-' + uuid.uuid4().hex
        desktop = win32service.CreateDesktop(
            self.name, 0, win32con.DESKTOP_CREATEWINDOW | win32con.DESKTOP_ENUMERATE |
            win32con.DESKTOP_READOBJECTS, None)
        try:
            startup = win32process.STARTUPINFO()
            startup.lpDesktop = self.name
            startup.dwFlags = win32con.STARTF_USESHOWWINDOW | win32con.STARTF_USESTDHANDLES
            startup.wShowWindow = win32con.SW_HIDE
            with ExitStack() as handles:
                parent = win32api.GetCurrentProcess()

                def share(file):
                    h = win32api.DuplicateHandle(parent, msvcrt.get_osfhandle(file.fileno()),
                                                 parent, 0, True, win32con.DUPLICATE_SAME_ACCESS)
                    handles.callback(h.Close)
                    return h

                startup.hStdInput = share(handles.enter_context(open(os.devnull, 'rb')))
                startup.hStdOutput = startup.hStdError = share(log)
                self.handle, thread, self.pid, _ = win32process.CreateProcess(
                    self.args[0], subprocess.list2cmdline(self.args), None, None, True,
                    subprocess.CREATE_NO_WINDOW, None, str(cwd), startup)
                thread.Close()
        except BaseException:
            desktop.CloseDesktop()
            raise
        # USER32 can attach well after CreateProcess returns.
        self.desktop = desktop

    def wait(self, timeout=None):
        import win32event
        import win32process
        if self.returncode is None:
            ms = win32event.INFINITE if timeout is None else max(0, int(timeout * 1000))
            if win32event.WaitForSingleObject(self.handle, ms) == win32event.WAIT_TIMEOUT:
                raise subprocess.TimeoutExpired(self.args, timeout)
            self.returncode = win32process.GetExitCodeProcess(self.handle)
            self.handle.Close()
            self.desktop.CloseDesktop()
        return self.returncode

    def poll(self):
        try:
            return self.wait(0)
        except subprocess.TimeoutExpired:
            return None


def start_adobe(command, cwd, log, *, isolated):
    if os.name == 'nt' and isolated:
        try:
            return PrivateAdobeProcess(command, cwd, log)
        except Exception as exc:
            # Never retry an isolated job on the user's desktop.
            raise RuntimeError(f'After Effects 전용 작업 화면을 열 수 없습니다. {exc}') from exc
    return subprocess.Popen(command, cwd=str(cwd), stdout=log, stderr=subprocess.STDOUT)

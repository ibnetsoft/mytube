"""Cancel only a newly isolated directing CLI, never a shared Adobe application."""
import subprocess
import time
from worker.codex_chat_process import OwnedExecution


class RenderStopUnconfirmed(BaseException):
    # Must pass through advisory review handlers that catch Exception/RuntimeError.
    # The job boundary handles this explicitly and withholds a stop acknowledgment.
    execution_unconfirmed = True


def run_owned(command, cancel_check, **kwargs):
    timeout = kwargs.pop('timeout', None)
    kwargs.pop('check', None)
    owner = OwnedExecution()
    deadline = time.monotonic() + timeout if timeout else None
    try:
        process = owner.start(command, **kwargs)
        while process.poll() is None:
            cancel_check()
            if deadline and time.monotonic() >= deadline:
                raise subprocess.TimeoutExpired(command, timeout)
            try: process.wait(timeout=.5)
            except subprocess.TimeoutExpired: pass
        cancel_check()
        return subprocess.CompletedProcess(command, process.returncode)
    finally:
        if not owner.stop():
            raise RenderStopUnconfirmed(owner.blocked_reason or 'Actual CLI termination could not be confirmed')
        owner.close()

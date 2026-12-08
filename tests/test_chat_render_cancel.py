import subprocess
import sys
import time
import pytest
from worker.chat_render_cancel import run_owned, RenderStopUnconfirmed


def test_owned_director_cli_stops_on_cancellation():
    start = time.monotonic()
    def check():
        if time.monotonic() - start > .2:
            raise RuntimeError('requested cancellation')
    with pytest.raises(RuntimeError, match='requested cancellation'):
        run_owned([sys.executable, '-c', 'import time; time.sleep(60)'], check,
                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
    assert time.monotonic() - start < 10


def test_completed_cli_returns_its_actual_exit_status():
    result = run_owned([sys.executable, '-c', 'raise SystemExit(3)'], lambda: None,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
    assert result.returncode == 3


def test_unconfirmed_stop_is_never_acknowledged(monkeypatch):
    class UnsafeOwner:
        blocked_reason = 'Shared visible app must be preserved'
        def start(self, *args, **kwargs): raise RuntimeError('cancelled')
        def stop(self): return False
    monkeypatch.setattr('worker.chat_render_cancel.OwnedExecution', UnsafeOwner)
    with pytest.raises(RenderStopUnconfirmed) as error:
        run_owned([], lambda: None)
    assert error.value.execution_unconfirmed
    assert not isinstance(error.value, Exception), 'Advisory review must not swallow unsafe termination'

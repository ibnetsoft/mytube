"""OS-owned resource locks shared by AE/chat/native children on this computer."""
from contextlib import contextmanager
import json
import os
import time
from pathlib import Path


@contextmanager
def acquire(directory, resource, cancelled=lambda:False, waiting=lambda:None):
    if resource not in ('ae','gpu'): raise ValueError('Unknown exclusive resource')
    directory=Path(directory);directory.mkdir(parents=True,exist_ok=True)
    with (directory/(resource+'.lock')).open('a+b') as file:
        file.seek(0,2)
        if not file.tell():file.write(b'0');file.flush()
        announced=False
        while True:
            if cancelled():raise InterruptedError('Resource wait cancelled')
            file.seek(0)
            try:
                if os.name=='nt':
                    import msvcrt
                    msvcrt.locking(file.fileno(),msvcrt.LK_NBLCK,1)
                else:
                    import fcntl
                    fcntl.flock(file,fcntl.LOCK_EX|fcntl.LOCK_NB)
                break
            except (OSError,BlockingIOError):
                if not announced:waiting();announced=True
                time.sleep(.2)
        try:yield
        finally:
            file.seek(0)
            if os.name=='nt':
                import msvcrt
                msvcrt.locking(file.fileno(),msvcrt.LK_UNLCK,1)
            else:
                import fcntl
                fcntl.flock(file,fcntl.LOCK_UN)

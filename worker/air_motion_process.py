"""Job-scoped Windows process lifetime; never touches other Worker/browser PIDs."""
import contextlib,ctypes,os,subprocess
from ctypes import wintypes as w

@contextlib.contextmanager
def owned_process(child):
    handle=None
    if os.name=='nt':
        class Basic(ctypes.Structure):
            _fields_=[('processTime',ctypes.c_longlong),('jobTime',ctypes.c_longlong),('flags',w.DWORD),('minimum',ctypes.c_size_t),('maximum',ctypes.c_size_t),('active',w.DWORD),('affinity',ctypes.c_size_t),('priority',w.DWORD),('scheduling',w.DWORD)]
        class IO(ctypes.Structure):_fields_=[(name,ctypes.c_ulonglong)for name in ('readOps','writeOps','otherOps','readBytes','writeBytes','otherBytes')]
        class Limits(ctypes.Structure):_fields_=[('basic',Basic),('io',IO),('processMemory',ctypes.c_size_t),('jobMemory',ctypes.c_size_t),('processPeak',ctypes.c_size_t),('jobPeak',ctypes.c_size_t)]
        k=ctypes.WinDLL('kernel32',use_last_error=True);k.CreateJobObjectW.restype=w.HANDLE;k.CreateJobObjectW.argtypes=[ctypes.c_void_p,w.LPCWSTR];k.SetInformationJobObject.argtypes=[w.HANDLE,ctypes.c_int,ctypes.c_void_p,w.DWORD];k.AssignProcessToJobObject.argtypes=[w.HANDLE,w.HANDLE];k.CloseHandle.argtypes=[w.HANDLE]
        handle=k.CreateJobObjectW(None,None);limits=Limits();limits.basic.flags=0x2000 # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if not handle or not k.SetInformationJobObject(handle,9,ctypes.byref(limits),ctypes.sizeof(limits))or not k.AssignProcessToJobObject(handle,w.HANDLE(int(child._handle))):
            if handle:k.CloseHandle(handle)
            child.kill();child.wait();raise OSError('Could not bind this native job to its owned Windows process group')
    try:yield child
    finally:
        if handle:k.CloseHandle(handle)
        elif child.poll()is None:child.terminate()
        if child.poll()is None:child.wait(timeout=15)

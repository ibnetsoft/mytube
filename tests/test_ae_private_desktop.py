import os
from pathlib import Path
import sys
import subprocess
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'worker'))
import ae_private_desktop as desktop
import ae_highlight_worker as ae


@pytest.mark.skipif(os.name != 'nt', reason='Windows USER32 desktop binding')
def test_private_process_really_uses_noninteractive_desktop_and_logs(tmp_path):
    program = """import ctypes as c
u=c.windll.user32
u.GetThreadDesktop.restype=c.c_void_p
thread=u.GetThreadDesktop(c.windll.kernel32.GetCurrentThreadId())
name=c.create_unicode_buffer(128)
assert u.GetUserObjectInformationW(c.c_void_p(thread),2,name,c.sizeof(name),c.byref(c.c_ulong()))
print(name.value)
"""
    log=tmp_path/'probe.txt'
    with log.open('wb') as stream:
        child=desktop.start_adobe([sys.executable,'-c',program],tmp_path,stream,isolated=True)
        assert child.wait(12)==child.poll()==0
    assert log.read_text().strip()==child.name and child.name.startswith('AIRStudio-Render-')


@pytest.mark.skipif(os.name != 'nt', reason='Windows-only private launch')
def test_failure_does_not_fall_back_to_user_desktop(monkeypatch):
    def fail(*args,**kwargs):
        raise OSError('no desktop')
    monkeypatch.setattr(desktop,'PrivateAdobeProcess',fail)
    monkeypatch.setattr(desktop.subprocess,'Popen',lambda *a,**k:pytest.fail('interactive fallback'))
    with pytest.raises(RuntimeError,match='no desktop'):
        desktop.start_adobe(['AfterFX.exe'],'.',None,isolated=True)


def test_isolated_script_waits_for_exit_without_force_closing(tmp_path,monkeypatch):
    script=tmp_path/'scene.jsx'
    script.write_text('// temporary scene')
    project=tmp_path/'scene.aep'
    class Busy:
        pid=43
        def wait(self,timeout):
            raise subprocess.TimeoutExpired('AfterFX.exe',timeout)
    def launch(cmd,cwd,log,isolated):
        assert isolated and '-m' in cmd
        wrapper=Path(cmd[-1]).read_text('utf8')
        assert 'CloseOptions.SAVE_CHANGES' in wrapper
        project.write_bytes(b'owned project')
        script.with_suffix('.status.txt').write_text('success|'+str(project))
        return Busy()
    monkeypatch.setattr(ae,'start_adobe',launch)
    monkeypatch.setattr(ae,'_stop_command',lambda p:pytest.fail('forced shutdown'))
    with pytest.raises(ae.AeWorkerError,match='PID 43'):
        ae._run_afterfx_script(tmp_path/'AfterFX.exe',script,project,isolated=True)


def test_render_engine_uses_private_desktop_and_output_log(tmp_path,monkeypatch):
    class Done:
        returncode=0
        def poll(self):return 0
    def launch(cmd,cwd,log,isolated):
        assert isolated
        log.write(b'worker')
        return Done()
    monkeypatch.setattr(ae,'start_adobe',launch)
    ae._run_checked(['aerender.exe','-output',str(tmp_path/'native.mp4'),'-mfr','OFF','100'])
    assert (tmp_path/'native.aerender.log').read_bytes()==b'worker'

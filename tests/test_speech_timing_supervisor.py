from pathlib import Path
from worker import local_media_supervisor as media

def test_timing_is_a_low_priority_bounded_existing_role(monkeypatch,tmp_path):
    monkeypatch.setattr(media,'HOME',tmp_path)
    manager=media.Supervisor()
    assert manager.choose(['speech_timing','render'])=='render'
    assert manager.choose(['speech_timing','scene_ae'])=='scene_ae'
    assert manager.choose(['speech_timing'])=='speech_timing'
    command=media.role_command('speech_timing')
    assert command[-1]=='--once'
    assert Path(command[-2]).name=='speech_timing_worker.py'
    assert Path(command[-2]).is_file()

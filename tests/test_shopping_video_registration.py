import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import pytest
from worker.scene_video_generation import register_shopping_video,VideoNeedsAttention

def test_registration_uses_same_web_handler_and_stdin_not_command_line_secrets():
    body={'job_id':'fixture','worker_token':'fixture-private-lease'}
    with patch('shutil.which',return_value='node'),patch('subprocess.run',return_value=SimpleNamespace(returncode=0,stdout='{"clip_id":"registered"}')) as run:
        assert register_shopping_video(body,Path('fixture-root'))=='registered'
        command=run.call_args.args[0]
        assert command[-1].endswith('register_shopping_scene_video.cjs')
        assert 'fixture-private-lease' not in str(command)
        assert json.loads(run.call_args.kwargs['input'])==body

def test_registration_failure_never_becomes_completed_clip():
    with patch('shutil.which',return_value='node'),patch('subprocess.run',return_value=SimpleNamespace(returncode=1,stdout='{"error":"source changed"}')):
        with pytest.raises(VideoNeedsAttention,match='source changed'):register_shopping_video({},Path('fixture-root'))

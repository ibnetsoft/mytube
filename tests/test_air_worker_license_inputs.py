"""Exercise actual normal Worker spec license inputs without running a freeze."""
import ast
from pathlib import Path
import shutil

import pytest

from scripts.air_worker_license_inputs import ffmpeg_license_data


@pytest.mark.parametrize('name', ['AIRWorker.spec', 'AIRWorker_onedir.spec'])
def test_normal_worker_specs_include_the_same_complete_license(tmp_path, name):
    root = Path(__file__).resolve().parents[1]
    source = tmp_path / 'source'
    text = source / 'packaging/windows/motion-notices/GPL-3.0.txt'
    text.parent.mkdir(parents=True)
    shutil.copy2(root / text.relative_to(source), text)
    tree = ast.parse((root / 'packaging/windows' / name).read_text(encoding='utf-8'))
    # Execute the real spec's license expression against real file preparation,
    # leaving PyInstaller/roles/packaging subprocesses completely unexecuted.
    calls = [n for n in ast.walk(tree) if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id == 'ffmpeg_license_data']
    assert len(calls) == 1
    entry = eval(compile(ast.Expression(calls[0]), name, 'eval'), {'ffmpeg_license_data': ffmpeg_license_data, 'root': str(source)})
    assert entry[1] == 'licenses'
    assert Path(entry[0]).name == 'FFmpeg-LICENSE.txt'
    assert Path(entry[0]).read_bytes() == text.read_bytes()
    assert Path(entry[0]).stat().st_size > 30000


def test_normal_worker_license_generation_refuses_short_or_tampered_text(tmp_path):
    text = tmp_path / 'packaging/windows/motion-notices/GPL-3.0.txt'
    text.parent.mkdir(parents=True)
    text.write_text('short ffmpeg -L notice')
    with pytest.raises(ValueError, match='SHA mismatch'):ffmpeg_license_data(tmp_path)
    assert not (tmp_path / 'build/_generated/FFmpeg-LICENSE.txt').exists()

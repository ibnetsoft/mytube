"""Package paths fail closed; no host tool/credential substitution."""
import hashlib
import json
import sys
from pathlib import Path

import pytest
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
import motion_runtime


def package(tmp_path):
    (tmp_path/'runtime').mkdir()
    tools={}
    for name in ('node','chromium','ffmpeg','ffprobe'):
        file=tmp_path/'runtime'/(name+'.exe');file.write_bytes(('fixture-'+name).encode())
        tools[name]={'path':file.relative_to(tmp_path).as_posix(),'sha256':hashlib.sha256(file.read_bytes()).hexdigest(),'version':'fixture-1'}
    data={'contract':'air_motion_runtime/v1','version':'008a-test','distribution_allowed':False,'tools':tools}
    def save(): (tmp_path/'runtime/motion-runtime.json').write_text(json.dumps(data),encoding='utf-8')
    save();return data,save


def test_source_checkout_without_manifest_retains_legacy_resolution(tmp_path,monkeypatch):
    assert motion_runtime.load_runtime(tmp_path) is None
    marker=tmp_path/'isolated-package.json';marker.write_text('{}')
    with pytest.raises(ValueError,match='host fallback refused'):motion_runtime.load_runtime(tmp_path)
    marker.unlink();monkeypatch.setattr(sys,'_air_worker_isolated_build',True,raising=False)
    with pytest.raises(ValueError,match='host fallback refused'):motion_runtime.load_runtime(tmp_path)


def test_bundled_paths_are_relative_and_content_verified(tmp_path):
    data,save=package(tmp_path);runtime=motion_runtime.load_runtime(tmp_path)
    assert all(Path(p).is_relative_to(tmp_path) for p in runtime['tools'].values())
    assert runtime['version']=='008a-test'


@pytest.mark.parametrize('path',['../outside.exe','C:/host/python.exe','runtime\\node.exe'])
def test_host_or_escaped_runtime_cannot_be_admitted(tmp_path,path):
    data,save=package(tmp_path);data['tools']['node']['path']=path;save()
    with pytest.raises(ValueError):motion_runtime.load_runtime(tmp_path)


def test_changed_runtime_never_falls_back_to_installed_tool(tmp_path):
    package(tmp_path);(tmp_path/'runtime/node.exe').write_bytes(b'changed')
    with pytest.raises(ValueError,match='SHA'):motion_runtime.load_runtime(tmp_path)


def test_unknown_distribution_flag_is_rejected(tmp_path):
    data,save=package(tmp_path);data['distribution_allowed']=True;save()
    with pytest.raises(ValueError,match='Unapproved'):motion_runtime.load_runtime(tmp_path)


def test_job_scope_hashes_once_and_denies_runtime_writes(tmp_path,monkeypatch):
    import os
    package(tmp_path);calls=[];original=motion_runtime.hashlib.file_digest
    def counted(*a,**k):calls.append(1);return original(*a,**k)
    monkeypatch.setattr(motion_runtime.hashlib,'file_digest',counted)
    with motion_runtime.verified_runtime(tmp_path)as runtime:
        if os.name=='nt':
            for _ in range(5):
                loaded=motion_runtime.load_runtime(tmp_path);loaded['tools']['node']='must not alter cached identity'
            assert len(calls)==4
            assert motion_runtime.load_runtime(tmp_path)['tools']['node']==runtime['tools']['node']
            for target in (tmp_path/'runtime/motion-runtime.json',tmp_path/'runtime/node.exe'):
                with pytest.raises(OSError):target.write_bytes(b'tampered')
            with pytest.raises(OSError):(tmp_path/'runtime/node.exe').rename(tmp_path/'runtime/moved.exe')
        else:
            motion_runtime.load_runtime(tmp_path);assert len(calls)==8
    (tmp_path/'runtime/node.exe').write_bytes(b'tampered after scope')
    with pytest.raises(ValueError,match='SHA'):motion_runtime.load_runtime(tmp_path)


def test_scope_releases_locks_on_error_and_cannot_escape_root(tmp_path):
    package(tmp_path)
    with pytest.raises(RuntimeError,match='cancel'):
        with motion_runtime.verified_runtime(tmp_path):raise RuntimeError('cancel')
    (tmp_path/'runtime/node.exe').write_bytes(b'changed')
    with pytest.raises(ValueError,match='SHA'):
        with motion_runtime.verified_runtime(tmp_path):raise AssertionError('must not enter')

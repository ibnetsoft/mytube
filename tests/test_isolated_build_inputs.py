"""Immutable snapshot reuse and native dependency notices remain auditable."""
import importlib.util
from pathlib import Path
import json

import pytest

spec=importlib.util.spec_from_file_location('isolated_builder',Path(__file__).resolve().parents[1]/'scripts/build_air_worker_isolated.py')
builder=importlib.util.module_from_spec(spec);spec.loader.exec_module(builder)


def test_reused_snapshot_never_links_mutable_checkout(tmp_path,monkeypatch):
    monkeypatch.setattr(builder,'ROOT',tmp_path)
    prior=tmp_path/'output/old/source';out=tmp_path/'output/new';out.mkdir(parents=True)
    for base in (tmp_path,prior):
        (base/'worker').mkdir(parents=True);(base/'worker/a.py').write_text('unchanged')
        (base/'worker/b.py').write_text('old')
    (tmp_path/'worker/b.py').write_text('updated')
    hook=prior/'packaging/windows/isolated_runtime_hook.py';hook.parent.mkdir(parents=True);hook.write_text('')
    (tmp_path/'.env').write_text('not for payload')
    monkeypatch.setattr(builder.subprocess,'check_output',lambda command,**kw:b'worker/a.py\0worker/b.py\0.env\0'if 'ls-files'in command else b'')
    result=builder.snapshot(out,prior)
    assert not(result/'.env').exists()
    (tmp_path/'worker/a.py').write_text('mutable checkout changed')
    assert (result/'worker/a.py').read_text()=='unchanged'
    assert (result/'worker/b.py').read_text()=='updated'
    assert (prior/'worker/b.py').read_text()=='old'
    assert json.loads((out/'snapshot-reuse.json').read_text())['checkout_hardlinks']is False


def test_reuse_refuses_unowned_source(tmp_path,monkeypatch):
    monkeypatch.setattr(builder,'ROOT',tmp_path);out=tmp_path/'output/new';out.mkdir(parents=True)
    with pytest.raises(ValueError,match='immutable prior'):builder.snapshot(out,tmp_path/'foreign')


def test_package_local_native_component_notices_are_preserved(tmp_path,monkeypatch):
    work=tmp_path/'work';work.mkdir();(work/'Analysis-00.toc').write_text("[('nativepkg', 'nativepkg.py', 'PYMODULE')]")
    package=tmp_path/'installed';notice=package/'nativepkg/ThirdPartyNotices.txt';notice.parent.mkdir(parents=True);notice.write_text('native component copyright')
    class Distribution:
        version='1.2.3';metadata={'License':'MIT'};files=[Path('nativepkg/ThirdPartyNotices.txt')]
        def locate_file(self,f):return package/f
    monkeypatch.setattr(builder.importlib.metadata,'packages_distributions',lambda:{'nativepkg':['native-package']})
    monkeypatch.setattr(builder.importlib.metadata,'distribution',lambda name:Distribution())
    notices=tmp_path/'notices';builder.python_notices(work,notices)
    data=json.loads((notices/'python-inventory.json').read_text())
    assert len(data[0]['notices'])==1
    assert (notices/data[0]['notices'][0]).read_text()=='native component copyright'

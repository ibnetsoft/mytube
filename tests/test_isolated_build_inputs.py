"""Immutable snapshot reuse and native dependency notices remain auditable."""
import importlib.util
from pathlib import Path
import json

import pytest

spec=importlib.util.spec_from_file_location('isolated_builder',Path(__file__).resolve().parents[1]/'scripts/build_air_worker_isolated.py')
builder=importlib.util.module_from_spec(spec);spec.loader.exec_module(builder)


def test_actual_ffmpeg_notice_is_not_a_substitute_for_the_full_gpl(tmp_path):
    notices=tmp_path/'licenses';notices.mkdir()
    (notices/'FFmpeg-actual-license.txt').write_text('short build notice')
    source=Path(__file__).resolve().parents[1]
    builder.complete_ffmpeg_license(notices,source)
    actual=notices/'FFmpeg-LICENSE.txt'
    assert actual.stat().st_size>30000
    assert 'END OF TERMS AND CONDITIONS' in actual.read_text(encoding='utf-8')
    assert (notices/'FFmpeg-actual-license.txt').read_text()=='short build notice'


def test_full_gpl_text_tampering_is_rejected_before_copy(tmp_path):
    source=tmp_path/'source';text=source/'packaging/windows/motion-notices/GPL-3.0.txt'
    text.parent.mkdir(parents=True);text.write_text('not the license')
    notices=tmp_path/'licenses';notices.mkdir()
    with pytest.raises(ValueError,match='GPL-3.0'):builder.complete_ffmpeg_license(notices,source)
    assert not(notices/'FFmpeg-LICENSE.txt').exists()


@pytest.mark.parametrize('relative',['.wallet_key','nested/.wallet_key','nested/private.key','runtime/chromium/debug.log'])
def test_final_payload_cannot_contain_local_private_keys(tmp_path,relative):
    with pytest.raises(ValueError,match='credential'):builder.validate_payload_file(tmp_path,relative)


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


@pytest.mark.parametrize('mutation',['sha','version'])
def test_supplemental_notices_reject_wrong_content_or_release(tmp_path,monkeypatch,mutation):
    import hashlib
    work=tmp_path/'work';work.mkdir();(work/'Analysis-00.toc').write_text("[('nativepkg', 'nativepkg.py', 'PYMODULE')]")
    source=tmp_path/'supplement';source.mkdir();(source/'LICENSE').write_text('copyright')
    entry={'name':'native-package','version':'1.2.3','source':'https://example.invalid/exact-release','notices':[{'file':'LICENSE','sha256':hashlib.sha256(b'copyright').hexdigest()}]}
    if mutation=='sha':(source/'LICENSE').write_text('changed')
    else:entry['version']='other-release'
    (source/'index.json').write_text(json.dumps({'contract':'air_worker_supplemental_notices/v1','distribution_allowed':False,'entries':[entry]}))
    class Distribution:
        version='1.2.3';metadata={'License':'MIT'};files=[]
    monkeypatch.setattr(builder.importlib.metadata,'packages_distributions',lambda:{'nativepkg':['native-package']})
    monkeypatch.setattr(builder.importlib.metadata,'distribution',lambda name:Distribution())
    with pytest.raises(ValueError,match='mismatch'):builder.python_notices(work,tmp_path/'notices',source)


def test_repack_refuses_changed_analyzed_python_without_touching_prior(tmp_path,monkeypatch):
    from types import SimpleNamespace
    monkeypatch.setattr(builder,'ROOT',tmp_path)
    build=tmp_path/'output/old';package=build/'dist/AIRWorker';package.mkdir(parents=True)
    (package/'isolated-package.json').write_text(json.dumps({'contract':'air_worker_isolated_package/v1','distribution_allowed':False}))
    source=build/'source/worker/a.py';source.parent.mkdir(parents=True);source.write_text('original')
    current=tmp_path/'worker/a.py';current.parent.mkdir();current.write_text('changed')
    work=build/'pyi-work';work.mkdir();(work/'Analysis-00.toc').write_text(repr([('worker.a',str(source),'PYMODULE')]))
    out=tmp_path/'output/new'
    with pytest.raises(ValueError,match='full freeze required'):builder.reuse_frozen(SimpleNamespace(reuse_frozen_package=str(package)),out)
    assert not out.exists()and source.read_text()=='original'

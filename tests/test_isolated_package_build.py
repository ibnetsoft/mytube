"""Package inventory keeps known immutable dictionaries, rejects user state."""
from pathlib import Path
import importlib.util
import shutil
import pytest

spec=importlib.util.spec_from_file_location('isolated_builder',Path(__file__).resolve().parents[1]/'scripts/build_air_worker_isolated.py')
builder=importlib.util.module_from_spec(spec);spec.loader.exec_module(builder)

@pytest.mark.parametrize('relative',['.env','.env.local','state/jobs.db','state/auth.sqlite','state/token.dpapi','_internal/pykakasi/data/unknown.db'])
def test_payload_rejects_state_and_unknown_dictionary(tmp_path,relative):
    with pytest.raises(ValueError):builder.validate_payload_file(tmp_path,relative)

def test_shipped_dictionary_is_accepted_only_with_exact_bytes(tmp_path):
    import pykakasi
    original=next((Path(pykakasi.__file__).parent/'data').glob('*.db'))
    relative='_internal/pykakasi/data/'+original.name
    target=tmp_path/relative;target.parent.mkdir(parents=True);shutil.copy2(original,target)
    builder.validate_payload_file(tmp_path,relative)
    target.write_bytes(b'not the shipped dictionary')
    with pytest.raises(ValueError,match='provenance'):builder.validate_payload_file(tmp_path,relative)

def test_prepare_runtime_copies_supplied_probe_and_can_resume(tmp_path,monkeypatch):
    from argparse import Namespace
    import imageio_ffmpeg
    source=tmp_path/'source';package=tmp_path/'payload';runtime=package/'runtime';package.mkdir()
    inputs=tmp_path/'input';inputs.mkdir();chrome=inputs/'chromium';chrome.mkdir()
    for p in (inputs/'node.exe',chrome/'chrome-headless-shell.exe',inputs/'ffprobe.exe',inputs/'ffmpeg.exe'):
        p.write_bytes(('immutable supplied '+p.name).encode())
    for rel in ('scripts/air_motion_worker.cjs','scripts/air_motion_headless.cjs','scripts/air_motion_chromium.cjs','scripts/air_motion_runtime.cjs','scripts/air_motion_verify_media.py','auth-web/tests/load-ts-module.cjs','auth-web/lib/core.ts','auth-web/lib/japaneseHistoricalDocumentaryStyle.json','auth-web/public/fonts/catalog.json','auth-web/public/fonts/fixture.woff','auth-web/public/comic/layouts.json','packaging/windows/THIRD_PARTY_NOTICES.md'):
        f=source/rel;f.parent.mkdir(parents=True,exist_ok=True);f.write_text('fixture source',encoding='utf-8')
    monkeypatch.setattr(builder,'ROOT',source)
    monkeypatch.setattr(builder,'npm_runtime',lambda *a:None)
    monkeypatch.setattr(builder,'python_notices',lambda *a:None)
    monkeypatch.setattr(imageio_ffmpeg,'get_ffmpeg_exe',lambda:str(inputs/'ffmpeg.exe'))
    monkeypatch.setattr(builder.urllib.request,'urlretrieve',lambda url,target:Path(target).write_text('fixture license'))
    monkeypatch.setattr(builder.subprocess,'check_output',lambda *a,**k:'v24.5.0\n'if k.get('text')else b'fixture actual build license')
    args=Namespace(node=str(inputs/'node.exe'),chromium=str(chrome/'chrome-headless-shell.exe'),ffprobe=str(inputs/'ffprobe.exe'))
    for attempt in range(2):
        builder.prepare_runtime(args,tmp_path,source,package,runtime)
        assert (runtime/'ffmpeg/ffprobe.exe').read_bytes()==(inputs/'ffprobe.exe').read_bytes()
        assert (runtime/'chromium/chrome-headless-shell.exe').read_bytes()==(chrome/'chrome-headless-shell.exe').read_bytes()
        assert (runtime/'node/node.exe').read_bytes()==(inputs/'node.exe').read_bytes()
        builder.copy_core_public(source,package)
        assert (package/'auth-web/public/comic/layouts.json').read_bytes()==(source/'auth-web/public/comic/layouts.json').read_bytes()
        assert (package/'auth-web/public/fonts/catalog.json').read_bytes()==(source/'auth-web/public/fonts/catalog.json').read_bytes()
        builder.copy_worker_contracts(source,package)
        assert (package/'_internal/auth-web/lib/japaneseHistoricalDocumentaryStyle.json').read_bytes()==(source/'auth-web/lib/japaneseHistoricalDocumentaryStyle.json').read_bytes()

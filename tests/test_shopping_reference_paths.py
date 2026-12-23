import json
import subprocess
import uuid
from pathlib import Path

import pytest
from worker.shopping_reference_paths import reference_path


def test_original_workspace_image_scope_is_unchanged(tmp_path):
    p=tmp_path/'output/codex-local-console/job/image.png'
    p.parent.mkdir(parents=True);p.write_bytes(b'fixture')
    assert reference_path(p,tmp_path)==p.resolve()
    with pytest.raises(ValueError):reference_path(tmp_path/'outside.png',tmp_path)


def test_operator_mount_is_scoped_to_exact_job_and_image_files(tmp_path):
    identity=uuid.uuid4().hex
    target=Path('G:/WorkData/TestOutputs/shopping-hook-demo-3b30caaaa78f4061b15d8cb5d1ee4a6b/guard-tests')/identity
    target.mkdir(parents=True)
    image=target/'source.png';image.write_bytes(b'image fixture, not production artwork')
    job=tmp_path/'output/codex-local-console'/identity;job.mkdir(parents=True)
    subprocess.run(['node','-e','require("fs").symlinkSync(process.argv[1],process.argv[2],"junction")',str(target),str(job/'product-sources')],check=True,capture_output=True)
    receipt=job/'source-root.json'
    receipt.write_text(json.dumps({'contract':'shopping_source_root/v1','job_id':identity,'root':str(target)}),encoding='utf-8')
    assert reference_path(image,tmp_path,'shopping-'+identity)==image.resolve()
    assert reference_path(image,tmp_path,'manual-'+identity)==image.resolve()
    with pytest.raises(ValueError):reference_path(image,tmp_path,'shopping-'+'0'*32)
    movie=target/'unreviewed.mp4';movie.write_bytes(b'not an image')
    with pytest.raises(ValueError):reference_path(movie,tmp_path,identity)
    receipt.write_text(json.dumps({'contract':'shopping_source_root/v1','job_id':identity,'root':str(tmp_path)}),encoding='utf-8')
    with pytest.raises(ValueError):reference_path(image,tmp_path,identity)

import hashlib
import io
from pathlib import Path
from types import SimpleNamespace
import pytest
from PIL import Image
from worker.shopping_detail_source import crop_box, frame_bytes, prepare_detail


def test_detail_runner_imports_in_a_fresh_standalone_image_job():
    import subprocess
    import sys
    result=subprocess.run([sys.executable,'-c',
        'from worker.shopping_detail_source import detail_runner; assert type(detail_runner()).__name__ == "CodexStagedContentRunner"'],
        cwd=Path(__file__).resolve().parents[1],capture_output=True,text=True,timeout=30)
    assert result.returncode==0,result.stderr


def fixture(tmp_path):
    directory=tmp_path/'attempt';directory.mkdir()
    root=tmp_path/'output/codex-local-console/fixture';root.mkdir(parents=True)
    image=Image.new('RGB',(512,1024),'#343434')
    image.paste('#ff0000',(0,0,512,256))
    file=root/'source.png';image.save(file);sha=hashlib.sha256(file.read_bytes()).hexdigest()
    executor=SimpleNamespace(workspace=tmp_path,record={'id':'fixture','attempt':1,'context':{'shopping_automation':True}},check_cancel=lambda:None,phase=lambda *a:None)
    detail={'local_file':str(file),'sha256':sha,'product_fingerprint':'product','review':{'status':'approved','source_sha256':sha}}
    source={'shopping_handoff':{'shot_role':'product_detail','detail_source':detail,'product_fingerprint':'product','image_prompt':'Source-visible garment detail'}}
    return executor,source,directory,file


def test_source_crop_preserves_original_content_and_registers_no_native_generation_claim(tmp_path):
    executor,source,directory,file=fixture(tmp_path)
    class Runner:
        def _stage(self,job,name,context,task):
            assert Path(context['_local_image_paths'][0])==file
            if 'review' in name:
                with Image.open(context['_local_image_paths'][1]) as out:
                    assert out.size==(1080,1920)
                    assert out.getpixel((540,100))==(52,52,52)
                return {'passed':True,'issues':[],'evidence':'Fixture: source garment region, red header excluded'}
            return {'box':{'x':128,'y':256,'width':256,'height':512},'evidence':'Fixture garment region'}
    out,info=prepare_detail(executor,source,directory,Runner())
    assert info['generation_tool']=='source_photo_crop'
    assert info['source_detail']['source_sha256']==hashlib.sha256(file.read_bytes()).hexdigest()
    assert info['sha256']==hashlib.sha256(out.read_bytes()).hexdigest()
    assert not (directory/'image-result.json').exists()
    assert file.read_bytes()!=out.read_bytes()


def test_invalid_crop_and_wrong_source_never_become_approved(tmp_path):
    for box in [{'x':-1,'y':0,'width':256,'height':512},{'x':0,'y':0,'width':600,'height':512},{'x':0,'y':0,'width':128,'height':512},{'x':0.0,'y':0,'width':256,'height':512}]:
        with pytest.raises(ValueError):crop_box({'box':box},(512,1024))
    executor,source,directory,file=fixture(tmp_path)
    source['shopping_handoff']['detail_source']['sha256']='a'*64
    with pytest.raises(ValueError):prepare_detail(executor,source,directory)
    source['shopping_handoff']['detail_source']['sha256']=hashlib.sha256(file.read_bytes()).hexdigest()
    class Reject:
        def _stage(self,job,name,ctx,task):
            return {'passed':False,'issues':['fixture framing issue'],'evidence':'Fixture actual output rejected'} if 'review' in name else {'box':{'x':128,'y':256,'width':256,'height':512}}
    with pytest.raises(ValueError,match='원본과 후보'):prepare_detail(executor,source,directory,Reject())
    assert len(list(directory.glob('product-detail-review-*.json')))==3
    executor.record['context']={}
    with pytest.raises(ValueError):prepare_detail(executor,source,directory)

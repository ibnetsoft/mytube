import copy
import hashlib
import json
import os
from pathlib import Path
import pytest
from worker.blender_scene_render import validate,direction,render

def specimen():
    return {'contract':'blender_scene/v1','settings':{'template':'bar_chart','title':'AIR Studio 비교','facts':'입력한 수치로 제작\n기존 음성은 별도 유지','motion':'hold','director':False,
        'bars':[{'label':'항목 A','value':30},{'label':'항목 B','value':70}]},
        'clock':{'fps':24,'frames':48,'duration_seconds':2},'size':{'width':1280,'height':720}}

@pytest.mark.parametrize('field,value',[('frames',0),('frames',361),('frames',float('nan')),('fps',60),('duration_seconds',3)])
def test_invalid_clocks(field,value):
    spec=specimen();spec['clock'][field]=value
    with pytest.raises(ValueError):validate(spec)

@pytest.mark.parametrize('bars',[[{'label':'A','value':float('inf')},{'label':'B','value':2}],[{'label':'A','value':True},{'label':'B','value':2}],[{'label':'A','value':0},{'label':'B','value':0}]])
def test_invalid_chart_values(bars):
    spec=specimen();spec['settings']['bars']=bars
    with pytest.raises(ValueError):validate(spec)

@pytest.mark.parametrize('indices',[[2],[-1],[0,0],[True],['0']])
def test_model_cannot_add_or_repeat_facts(indices):
    with pytest.raises(ValueError):direction(specimen(),{'accent_hex':'#38BDF8','feature_indices':indices})

def test_declarative_model_output_preserves_source():
    spec=specimen();original=copy.deepcopy(spec)
    assert direction(spec,{'accent_hex':'#38BDF8','feature_indices':[1,0]})['feature_indices']==[1,0]
    assert spec==original

@pytest.mark.parametrize('value',[None,{},[],False])
def test_director_does_not_silently_use_template(value):
    spec=specimen();spec['settings']['director']=True
    with pytest.raises(ValueError):direction(spec,value)

def test_director_runtime_and_health(monkeypatch,tmp_path):
    from worker import blender_scene_worker as worker
    runtime=tmp_path/'desktop.exe';runtime.touch()
    monkeypatch.setenv('AIR_BLENDER_WORK_DIR',str(tmp_path))
    monkeypatch.delenv('AIR_BLENDER_CODEX_PATH',raising=False)
    monkeypatch.setenv('CODEX_APP_RUNTIME_CLI_PATH',str(runtime))
    assert worker.codex_command()==[str(runtime)]
    assert not worker.director_ready()
    def fake_run(command,directory,*args,**kwargs):
        cmd=json.loads((directory/'director-launch.json').read_text())['command']
        assert cmd[0]==str(runtime) and cmd[cmd.index('--model')+1]=='gpt-6.3-astra'
        assert '--ignore-user-config' in cmd and 'read-only' in cmd
        (directory/'astra-direction.json').write_text('{"accent_hex":"#123456","feature_indices":[1]}')
    monkeypatch.setattr(worker,'run_owned',fake_run)
    worker.check_director()
    assert worker.director_ready()
    monkeypatch.setenv('AIR_BLENDER_CODEX_PATH',str(tmp_path/'missing.exe'))
    assert not worker.director_ready()
    monkeypatch.delenv('AIR_BLENDER_CODEX_PATH')
    monkeypatch.setattr(worker,'run_owned',lambda *a,**kw:None)
    with pytest.raises(FileNotFoundError):worker.check_director()
    assert not worker.director_ready()

@pytest.mark.skipif(os.getenv('AIR_BLENDER_SMOKE')!='1',reason='Explicit real Blender render')
def test_actual_blender_chart_and_product(tmp_path):
    from PIL import Image,ImageDraw
    chart=specimen();output,receipt=render(chart,tmp_path/'chart')
    assert receipt['frames']==48 and receipt['full_decode_passed'] and output.stat().st_size>1000
    assert (tmp_path/'chart/scene.blend').is_file()
    image=tmp_path/'product-source.png';im=Image.new('RGB',(800,900),'#e5e7eb');draw=ImageDraw.Draw(im)
    draw.rounded_rectangle((240,150,560,730),radius=45,fill='#1e293b');draw.rectangle((280,100,520,180),fill='#38bdf8');draw.text((340,400),'AIR',fill='white');im.save(image)
    product=specimen();product['settings'].update(template='product_card',title='AIR 제품 소개',bars=[],motion='push_in')
    product['source_sha256']=hashlib.sha256(image.read_bytes()).hexdigest();product['size']={'width':720,'height':1280}
    output,r=render(product,tmp_path/'product',image)
    assert r['source_sha256']==product['source_sha256'] and r['frames']==48 and r['full_decode_passed']
    assert hashlib.sha256(image.read_bytes()).hexdigest()==product['source_sha256']
    Path(os.environ['AIR_BLENDER_SMOKE_RECEIPT']).write_text(json.dumps({'chart':str(tmp_path/'chart/scene.mp4'),'product':str(output),'chart_receipt':receipt,'product_receipt':r},indent=2),encoding='utf-8')

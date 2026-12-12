import copy,hashlib
import pytest
from PIL import Image
from worker.psd_review_film import validate_film,write_project

def film(tmp_path):
 image=tmp_path/'actual-test-layer.png';Image.new('RGBA',(8,8),'red').save(image)
 sha=hashlib.sha256(image.read_bytes()).hexdigest()
 asset={'file':str(image),'sha256':sha,'width':8,'height':8,'stages':[{'name':'witch','file':str(image),'sha256':sha},{'name':'name','file':str(image),'sha256':sha}]}
 return {'contract':'psd_review_film/v1','duration':180,'fps':24,'assets':{'a':asset},'shots':[{'start':0,'end':180,'panels':[{'asset':'a','frame':[0,0,1,1],'stages':{}}]}],'audio':str(image),'audio_sha256':sha}

def test_cumulative_name_reveal_cannot_bypass_hidden_figure(tmp_path):
 p=film(tmp_path);p['shots'][0]['panels'][0]['stages']={'name':.2}
 with pytest.raises(ValueError,match='future reveal'):validate_film(p)
 p['shots'][0]['panels'][0]['stages']={'witch':.1,'name':.2};validate_film(p)

def test_changed_source_never_reuses_old_approval(tmp_path):
 p=film(tmp_path);validate_film(p);Image.new('RGBA',(8,8),'blue').save(p['assets']['a']['file'])
 with pytest.raises(ValueError,match='changed'):validate_film(p)

def test_saved_project_cannot_be_reused_for_a_new_frozen_plan(tmp_path):
 p=film(tmp_path);out=tmp_path/'version-1';write_project(p,out,samples=False)
 changed=copy.deepcopy(p);changed['shots'][0]['panels'][0]['stages']={'witch':.1}
 with pytest.raises(ValueError,match='new version'):write_project(changed,out,samples=False)

@pytest.mark.parametrize('frame',[[0,0,0,1],[0,0,float('nan'),1],[.9,0,.2,1]])
def test_invalid_panel_extent_rejected(tmp_path,frame):
 p=film(tmp_path);p['shots'][0]['panels'][0]['frame']=frame
 with pytest.raises(ValueError,match='panel'):validate_film(p)

def test_sample_frame_clock_is_dynamic_and_preserves_v1(tmp_path):
 p=film(tmp_path);p.update(contract='psd_review_film/v2',duration=32);p['shots'][0]['end']=32
 validate_film(p);jsx,_,_=write_project(p,tmp_path/'sample',samples=False)
 assert '1,P.duration,P.fps' in jsx.read_text() and 'mix.outPoint=P.duration' in jsx.read_text()
 p['duration']=32.01
 with pytest.raises(ValueError,match='clock'):validate_film(p)
 p['duration']=32;p['contract']='psd_review_film/v1'
 with pytest.raises(ValueError,match='clock'):validate_film(p)


def test_original_v1_composition_name_is_backward_compatible(tmp_path):
 import json
 p=film(tmp_path);jsx,project,_=write_project(p,tmp_path/'legacy',samples=False)
 frozen=json.loads(jsx.read_text().split(';\n',1)[0][6:])
 assert project.name=='Saint_Review_180.aep' and frozen['composition']=='SAINT_REVIEW_180'
 p['shots'][0]['end']=float('nan')
 with pytest.raises(ValueError,match='finite'):validate_film(p)

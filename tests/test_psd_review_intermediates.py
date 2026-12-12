import copy
import pytest
from test_psd_review_film import film
from worker.psd_review_film import validate_film,write_project

def test_short_video_cannot_silently_freeze_at_later_global_shot(tmp_path):
 p=film(tmp_path);p['contract']='psd_review_film/v2';p['duration']=32
 first=p['shots'][0];first['end']=30
 second=copy.deepcopy(first);second.update(start=30,end=32)
 p['shots']=[first,second]
 p['assets']['clip']={**p['assets']['a'],'stages':[],'media':{'kind':'video','fps':24,'frames':48}}
 second['panels'][0]['asset']='clip'
 validate_film(p)
 second['panels'][0]['source_start_frame']=1
 with pytest.raises(ValueError,match='normal-speed'):validate_film(p)
 second['panels'][0]['source_start_frame']=0
 jsx,_,_=write_project(p,tmp_path/'render',False)
 # Actual native render is separately verified against source frames in production.
 assert 'sourceLayer.startTime=begin-(panel.source_start_frame||0)/P.fps' in jsx.read_text()

def test_camera_anchor_and_motion_window_are_bounded(tmp_path):
 p=film(tmp_path);q=p['shots'][0]['panels'][0]
 q.update(pan_from=[.5,.2],pan_to=[.5,.7],camera_window=[.1,.8]);validate_film(p)
 q['camera_window']=[.8,.1]
 with pytest.raises(ValueError,match='window'):validate_film(p)
 q['camera_window']=[.1,.8];q['pan_to']=[.5,float('nan')]
 with pytest.raises(ValueError,match='anchor'):validate_film(p)

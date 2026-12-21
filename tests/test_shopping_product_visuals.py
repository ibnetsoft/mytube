import copy,hashlib
from pathlib import Path
from PIL import Image
import pytest
from worker.shopping_product_visuals import validate_plan,frame_original,source_first
from worker.shopping_automatic import settings_for,validate_shot_scope

def test_source_plan_binds_each_actual_photo_crop_and_variable_ai_selection(tmp_path):
 p=tmp_path/'original.png';Image.new('RGB',(600,1000),'black').save(p)
 candidates=[{'id':1,'local_file':str(p),'sha256':hashlib.sha256(p.read_bytes()).hexdigest()}]
 value={'shots':[{'candidate_id':1,'box':{'x':0,'y':0,'width':600,'height':1000},'source_evidence':'visible black garment','camera':{'kind':'push_in'},'ai_video':False,'label':'상품 전체'} for _ in range(3)]}
 plan=validate_plan(value,candidates,3,0);assert len(plan['shots'])==3
 assert all(s['source_sha256']==candidates[0]['sha256'] for s in plan['shots'])
 with pytest.raises(ValueError):validate_plan(value,candidates,3,2)
 bad=copy.deepcopy(value);bad['shots'][0]['box']['x']=1
 with pytest.raises(ValueError):validate_plan(bad,candidates,3)
 box=value['shots'][0]['box'];raw=p.read_bytes();assert frame_original(raw,box)==frame_original(raw,box) and p.read_bytes()==raw

def test_source_first_scope_never_recasts_or_routes_normal_longform():
 assert not source_first({'web_brief':{}})
 assert not source_first({'web_brief':{'shopping_automation':True}})
 req={'web_brief':{'shopping_automation':{'source_strategy':'product_originals'}}};assert source_first(req)
 assert settings_for({'title':'longform'},'normal')=={'title':'longform'}

def test_multiple_ai_cut_selection_follows_frozen_product_plan_not_a_one_cut_quota():
 shots=[{'scene_id':f'product_{i}','ai_video':i!=2} for i in range(1,4)]
 wf={'shopping_product_analysis':{'shopping_product_visual_plan':{'shots':shots}},'stages':[{'output':{'scenes':shots}},{'output':{'cuts':[{'cut_id':str(i),'scene_id':s['scene_id']} for i,s in enumerate(shots)]}}]}
 req={'web_brief':{'shopping_automation':{}}}
 validate_shot_scope(2,{'selections':[{'cut_id':'0','selected':True},{'cut_id':'2','selected':True}]},req,wf)
 with pytest.raises(ValueError):validate_shot_scope(2,{'selections':[{'cut_id':'0','selected':True}]},req,wf)

def test_apparel_detail_cannot_intersect_measured_face_exclusion(tmp_path):
 p=tmp_path/'source.png';Image.new('RGB',(600,1000),'navy').save(p)
 candidates=[{'id':1,'local_file':str(p),'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'detail_face_exclusions':[[100,0,200,220]]}]
 value={'shots':[{'candidate_id':1,'box':{'x':0,'y':0,'width':600,'height':1000},'source_evidence':'visible garment','camera':{'kind':'push_in'},'ai_video':False} for _ in range(3)]}
 value['shots'][1]['box']={'x':0,'y':100,'width':600,'height':900}
 with pytest.raises(ValueError,match='partially intersects'):validate_plan(value,candidates,3)
 value['shots'][1]['box']={'x':0,'y':0,'width':600,'height':1000}
 assert len(validate_plan(value,candidates,3)['shots'])==3
 value['shots'][1]['box']={'x':0,'y':250,'width':600,'height':750}
 assert len(validate_plan(value,candidates,3)['shots'])==3

@pytest.mark.parametrize('camera_kind',['push_in','pull_out','pan_left','pan_right','pan_up','pan_down'])
def test_actual_source_photo_motion_decodes_moves_and_retains_all_source_edges(tmp_path,camera_kind):
 from worker.shopping_photo_motion import render_photo_motion
 from PIL import ImageDraw
 p=tmp_path/'photo.png';image=Image.new('RGB',(360,640),'#ecebe9');d=ImageDraw.Draw(image);d.rectangle((80,70,280,540),fill='#171e28');d.line((100,85,240,110),fill='white',width=4)
 colors=[(255,0,0),(0,255,0),(0,0,255),(255,255,0)]
 for (x,y),color in zip([(2,2),(342,2),(2,622),(342,622)],colors):d.rectangle((x,y,x+15,y+15),fill=color)
 image.save(p)
 sha=hashlib.sha256(p.read_bytes()).hexdigest();spec={'execution_scope':'shopping_product/v1','provider':'source_photo_motion','scene_duration':.75,'aspect':'9:16','duration':8,
 'shopping_product_motion':{'source_image_sha256':sha,'engine':'source_photo_motion','ai_video':False,'source_sha256':sha,'source_evidence':'visible source product','camera':{'kind':camera_kind}}}
 video,r=render_photo_motion(p,tmp_path,spec)
 assert video.is_file() and r['decoded_frames']==19 and r['first_last_changed_pixels_at_270x480']>100
 assert r['ai_video_generated'] is False
 import cv2,numpy as np
 cap=cv2.VideoCapture(str(video))
 while True:
  ok,frame=cap.read()
  if not ok:break
  rgb=cv2.cvtColor(frame,cv2.COLOR_BGR2RGB).astype(np.int16)
  for color in colors:assert np.count_nonzero(np.max(np.abs(rgb-np.array(color)),axis=2)<45)>30,'A source corner left the actual camera envelope'
 cap.release()
 if camera_kind=='pan_down':
  from worker.scene_video_generation import prepare_video
  clip,info=prepare_video(video,tmp_path,spec)
  assert clip.read_bytes()==video.read_bytes() and info['frames']==19 and info['duration']==19/24
 p.write_bytes(b'changed')
 with pytest.raises(ValueError,match='해시'):render_photo_motion(p,tmp_path,spec)

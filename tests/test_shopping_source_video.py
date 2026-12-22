import copy,hashlib,json,subprocess
from pathlib import Path
import pytest
from bs4 import BeautifulSoup
from worker.shopping_source_video import discover,enabled,acquire,probe,frame_at,render_source_video

@pytest.fixture
def media(tmp_path):
 import imageio_ffmpeg
 p=tmp_path/'source.mp4';subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),'-y','-v','error','-f','lavfi','-i','testsrc2=size=320x240:rate=24:duration=4','-c:v','libx264','-pix_fmt','yuv420p',str(p)],check=True,capture_output=True)
 image=tmp_path/'frame.png';sha=frame_at(p,0,image);raw=p.read_bytes();digest=hashlib.sha256(raw).hexdigest()
 spec={'provider':'source_product_video','execution_scope':'shopping_product/v1','scene_duration':1.,'shopping_product_motion':{'engine':'source_product_video','ai_video':False,'source_image_sha256':sha,'source_sha256':sha,'source_evidence':'actual test pattern','source_box':{'x':0,'y':0,'width':320,'height':240},'camera':{'kind':'push_in'},'source_video':{'url':'https://media.example.com/product.mp4','sha256':digest,'reviewed':True,'source_evidence':'actual source','start_seconds':0.,'end_seconds':3.,'duration_seconds':4.}}}
 return p,image,spec,lambda _: {'raw':raw}

def test_discovery_uses_product_sources_and_rejects_private_urls_and_unrelated_reviews():
 soup=BeautifulSoup('<header><video src="https://media.example.com/ad.mp4"></video></header><main><video><source src="/product.mp4"></video><div class="reviews"><video src="https://media.example.com/review.mp4"></video></div></main>','html.parser')
 v=discover(soup,{'video':{'contentUrl':'http://127.0.0.1/private.mp4'}},'https://shop.example.com/p')
 assert [r['url'] for r in v]==['https://shop.example.com/product.mp4']
 assert not enabled({'web_brief':{}})
 assert not enabled({'web_brief':{'shopping_automation':{'source_strategy':'product_originals'}}})
 assert enabled({'web_brief':{'shopping_automation':{'source_strategy':'product_originals','source_video_policy':'auto'}}})

def test_actual_original_clip_keeps_full_frame_native_time_and_has_no_generated_audio(media,tmp_path):
 source,image,spec,fetcher=media;out,receipt=render_source_video(image,tmp_path,spec,fetcher)
 assert receipt['mode']=='original_video' and receipt['native_speed'] and receipt['full_frame_retained']
 assert not receipt['source_audio_included'] and not receipt['ai_video_generated']
 assert receipt['frames']==25 and probe(out)['width']==1080 and probe(out)['height']==1920
 assert hashlib.sha256(source.read_bytes()).hexdigest()==receipt['source_video_sha256']

def test_short_locked_interval_falls_back_to_photo_motion_instead_of_looping_or_slowing(media,tmp_path):
 source,image,spec,fetcher=media;spec['scene_duration']=2.;spec['shopping_product_motion']['source_video']['end_seconds']=1.
 out,receipt=render_source_video(image,tmp_path,spec,fetcher)
 assert receipt['mode']=='image_fallback' and receipt['reason']=='original_interval_shorter_than_locked_scene'
 assert receipt['photo_motion']['decoded_frames']==49

def test_source_hash_scope_bounds_and_review_fail_closed(media,tmp_path):
 source,image,spec,fetcher=media
 for mutate in [lambda s:s.update(execution_scope='longform'),lambda s:s['shopping_product_motion']['source_video'].update(reviewed=False),lambda s:s['shopping_product_motion']['source_video'].update(end_seconds=8),lambda s:s.update(scene_duration=float('nan'))]:
  wrong=copy.deepcopy(spec);mutate(wrong)
  with pytest.raises(ValueError):render_source_video(image,tmp_path,wrong,fetcher)

def test_acquisition_distinguishes_missing_inaccessible_and_verified_originals(media,tmp_path):
 source,image,spec,fetcher=media;r={'product':{'source_videos':[]}}
 assert acquire(r,tmp_path,fetcher)==[] and r['source_video_selection']['state']=='not_found'
 r={'product':{'source_videos':[{'url':'https://media.example.com/a.mp4'}]}}
 def fail(_):raise ValueError('unavailable')
 assert acquire(r,tmp_path,fail)==[] and r['source_video_selection']['state']=='unusable'
 assert len(acquire(r,tmp_path,fetcher))==1 and r['source_video_selection']['state']=='ready'


def test_changed_original_hash_uses_only_frozen_photo_instead_of_the_changed_movie(media,tmp_path):
 source,image,spec,fetcher=media;spec['shopping_product_motion']['source_video']['sha256']='a'*64
 out,receipt=render_source_video(image,tmp_path,spec,fetcher)
 assert receipt['mode']=='image_fallback' and receipt['reason']=='original_video_hash_changed'
 assert receipt['source_image_sha256']==spec['shopping_product_motion']['source_image_sha256']

def test_interval_review_rejects_a_different_variant_before_the_plan_can_use_it(media,tmp_path):
 from worker.shopping_source_video import prepare_plan
 source,image,spec,fetcher=media
 video={'id':'video-1','local_file':str(source),'url':'https://media.example.com/product.mp4','sha256':hashlib.sha256(source.read_bytes()).hexdigest(),'duration_seconds':4.,'width':320,'height':240,'samples':[{'seconds':0.,'path':str(image)}]}
 photo={'id':1,'local_file':str(image),'sha256':hashlib.sha256(image.read_bytes()).hexdigest()}
 class Runner:
  def _stage(self,identity,stage,context,task):
   if stage=='shopping_detail_original_video_edit_plan':return {'use_original_video':True,'reason':'candidate','shots':[{'source_id':'video-1','start_seconds':0.,'end_seconds':1.,'source_evidence':'candidate pattern','label':'detail'}]}
   if stage=='shopping_detail_original_video_window_review':return {'windows':[{'id':w['id'],'passed':False,'evidence':'wrong variant'} for w in context['windows']]}
   assert stage=='shopping_detail_original_video_interval_review' and len(context['_local_image_paths'])>=4
   return {'passed':False,'evidence':'different product color'}
 report={'product':{'name':'test'},'input_fingerprint':'fixture','source_video_selection':{'state':'ready'}}
 assert not prepare_plan(report,[video],[photo],Runner(),'fixture',{'web_brief':{'shopping_automation':{'target_seconds':10,'image_count':1}}})
 assert report['source_video_selection']['state']=='rejected' and 'shopping_product_visual_plan' not in report
 assert len(report['source_video_selection']['rejected_interval_attempts'])==3


def test_failed_interval_is_replanned_from_actual_feedback_and_independently_reviewed_again(media,tmp_path):
 from worker.shopping_source_video import prepare_plan
 source,image,spec,fetcher=media
 video={'id':'video-1','local_file':str(source),'url':'https://media.example.com/product.mp4','sha256':hashlib.sha256(source.read_bytes()).hexdigest(),'duration_seconds':4.,'width':320,'height':240,'samples':[{'seconds':0.,'path':str(image)}]}
 photo={'id':1,'local_file':str(image),'sha256':hashlib.sha256(image.read_bytes()).hexdigest()}
 class Runner:
  plans=0
  reviews=0
  def _stage(self,identity,stage,context,task):
   if stage=='shopping_detail_original_video_edit_plan':
    self.plans+=1
    if self.plans==2:assert context['rejected_interval_attempts'][0]['reason']=='wrong color after transition'
    return {'use_original_video':True,'reason':'matching source interval','shots':[{'source_id':'video-1','start_seconds':0. if self.plans==1 else 2.,'end_seconds':1. if self.plans==1 else 3.,'source_evidence':'actual pattern','label':'detail'}]}
   self.reviews+=1
   return {'passed':self.reviews==2,'evidence':'wrong color after transition' if self.reviews==1 else 'actual interval matches'}
 runner=Runner();report={'product':{'name':'test'},'input_fingerprint':'fixture','source_video_selection':{'state':'ready'}}
 assert prepare_plan(report,[video],[photo],runner,'fixture',{'web_brief':{'shopping_automation':{'target_seconds':10,'image_count':1}}})
 assert runner.plans==runner.reviews==2
 assert report['source_video_selection']['state']=='selected'
 selected=report['shopping_product_visual_plan']['shots'][0]['source_video']
 assert selected['start_seconds']==2. and selected['interval_review']['passed']


def test_reviewed_window_recovery_uses_only_passed_frames_and_keeps_photo_storyboard(media,tmp_path,monkeypatch):
 from worker.shopping_source_video import recover_reviewed_window
 from worker import shopping_product_visuals
 source,image,spec,fetcher=media
 video={'id':'video-1','local_file':str(source),'url':'https://media.example.com/product.mp4','sha256':hashlib.sha256(source.read_bytes()).hexdigest(),'duration_seconds':4.,'width':320,'height':240,'samples':[]}
 photo={'id':1,'local_file':str(image),'sha256':hashlib.sha256(image.read_bytes()).hexdigest()}
 def photo_plan(report,*args):
  report['shopping_product_visual_plan']={'strategy':'product_originals','shots':[{'scene_number':1,'scene_id':'product_1','source':photo},{'scene_number':2,'scene_id':'product_2','source':photo}]}
  report['automatic_media']={'referenced_image_paths':[str(image)]}
  return report['shopping_product_visual_plan']
 monkeypatch.setattr(shopping_product_visuals,'prepare_plan',photo_plan)
 class Runner:
  def _stage(self,identity,stage,context,task):
   assert stage=='shopping_detail_original_video_window_review'
   assert all(Path(p).is_file() for p in context['_local_image_paths'])
   return {'windows':[{'id':w['id'],'passed':w['start_seconds'] in (1.,2.),'evidence':'actual matching window' if w['start_seconds'] in (1.,2.) else 'different variant'} for w in context['windows']]}
 report={'product':{'name':'fixture'},'input_fingerprint':'fixture','source_video_selection':{'state':'rejected'}}
 assert recover_reviewed_window(report,[video],[photo],Runner(),'fixture',{'web_brief':{'shopping_automation':{'target_seconds':10}}})
 plan=report['shopping_product_visual_plan'];assert plan['strategy']=='original_video_first'
 assert plan['shots'][1]['source']==photo
 selected=plan['shots'][0]['source_video'];assert selected['start_seconds']==1. and selected['end_seconds']==3.
 assert selected['interval_review']['method']=='actual_window_frames'


def test_new_native_plan_crops_studio_whitespace_and_reviews_framed_pixels_but_locked_plan_keeps_source(media,tmp_path):
 from worker.shopping_source_video import prepare_plan
 from PIL import Image,ImageDraw
 source,image,spec,fetcher=media
 product=tmp_path/'studio.png';im=Image.new('RGB',(600,800),'#f4f3ef');ImageDraw.Draw(im).rectangle((170,200,430,690),fill='#242424');im.save(product)
 video={'id':'video-1','local_file':str(source),'url':'https://media.example.com/product.mp4','sha256':hashlib.sha256(source.read_bytes()).hexdigest(),'duration_seconds':4.,'width':320,'height':240,'samples':[{'seconds':0.,'path':str(image)}]}
 photo={'id':1,'local_file':str(product),'sha256':hashlib.sha256(product.read_bytes()).hexdigest()}
 class Runner:
  def _stage(self,identity,stage,context,task):
   if stage=='shopping_detail_original_video_edit_plan':return {'use_original_video':True,'reason':'source matched','shots':[{'source_id':'video-1','start_seconds':0.,'end_seconds':1.,'source_evidence':'actual pattern','label':'opening'},{'source_id':'photo-1','source_evidence':'complete dark product','label':'detail'}]}
   assert all(Path(p).is_file() for p in context['_local_image_paths'])
   assert sum('selected-portrait-' in p for p in context['_local_image_paths'])==2
   return {'passed':True,'evidence':'Actual framed photos and interval inspected'}
 for locked in [False,True]:
  report={'product':{'name':'fixture'},'input_fingerprint':'fixture','source_video_selection':{'state':'ready'}}
  request={'web_brief':{'shopping_automation':{'source_strategy':'product_originals','target_seconds':10,'image_count':2},**({'existing_scenes':[{'scene_number':1}]} if locked else {})}}
  assert prepare_plan(report,[video],[photo],Runner(),'fixture',request)
  plan=report['shopping_product_visual_plan'];box=plan['shots'][1]['source_box']
  if locked:assert box=={'x':0,'y':0,'width':600,'height':800} and 'editorial_profile' not in plan
  else:assert box['width']<400 and box['height']<600 and plan['editorial_profile']=='concise_source/v1'
  assert plan['shots'][1]['frame_review']['independent_storyboard_review'] is True

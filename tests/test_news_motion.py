import unittest,copy
from worker.news_motion import validate,overlay_data
from worker.news_motion_overlay import layer
from worker.foreign_shorts_source import SourceError
from worker.news_dvids import candidates
class MotionTests(unittest.TestCase):
 def fixture(self):
  spec={'kind':'process','title':'공개된 개발 단계','unit':'','rows':[{'label':'현재','value':'함정 인도'},{'label':'향후','value':'통합 시험'}]}
  chart={'id':'chart','authorship':'source_bound_infographic/v1','chart_scene':1,'chart_spec':spec}
  base={'id':'sea','kind':'video','description':'실제 함정 항해'}
  shots=[{'asset_id':'sea','duration':5,'overlay':{'asset_id':'chart','start':.5,'duration':3,'rows':[0],'layout':'left'}},{'asset_id':'sea','duration':5}]
  return {'scenes':[{'text':'함정 인도와 통합 시험'}],'media_catalog':[base,chart]},[{'shots':shots}]
 def test_pacing_requires_reselection_for_long_holds_and_low_motion(self):
  p,v=self.fixture();self.assertEqual(validate(p,v,10)['overlay_seconds'],3)
  v[0]['shots'][1]['duration']=8
  with self.assertRaisesRegex(SourceError,'자동 재편집'):validate(p,v,13)
  p,v=self.fixture();p['media_catalog'][0]['kind']='image'
  with self.assertRaises(SourceError):validate(p,v,10)
 def test_data_is_only_allowed_on_real_moving_source_and_matching_scene(self):
  p,v=self.fixture();p['media_catalog'][1]['chart_scene']=2
  with self.assertRaises(SourceError):validate(p,v,10)
  p,v=self.fixture();v[0]['shots'][0]['overlay']['duration']=5
  with self.assertRaises(SourceError):validate(p,v,10)
 def test_panel_has_transparency_and_disappears_before_cut(self):
  p,v=self.fixture();o=v[0]['shots'][0]['overlay'];spec=p['media_catalog'][1]['chart_spec']
  im=layer(spec,o,1);self.assertEqual(im.getpixel((1800,500))[3],0);self.assertGreater(im.getpixel((80,240))[3],0);self.assertLess(im.getpixel((80,240))[3],255)
  self.assertIsNone(layer(spec,o,4).getbbox())
 def test_length_cannot_attach_to_a_different_ship(self):
  p,v=self.fixture();spec=p['media_catalog'][1]['chart_spec'];spec.update(kind='dimensions',title='다산정약용함',unit='m',rows=[{'label':'길이','value':170},{'label':'폭','value':21}]);p['scenes'][0]['text']='다산정약용함의 길이'
  o=v[0]['shots'][0]['overlay'];o['measurement']={'subject':'다산정약용함','keyframes':[{'bow':[.2,.5],'stern':[.8,.5]}]*3}
  with self.assertRaisesRegex(SourceError,'실제 대상'):validate(p,v,10)
  p['media_catalog'][0]['description']='다산정약용함 실제 측면';self.assertEqual(validate(p,v,10)['measurement_shots'],1)
  o['measurement']['keyframes'][0]={'bow':[.2,.5],'stern':[.8,.9]}
  with self.assertRaises(SourceError):validate(p,v,10)
 def test_navy_institution_requires_rank_unit_and_item_public_domain(self):
  html='<h1>Ship tour</h1><h4 class="public-domain">PUBLIC DOMAIN</h4><div class="asset_information"><h3>Video by <a href="/portfolio/123/name">Petty Officer 2nd Class Person</a></h3><a href="/unit/abc">Commander, Naval Surface Force, U.S. Pacific Fleet</a></div><source src="https://d34w7g4gy10iej.cloudfront.net/video/2310/DOD_109926340/DOD_109926340.mp4">'
  url='https://www.dvidshub.net/video/899679/tour';self.assertEqual(len(candidates(html,url,'s')),1)
  for bad in (html.replace('Petty Officer 2nd Class','Civilian'),html.replace('Commander, Naval Surface Force, U.S. Pacific Fleet','Private Company'),html.replace('PUBLIC DOMAIN','COPYRIGHT')):self.assertFalse(candidates(bad,url,'s'))
 def test_motion_timing_fits_the_actual_clock_without_extending_hold_limits(self):
  from worker.news_edit_timing import fit
  from worker.news_media_render import shot_schedule
  p,v=self.fixture();p['presentation']='motion_overlay_v1';base=p['media_catalog'][0];base.update(sha256='source',source_id='s',credit='source',license='fixture',duration=40,sampled_windows=[{'start':x,'end':x+8} for x in (0,8,16,24)])
  p['media_catalog'][1].update(sha256='chart',authored_spec_sha256='spec')
  shots=[]
  for i,start in enumerate((0,8,16,24)):
   cut={'asset_id':'sea','start':start,'weight':1,'relation':'comparison_subject','narration_anchor':'함정 인도','visible_subject':'검증된 실제 함정','composition':str(i),'reason':'장면 설명'}
   if i<3:cut['overlay']={'asset_id':'chart','start':.5,'duration':3,'rows':[0],'layout':'left'}
   shots.append(cut)
  p['visual_edit']=[{'scene':1,'shots':shots}]
  for total in (20,22):
   result=fit(p,[{'start':0}],total);items,visuals=shot_schedule(result,[{'start':0}],total,subject_mode=True,explainer_mode=True)
   self.assertEqual(sum(s['frames'] for _,_,s,_,_ in items),round(total*30));self.assertTrue(all(s['duration']<=7 for _,_,s,_,_ in items));self.assertEqual(validate(result,visuals,total)['overlay_seconds'],9)
 def test_static_source_is_repaired_even_if_model_only_records_a_note(self):
  from unittest.mock import patch
  import tempfile
  from worker.news_auto_visual import review
  class Job:row={'id':'test','sources':[]}
  class Runner:
   def _stage(self,*args):return {'usable':True,'bad_shots':[],'quality_notes':['동작이 적음']}
  p,_=self.fixture();p['presentation']='motion_overlay_v1';voice={'audio_sha256':'voice','timeline':[]}
  with tempfile.TemporaryDirectory() as temp,patch('worker.news_auto_visual.frames',return_value=([],[{'scene':1,'shot':1,'source_motion_delta':0.01}],[])):
   result=review(Job(),p,voice,10,temp,Runner(),None);self.assertFalse(result['usable']);self.assertEqual(result['bad_shots'][0]['shot'],1)
 def test_motion_recut_expands_owned_short_preview_and_keeps_original_file(self):
  import tempfile,hashlib
  from unittest.mock import patch
  from worker.news_media_sources import collect_media
  from worker.foreign_shorts_source import digest
  from pathlib import Path
  page='https://nanuri.ktv.go.kr/shot/detail?cntntsId=1';url='https://cdnplay.g.ktv.go.kr/Lowres/a/playlist.m3u8'
  sources=[{'id':'s','url':'https://news.example.org/a','title':'함정 소식','research_media_urls':[page]}]
  settings={'automation':'news_auto_v1','presentation':'motion_overlay_v1','edit_profile':'explainer_news_v1'}
  candidate={'url':url,'page_url':page,'source_id':'s','kind':'video','acquisition':'public_preview_no_login','license':'KOGL-1','policy_url':'https://www.kogl.or.kr/info/licenseType1.do'}
  with tempfile.TemporaryDirectory() as temp:
   home=Path(temp);original=home/'owned-original.mp4';original.write_bytes(b'original-short-preview');seed={**candidate,'id':'old','file':str(original),'sha256':digest(original),'max_preview_seconds':90}
   def download(c,path,*args):
    self.assertEqual(c['max_preview_seconds'],270);path.write_bytes(b'long-public-preview');c['source_window_seconds']=265;return {'source':{'sha256':hashlib.sha256(b'long-public-preview').hexdigest(),'fetched_at':'now'}}
   fetched={'html':'item','raw':b'item','source':{'sha256':'policy','final_url':page}}
   with patch('worker.news_media_sources.fetch_product_page',return_value=fetched),patch('worker.news_media_sources.discover_subject_pages',return_value=[]),patch('worker.news_media_sources.archive_candidates',return_value=[candidate]),patch('worker.news_media_sources.download_preview',side_effect=download) as read:
    assets=collect_media(sources,settings,home,seed_assets=[seed]);self.assertEqual(len(assets),1);self.assertEqual(assets[0]['max_preview_seconds'],270);self.assertEqual(original.read_bytes(),b'original-short-preview')
    self.assertEqual(collect_media(sources,settings,home),assets);self.assertEqual(read.call_count,1)
 def test_window_budget_includes_the_end_of_long_sources(self):
  from worker.news_media_edit import motion_windows
  ranges=[(i*8+.4,i*8+7.8) for i in range(32)];windows=motion_windows(ranges,263)
  self.assertIn(ranges[-1],windows);self.assertTrue(any(start>240 for start,end in windows));self.assertLessEqual(len(windows),40)
 def test_unavailable_full_hull_uses_labeled_proportional_data_over_video(self):
  p,v=self.fixture();p['analysis']={'visual_subject_kind':'naval'};spec=p['media_catalog'][1]['chart_spec'];spec.update(kind='dimensions',title='공표 선체 제원',unit='m',rows=[{'label':'길이','value':170},{'label':'폭','value':21}]);v[0]['shots'][0]['overlay']['rows']=[0,1]
  metrics=validate(p,v,10);self.assertEqual(metrics['dimension_shots'],1);self.assertEqual(metrics['measurement_shots'],0)
  image=layer(spec,v[0]['shots'][0]['overlay'],1.5);self.assertGreater(image.getpixel((110,493))[3],0);self.assertEqual(image.getpixel((1800,500))[3],0)
 def test_relative_graphic_dates_use_the_article_year_without_changing_durations(self):
  from worker.news_motion_overlay import display_value
  o={'_source_dates':{'article':'2026-12-22'}}
  self.assertEqual(display_value({'value':'지난해 9월','source_id':'article'},o,'process',''),'2025-09')
  self.assertEqual(display_value({'value':'12월 22일','source_id':'article'},o,'process',''),'2026-12-22')
  self.assertEqual(display_value({'value':'1년여 평가','source_id':'article'},o,'process',''),'1년여 평가')
 def test_selected_pixel_review_contains_the_actual_source_date_and_credit_brand(self):
  import tempfile,subprocess
  import numpy as np
  from pathlib import Path
  from PIL import Image
  from worker.news_auto_visual import frames
  from worker.foreign_shorts_worker import ffmpeg_path
  from worker.foreign_shorts_source import digest
  def run(args,**kw):
   r=subprocess.run([ffmpeg_path(),'-hide_banner',*map(str,args)],capture_output=True,check=True,**kw);return r.stdout,r.stderr
  with tempfile.TemporaryDirectory() as temp:
   home=Path(temp);source=home/'source.mp4';run(['-y','-v','error','-f','lavfi','-i','color=c=navy:size=320x180:rate=30:duration=5','-c:v','libx264','-threads','1',source])
   p,v=self.fixture();p.update(presentation='motion_overlay_v1',_review_settings={'presentation':'motion_overlay_v1','language':'ko','font_scale':1.5,'edit_profile':'explainer_news_v1','as_of':'2026-12-23'});p['scenes'][0]['headline']='검수 미리보기'
   p['media_catalog'][0].update(file=str(source),sha256=digest(source),source_id='s',credit='실제 출처',license='fixture',duration=5,sampled_windows=[{'start':0,'end':5}],depiction='archive_video',date='2025-09-17',event_label='실제 함정 자료')
   p['media_catalog'][1].update(sha256='chart',authored_spec_sha256='spec',credit='기사 원문');cut=v[0]['shots'][0];cut.update(start=0,weight=1,relation='comparison_subject',narration_anchor='함정 인도',visible_subject='실제 함정',composition='검토 구도');cut['overlay']['duration']=2;p['visual_edit']=[{'scene':1,'shots':[cut]}]
   images,manifest,visuals=frames(p,{'timeline':[{'start':0}]},5,home/'pixels',run)
   self.assertEqual(len(manifest),7)
   with Image.open(home/'pixels/s1-c1-0.jpg') as frame:arr=np.asarray(frame.convert('RGB'))
   self.assertGreater(np.sum(np.all(arr[320:360]>170,axis=2)),40)
 def test_institutional_creator_credit_is_recovered_from_owned_source_text(self):
  from worker.news_dvids import display_credit
  a={'license':'US-GOV-PD','credit':'U.S. Navy / DVIDS','description':'Video by Petty Officer 2nd Class Example Person USS Example Ship Subscribe 12'}
  self.assertEqual(display_credit(a),'U.S. Navy / Petty Officer 2nd Class Example Person')
  a['license']='private';self.assertEqual(display_credit(a),'U.S. Navy / DVIDS')
 def test_timing_failure_keeps_the_automatically_corrected_cut_for_the_next_repair(self):
  from unittest.mock import patch
  from worker.news_auto_visual import select_reviewed
  import tempfile
  from pathlib import Path
  class Job:
   row={'id':'fixture','sources':[]}
   def check(self):pass
   def bridge(self,*args,**kw):return {'revision':1,'edit_hash':'saved'}
  plan={'scenes':[{'text':'원래 대본'}],'media_catalog':[],'visual_edit':[{'scene':1,'shots':[{'marker':'original'}]}]};voice={'audio_sha256':'voice','timeline':[{'start':0}]}
  class Runner:
   calls=[]
   def _stage(self,job,name,context,task):
    self.calls.append(context['plan']['visual_edit'][0]['shots'][0]['marker'])
    return {'scenes':[{'scene':1,'shots':[{'marker':'first' if len(self.calls)==1 else 'second'}]}]}
  runner=Runner()
  def fitting(p,*args):
   if p['visual_edit'][0]['shots'][0]['marker']=='first':raise SourceError('정보 노출 시간이 부족합니다.')
   return p
  with tempfile.TemporaryDirectory() as temp,patch('worker.news_edit_timing.fit',side_effect=fitting),patch('worker.news_auto_visual.review',side_effect=[{'usable':False,'bad_shots':[{'scene':1,'shot':1,'reason':'bad source'}]},{'usable':True}]):
   (Path(temp)/'qa').mkdir();result,_=select_reviewed(Job(),plan,voice,10,temp,runner,None);self.assertEqual(runner.calls,['original','first']);self.assertEqual(result['visual_edit'][0]['shots'][0]['marker'],'second')
 def test_recovered_draft_is_unapproved_and_bound_to_exact_voice_and_sources(self):
  from worker.news_auto_visual import recover_draft
  import tempfile,json
  from pathlib import Path
  class Job:row={'id':'fixture','sources':[{'id':'source','text':'원문'}]}
  p={'scenes':[{'text':'확정 대본'}],'media_catalog':[],'visual_edit':[]};v={'audio_sha256':'voice','timeline':[{'start':0}]}
  with tempfile.TemporaryDirectory() as temp:
   home=Path(temp);requests=home/'review_requests';requests.mkdir();base='news-auto-visual-fixture.video_toon_foreign_news_clock_repair_1.hash';context={'sources':Job.row['sources'],'audio_sha256':v['audio_sha256'],'actual_timeline':v['timeline'],'actual_duration':10,'plan':p};(requests/(base+'.input.json')).write_text(json.dumps(context),encoding='utf-8');(requests/(base+'.attempt-1.response.json')).write_text(json.dumps({'scenes':[{'scene':1,'shots':[]}]}),encoding='utf-8')
   result=recover_draft(Job(),p,v,10,home);self.assertEqual(len(result['visual_edit']),1);self.assertFalse(json.loads((home/'qa/repair-draft.json').read_text())['approved']);self.assertEqual(recover_draft(Job(),p,{**v,'audio_sha256':'changed'},10,home),p)
 def test_each_cut_identity_uses_the_reviewed_subject_without_rewriting_the_catalog(self):
  from worker.news_media_render import source_identity
  asset={'event_label':'다국적 함정 귀항 자료'};shot={'visible_subject':'정조대왕함 DDG-995 선수'}
  self.assertEqual(source_identity(asset,shot),'정조대왕함 DDG-995 선수');self.assertEqual(asset['event_label'],'다국적 함정 귀항 자료');self.assertEqual(source_identity(asset),asset['event_label'])
 def test_joint_timing_repairs_overlay_exposure_without_new_sources_or_facts(self):
  from worker.news_edit_timing import fit
  from worker.news_media_render import shot_schedule
  p,v=self.fixture();p['presentation']='motion_overlay_v1';p['media_catalog'][0].update(sha256='source',source_id='s',credit='source',license='fixture',duration=40,sampled_windows=[{'start':x,'end':x+8} for x in (0,8,16,24)]);p['media_catalog'][1].update(sha256='chart',authored_spec_sha256='spec')
  shots=[]
  for n,start in enumerate((0,8,16,24)):
   cut={'asset_id':'sea','start':start,'weight':1,'relation':'comparison_subject','narration_anchor':'함정 인도','visible_subject':'검증한 함정','composition':str(n)}
   if n==0:cut['overlay']={'asset_id':'chart','start':.5,'duration':3,'rows':[0],'layout':'left'}
   shots.append(cut)
  p['visual_edit']=[{'scene':1,'shots':shots}];original=copy.deepcopy(p);result=fit(p,[{'start':0}],20);items,visuals=shot_schedule(result,[{'start':0}],20,subject_mode=True,explainer_mode=True)
  self.assertGreaterEqual(result['visual_edit'][0]['shots'][0]['overlay']['duration'],5);self.assertEqual(result['scenes'],original['scenes']);self.assertEqual(result['media_catalog'],original['media_catalog']);self.assertEqual([s['start'] for s in result['visual_edit'][0]['shots']],[0,8,16,24]);self.assertEqual(p,original);self.assertFalse(validate(result,visuals,20)['needs_repair'])
  protected=copy.deepcopy(p);protected['_source_safe_caps']={'1:1':{'asset_id':'sea','start':0,'frames':90}}
  with self.assertRaises(SourceError):fit(protected,[{'start':0}],20)
  p['media_catalog'][0]['sampled_windows'][0]['end']=3.6
  with self.assertRaises(SourceError):fit(p,[{'start':0}],20)
 def test_visual_repairs_cannot_rewrite_unflagged_sources_or_screen_text(self):
  from worker.news_auto_visual import scoped_candidate
  def shot(name):return {'asset_id':name,'start':0,'weight':1,'visible_subject':name}
  plan={'scenes':[{'text':'확정 대본'}],'visual_edit':[{'scene':1,'shots':[shot('a'),shot('b'),shot('c')]}]};original=copy.deepcopy(plan);proposal={'scenes':[{'scene':1,'shots':[shot('wrong-a'),shot('fixed-b'),shot('wrong-c')]}]};feedback={'bad_shots':[{'scene':1,'shot':2,'reason':'나쁜 구도'}]}
  result=scoped_candidate(plan,proposal,feedback,{'timeline':[{'start':0}]},15)
  self.assertEqual([s['asset_id'] for s in result['visual_edit'][0]['shots']],['a','fixed-b','c']);self.assertEqual(result['_source_safe_caps']['1:1']['frames'],150);self.assertEqual(plan,original)
 def test_scoped_repair_can_split_one_bad_cut_and_preserve_other_time_budgets(self):
  from worker.news_auto_visual import scoped_candidate
  def shot(name):return {'asset_id':name,'start':0,'weight':1,'visible_subject':name}
  plan={'scenes':[{'text':'대본'}],'visual_edit':[{'scene':1,'shots':[shot('a'),shot('b'),shot('c')]}]};proposal={'repairs':[{'scene':1,'shot':2,'replacement_shots':[shot('d'),shot('e')]}]};feedback={'bad_shots':[{'scene':1,'shot':2,'reason':'범위가 짧음'}]}
  result=scoped_candidate(plan,proposal,feedback,{'timeline':[{'start':0}]},15);shots=result['visual_edit'][0]['shots'];self.assertEqual([s['asset_id'] for s in shots],['a','d','e','c']);self.assertEqual(sum(s['weight'] for s in shots[1:3]),1);self.assertEqual(result['_source_safe_caps']['1:4']['asset_id'],'c');self.assertEqual([b['shot'] for b in result['_repair_scope']],[2,3])
 def test_unnecessary_companion_rewrites_are_rejected(self):
  from worker.news_auto_visual import scoped_candidate
  plan={'scenes':[{'text':'대본'}],'visual_edit':[{'scene':1,'shots':[{'asset_id':'a','start':0,'weight':1},{'asset_id':'b','start':0,'weight':1}]}]};proposal={'repairs':[{'scene':1,'shot':1,'replacement_shots':[{'asset_id':'wrong'}]}]}
  with self.assertRaises(SourceError):scoped_candidate(plan,proposal,{'bad_shots':[{'scene':1,'shot':2}]},{'timeline':[{'start':0}]},10)
 def test_recovery_keeps_the_best_actual_reviewed_layout_instead_of_a_regressed_edit(self):
  from worker.news_auto_visual import recover_draft
  import tempfile,json
  from pathlib import Path
  class Job:row={'id':'fixture','sources':[]}
  p={'scenes':[{'text':'대본'}],'media_catalog':[],'visual_edit':[]};voice={'audio_sha256':'voice','timeline':[{'start':0}]}
  with tempfile.TemporaryDirectory() as temp:
   home=Path(temp);folder=home/'review_requests';folder.mkdir()
   for n,count in ((1,1),(2,2)):
    edit=[{'scene':1,'shots':[{'asset_id':f'layout-{n}','weight':1}]*3}];feedback={'method':'actual_selected_frames/v1','audio_sha256':'voice','bad_shots':[{'scene':1,'shot':i+1} for i in range(count)]};context={'sources':[],'audio_sha256':'voice','actual_timeline':voice['timeline'],'actual_duration':15,'plan':{**p,'visual_edit':edit},'repair_feedback':feedback};(folder/f'news-auto-visual-fixture.video_toon_foreign_news_clock_repair_{n}.hash.input.json').write_text(json.dumps(context),encoding='utf-8')
   result=recover_draft(Job(),p,voice,15,home);self.assertEqual(result['visual_edit'][0]['shots'][0]['asset_id'],'layout-1');self.assertEqual(len(result['_recovery_feedback']['bad_shots']),1);self.assertFalse(json.loads((home/'qa/repair-draft.json').read_text())['approved'])
 def test_panel_subject_comes_from_its_own_quoted_article_and_story(self):
  from worker.news_motion_overlay import display_title
  spec={'title':'대잠전·추진체계','rows':[{'source_id':'a'},{'source_id':'a'}]};o={'_source_titles':{'a':'국가의 방패 ‘동방함’ 인도'},'_story_text':'동방함은 새 체계를 탑재했습니다.'}
  self.assertEqual(display_title(spec,o),'동방함 · 대잠전·추진체계');self.assertEqual(spec['title'],'대잠전·추진체계');spec['rows'][1]['source_id']='b';self.assertEqual(display_title(spec,o),spec['title'])
 def test_top_information_is_a_shallow_translucent_rail_above_the_hull(self):
  p,v=self.fixture();spec=p['media_catalog'][1]['chart_spec'];o={**v[0]['shots'][0]['overlay'],'layout':'top','rows':[0,1]};image=layer(spec,o,1.5)
  self.assertGreater(image.getpixel((100,240))[3],0);self.assertLess(image.getpixel((100,240))[3],255);self.assertEqual(image.getpixel((100,600))[3],0);self.assertEqual(image.getpixel((1800,600))[3],0)
 def test_title_wrapping_keeps_short_korean_words_whole(self):
  from worker.news_motion_overlay import wrap_words
  from worker.news_fonts import font
  from PIL import Image,ImageDraw
  draw=ImageDraw.Draw(Image.new('RGB',(2,2)));lines=wrap_words(draw,'탑재 체계와 향후 확보 능력',font(47,'ko'),400)
  self.assertTrue(any('능력' in line for line in lines));self.assertFalse(any(line.endswith('능') or line.startswith('력') for line in lines))
 def test_spoken_year_duration_stays_one_numeric_caption_token(self):
  from worker.news_caption_numbers import screen_text
  self.assertEqual(screen_text('이후 일 년여의 평가를 거쳤습니다.'),'이후 1년여의 평가를 거쳤습니다.')
  self.assertEqual(screen_text('이천이십육년 십이월 이십이일'),'2026년 12월 22일')
 def test_repair_uses_only_the_bound_failed_cut_pixels(self):
  from worker.news_auto_visual import repair_images
  import tempfile,json
  from pathlib import Path
  with tempfile.TemporaryDirectory() as temp:
   q=Path(temp)/'qa/output';q.mkdir(parents=True);binding='1234567890abcdef00';folder=q/binding[:16];folder.mkdir();(folder/'scene-2-cut-3.jpg').write_bytes(b'actual reviewed pixels');(folder/'scene-2-cut-4.jpg').write_bytes(b'other cut')
   feedback={'sample_manifest_hash':'pixels','audio_sha256':'voice','bad_shots':[{'scene':2,'shot':3}]};(q/'review-fixture.json').write_text(json.dumps({'binding':binding,'review':feedback}),encoding='utf-8')
   self.assertEqual(repair_images(temp,feedback),[str((folder/'scene-2-cut-3.jpg').resolve())]);self.assertEqual(repair_images(temp,feedback,True),[str((folder/'scene-2-cut-3.jpg').resolve()),str((folder/'scene-2-cut-4.jpg').resolve())]);self.assertEqual(repair_images(temp,{**feedback,'audio_sha256':'changed'},True),[])
 def test_actual_reselection_history_blocks_returning_to_an_earlier_failed_view(self):
  from worker.news_auto_visual import rejected_choices,validate_reselection
  from worker.political_news_plan import fingerprint
  import tempfile,json
  from pathlib import Path
  class Job:row={'id':'fixture','sources':[{'id':'source','text':'frozen'}]}
  p={'scenes':[{'text':'fixed narration'}],'media_catalog':[{'id':'ship','sha256':'actual bytes'}],'visual_edit':[{'scene':1,'shots':[{'asset_id':'ship','start':0,'weight':1,'visible_subject':'ship'}]}],'_repair_scope':[{'scene':1,'shot':1}]};v={'audio_sha256':'voice','timeline':[{'start':0}]};manifest=[{'sample_sha256':'actual failed pixels'}]
  with tempfile.TemporaryDirectory() as temp:
   h=Path(temp);q=h/'qa/output';q.mkdir(parents=True);requests=h/'review_requests';requests.mkdir();context={'sources':Job.row['sources'],'timeline':v['timeline'],'actual_duration':5,'plan':p,'frame_manifest':manifest};request=requests/'news-auto-visual-fixture.video_toon_foreign_news_final_review_0.hash.input.json';request.write_text(json.dumps(context),encoding='utf-8');report={'method':'actual_selected_frames/v1','audio_sha256':'voice','usable':False,'sample_manifest_hash':fingerprint(manifest),'bad_shots':[{'scene':1,'shot':1,'reason':'Repeated camera view','repair_kind':'reselect'}]};(q/'review-fixture.json').write_text(json.dumps({'review':report}),encoding='utf-8');blocked=rejected_choices(Job(),p,v,5,h)
   self.assertEqual(len(blocked),1)
   with self.assertRaises(SourceError):validate_reselection(p,blocked)
   cosmetic=copy.deepcopy(p);cosmetic['visual_edit'][0]['shots'][0].update(visible_subject='new label',weight=.5)
   with self.assertRaises(SourceError):validate_reselection(cosmetic,blocked)
   changed=copy.deepcopy(p);changed['visual_edit'][0]['shots'][0]['start']=8;validate_reselection(changed,blocked)
   self.assertEqual(rejected_choices(Job(),p,{**v,'audio_sha256':'other recording'},5,h),[])
   context['frame_manifest']=[{'sample_sha256':'unrelated pixels'}];request.write_text(json.dumps(context),encoding='utf-8');self.assertEqual(rejected_choices(Job(),p,v,5,h),[])
 def test_panel_only_failures_do_not_ban_a_valid_background_source(self):
  from worker.news_auto_visual import rejected_choices
  from worker.political_news_plan import fingerprint
  import tempfile,json
  from pathlib import Path
  class Job:row={'id':'fixture','sources':[]}
  p={'scenes':[{'text':'fixed'}],'media_catalog':[],'visual_edit':[{'scene':1,'shots':[{'asset_id':'ship','start':0}]}]};v={'audio_sha256':'voice','timeline':[{'start':0}]};manifest=[{'sample_sha256':'panel pixels'}]
  with tempfile.TemporaryDirectory() as temp:
   h=Path(temp);q=h/'qa/selected';q.mkdir(parents=True);requests=h/'review_requests';requests.mkdir();(requests/'news-auto-visual-fixture.video_toon_foreign_news_selected_review_0.hash.input.json').write_text(json.dumps({'sources':[],'timeline':v['timeline'],'actual_duration':5,'plan':p,'frame_manifest':manifest}),encoding='utf-8');(q/'review-fixture.json').write_text(json.dumps({'review':{'method':'actual_selected_frames/v1','audio_sha256':'voice','usable':False,'sample_manifest_hash':fingerprint(manifest),'bad_shots':[{'scene':1,'shot':1,'reason':'반복된 패널의 숫자만 바꾸세요','repair_kind':'overlay'}]}}),encoding='utf-8');self.assertEqual(rejected_choices(Job(),p,v,5,h),[])
if __name__=='__main__':unittest.main()

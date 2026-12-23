import copy,json,subprocess,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from worker.foreign_shorts_source import SourceError,digest
from worker.foreign_shorts_worker import ffmpeg_path
from worker.news_auto_research import collect
from worker.news_auto_sound import mix
from worker.news_auto_visual import select_reviewed

class NewsAutomationTests(unittest.TestCase):
 def graphic_fixture(self):
  body='함정은 해군에 인도됐으며 앞으로 추가 능력을 갖출 계획입니다.'
  return [{'id':'source','text':body}],{'kind':'process','title':'현재와 향후','unit':'','rows':[{'label':'현재','value':'함정 인도','source_id':'source','quote':body},{'label':'향후','value':'추가 능력 확보 계획','source_id':'source','quote':body}],'note':'공개된 단계 구분'}
 def test_extra_graphic_candidates_preserve_narration_and_reuse_only_evidence_bound_reviews(self):
  from worker.news_auto_graphics import complete
  sources,spec=self.graphic_fixture()
  class Job:
   row={'id':'fixture','settings_hash':'settings'}
   def check(self):pass
  class Runner:
   calls=0
   def _stage(self,job,name,context,task):
    self.calls+=1
    if 'candidate_review' in name:return {'supported':True,'issues':[],'quality_notes':[]}
    return {'scenes':[{'scene':1,'text':'무단 변경 시도','infographic':spec}]}
  original={'scenes':[{'text':'확정된 보도 문장','citations':['original']}],'quality_notes':[]};runner=Runner()
  with tempfile.TemporaryDirectory() as temp:
   result=complete(Job(),original,sources,Path(temp),runner);self.assertEqual(result['scenes'][0]['text'],original['scenes'][0]['text']);self.assertEqual(result['scenes'][0]['citations'],['original']);self.assertNotIn('infographic',original['scenes'][0]);self.assertEqual(result['scenes'][0]['infographic'],spec)
   self.assertEqual(complete(Job(),original,sources,Path(temp),runner),result);self.assertEqual(runner.calls,2)
 def test_optional_graphic_cannot_reuse_an_approval_after_source_body_changes(self):
  from worker.news_auto_graphics import complete
  sources,spec=self.graphic_fixture()
  class Job:
   row={'id':'fixture','settings_hash':'settings'}
   def check(self):pass
  class Runner:
   def _stage(self,job,name,context,task):return {'supported':True,'issues':[],'quality_notes':[]} if 'candidate_review' in name else {'scenes':[{'scene':1,'infographic':spec}]}
  with tempfile.TemporaryDirectory() as temp:
   plan={'scenes':[{'text':'원래 문장'}]};complete(Job(),plan,sources,Path(temp),Runner())
   with self.assertRaises(SourceError):complete(Job(),plan,[{'id':'source','text':'원문 내용이 달라져 기존 인용문이 없습니다.'}],Path(temp),Runner())
 def test_targeted_text_repair_cannot_rewrite_unflagged_supported_scenes(self):
  from worker.news_longform_plan import scoped_repair
  before={'title':'유지','scenes':[{'text':'원문 1'},{'text':'원문 2'},{'text':'원문 3'}],'quality_notes':[]};proposal={'title':'바꾸지 못함','scenes':[{'text':'고친 문장 1'},{'text':'관계없는 새 주장'},{'text':'고친 문장 3'}],'quality_notes':['고친 기록']}
  result=scoped_repair(before,proposal,'장면 1의 문체, 3번 장면 인용을 고치세요.')
  self.assertEqual(result['title'],before['title']);self.assertEqual(result['scenes'],[proposal['scenes'][0],before['scenes'][1],proposal['scenes'][2]]);self.assertEqual(before['scenes'][1]['text'],'원문 2')
 def test_failed_draft_recovery_requires_this_jobs_exact_sources_and_visual_context(self):
  from worker.news_longform_plan import recover_failed_draft
  class Job:
   row={'id':'fixture','settings':{'automation':'news_auto_v1'}}
   media_subject_brief={'subject':'verified current image'}
   media_planning_gap={'error':'need conclusion coverage'}
  job=Job();sources=[{'id':'source','text':'actual body'}]
  with tempfile.TemporaryDirectory() as temp:
   folder=Path(temp)/'review_requests';folder.mkdir();request=folder/'news-longform-fixture.video_toon_foreign_news_longform_review_3.hash.input.json';response=folder/'news-longform-fixture.video_toon_foreign_news_longform_review_3.hash.attempt-1.response.json'
   context={'settings':job.row['settings'],'sources':sources,'actual_media_subject_brief':job.media_subject_brief,'visual_selection_gap':job.media_planning_gap,'proposed_plan':{'scenes':[{'text':'unapproved draft'}]}}
   request.write_text(json.dumps(context),encoding='utf-8');response.write_text(json.dumps({'supported':False,'narration_style_ok':True,'issues':['장면 1 인용 보정']}),encoding='utf-8')
   recovered=recover_failed_draft(job,sources,Path(temp));self.assertFalse(recovered['approved']);self.assertEqual(recovered['plan'],context['proposed_plan']);self.assertIsNone(recover_failed_draft(job,[{'id':'source','text':'changed body'}],Path(temp)))
   job.media_planning_gap={'error':'different coverage'};self.assertIsNone(recover_failed_draft(job,sources,Path(temp)))
 def timing_fixture(self):
  text='함정과 실제 자료를 비교합니다.'
  def asset(key,kind='video',**kw):return {'id':key,'kind':kind,'sha256':key,'source_id':'s','credit':'fixture','license':'fixture','duration':20,'sampled_windows':[{'start':0,'end':20}],**kw}
  catalog=[asset('ceremony',coverage='ceremony'),asset('chart',authorship='source_bound_infographic/v1',chart_scene=1,chart_spec={'kind':'dimensions'},sampled_windows=[{'start':0,'end':10.3}]),asset('sea',coverage='underway',sampled_windows=[{'start':0,'end':4}]),asset('photo',kind='image')]
  def shot(key,weight,relation='comparison_subject'):return {'asset_id':key,'start':0,'weight':weight,'relation':relation,'narration_anchor':'실제 자료를 비교합니다','visible_subject':'실제 함정','composition':key,'reason':'검토한 구도'}
  return {'scenes':[{'text':text},{'text':text}],'media_catalog':catalog,'visual_edit':[{'scene':1,'shots':[shot('ceremony',2,'same_subject_archive'),shot('chart',1,'data_explanation')]},{'scene':2,'shots':[shot('sea',2),shot('photo',1)]}]}
 def test_integer_timing_fits_selected_windows_and_global_ratios_without_selecting_new_content(self):
  from worker.news_edit_timing import fit
  from worker.news_media_render import shot_schedule
  plan=self.timing_fixture();original=copy.deepcopy(plan)
  for total in (20,22):
   timeline=[{'start':0},{'start':total/2}];fixed=fit(plan,timeline,total);items,_=shot_schedule(fixed,timeline,total,subject_mode=True,explainer_mode=True)
   self.assertEqual(sum(s['frames'] for _,_,s,_,_ in items),round(total*30));self.assertLessEqual(items[0][2]['duration'],total*.1);self.assertLessEqual(items[2][2]['duration'],3.7)
   self.assertEqual(fixed['scenes'],original['scenes']);self.assertEqual(fixed['media_catalog'],original['media_catalog'])
   for before,after in zip([s for e in original['visual_edit'] for s in e['shots']],[s for e in fixed['visual_edit'] for s in e['shots']]):self.assertEqual({k:v for k,v in before.items() if k!='weight'},{k:v for k,v in after.items() if k!='weight'})
  self.assertEqual(plan,original)
 def test_timing_solver_does_not_bypass_duplicate_sources_or_impossible_coverage(self):
  from worker.news_edit_timing import fit
  plan=self.timing_fixture();plan['visual_edit'][1]['shots'][1]['asset_id']='sea'
  with self.assertRaisesRegex(SourceError,'중복'):fit(plan,[{'start':0},{'start':10}],20)
  plan=self.timing_fixture();plan['media_catalog'][1]['sampled_windows'][0]['end']=2.5
  with self.assertRaises(SourceError):fit(plan,[{'start':0},{'start':10}],20)
 def test_unregistered_visual_gap_invalidates_a_previously_valid_cached_script(self):
  from worker.news_longform_plan import prepare_plan
  from worker.political_news_plan import fingerprint
  class Job:
   row={'id':'fixture','settings':{'automation':'news_auto_v1','language':'ko','target_seconds':120,'voice_id':'aiUUgjHa4mpHf6UenZuf','edit_profile':'explainer_news_v1'},'settings_hash':'settings'}
   media_subject_brief={'subject':'same verified media'}
   media_planning_gap={'error':'No truthful footage for conclusion','quality_notes':['Use a sourced conclusion diagram']}
   def check(self):pass
  class Runner:
   def _stage(self,job,name,context,task):
    self.context=context;raise SourceError('new draft requested')
  job=Job();runner=Runner();sources=[{'id':'source'}]
  with tempfile.TemporaryDirectory() as temp:
   home=Path(temp);(home/'news-plan.json').write_text(json.dumps({'source_hash':fingerprint(sources),'settings_hash':'settings','subject_hash':fingerprint(job.media_subject_brief),'plan':{'title':'old valid but unillustratable draft'}}),encoding='utf-8')
   with self.assertRaisesRegex(SourceError,'new draft requested'):prepare_plan(job,sources,home,runner)
   self.assertEqual(runner.context['visual_selection_gap'],job.media_planning_gap);self.assertTrue(list(home.glob('news-plan-history-*.json')))
   job.try_existing_narration=True
   with patch('worker.news_longform_plan.validate_plan',return_value={'title':'validated existing text'}) as validate:
    self.assertEqual(prepare_plan(job,sources,home,runner),{'title':'validated existing text'});validate.assert_called_once()
   with self.assertRaisesRegex(SourceError,'new draft requested'):prepare_plan(job,sources,home,runner)
   with self.assertRaisesRegex(SourceError,'자료·설정'):prepare_plan(job,[{'id':'changed-source'}],home,runner)
 def test_visual_enum_adapter_preserves_all_story_facts_and_citations(self):
  from worker.news_longform_plan import normalize_visual_types
  p={'scenes':[{'text':'확정 문장','citations':[{'source_id':'s','quote':'동일한 실제 인용문을 보존합니다.'}],'graphic':'process','infographic':{'kind':'compare','unit':'m','rows':[{'label':'길이','value':170},{'label':'폭','value':21}]}}]};original=copy.deepcopy(p);normalize_visual_types(p)
  self.assertEqual(p['scenes'][0]['graphic'],'timeline');self.assertEqual(p['scenes'][0]['infographic']['kind'],'dimensions');self.assertEqual(p['scenes'][0]['text'],original['scenes'][0]['text']);self.assertEqual(p['scenes'][0]['citations'],original['scenes'][0]['citations']);self.assertEqual(p['scenes'][0]['infographic']['rows'],original['scenes'][0]['infographic']['rows'])
 def test_chart_budget_rejects_two_short_charts_before_recording_a_two_minute_story(self):
  from worker.news_longform_plan import validate_plan
  settings={'language':'ko','voice_id':'aiUUgjHa4mpHf6UenZuf','target_seconds':120,'automation':'news_auto_v1','edit_profile':'explainer_news_v1'};p={'scenes':[{'chapter':i,'text':'검증용 문장입니다. '*15,**({'infographic':{'kind':'process'}} if i<2 else {})} for i in range(6)]}
  with patch('worker.news_longform_plan.validate_news_plan'),patch('worker.news_infographics.validate_analysis'):
   with self.assertRaisesRegex(SourceError,'최소 3개'):validate_plan(p,[],settings)
   p['scenes'][2]['infographic']={'kind':'dimensions'};validate_plan(p,[],settings)
 def test_media_gap_searches_alternatives_before_writing_an_unillustratable_script(self):
  from worker.news_media_sources import collect_automatic_media
  class Job:
   row={'id':'fixture','settings':{'target_seconds':120,'automation':'news_auto_v1'}}
   def check(self):pass
  class Runner:
   def _stage(self,job,name,context,task):
    if name.endswith('media_queries'):return {'queries':['baseline vessel']}
    self.context=context;return {'media_urls':['http://127.0.0.1/private','https://www.dvidshub.net/video/1234']}
  ceremony=[{'id':'c','kind':'video','file':'fixture','coverage':'ceremony'}];footage=[{'id':'v','kind':'video','file':'fixture','coverage':'underway'}];runner=Runner()
  with tempfile.TemporaryDirectory() as temp,patch('worker.news_media_sources.collect_media',side_effect=[ceremony,footage]) as collect_media:
   result=collect_automatic_media(Job(),[{'title':'가상 뉴스','url':'https://news.example.org/article','text':'실제 기사 본문','research_media_urls':[]}],Path(temp),runner,lambda args:(b'',b'Duration: 00:02:00.00'))
   self.assertEqual(result,footage);self.assertEqual(collect_media.call_count,2);self.assertTrue(runner.context['media_only']);extra=json.loads((Path(temp)/'media/media-extra.json').read_text(encoding='utf-8'));self.assertEqual(extra['references'],['https://www.dvidshub.net/video/1234'])
 def test_checked_feet_to_meter_conversion_never_invents_a_comparison_value(self):
  from worker.news_infographics import validate_spec
  sources=[{'id':'s','text':'The destroyer measures 509.5 feet in length and is a published comparison.'}];row={'label':'길이','value':155.3,'source_id':'s','quote':sources[0]['text'],'calculation':{'conversion':'ft_to_m','input':509.5,'digits':1}};spec={'kind':'lengths','title':'선체 길이','unit':'m','rows':[row,copy.deepcopy(row)],'note':'feet를 m로 환산'};validate_spec(spec,sources)
  bad=copy.deepcopy(spec);bad['rows'][0]['value']=170
  with self.assertRaises(SourceError):validate_spec(bad,sources)
  bad=copy.deepcopy(spec);bad['rows'][0]['calculation']['input']=600
  with self.assertRaises(SourceError):validate_spec(bad,sources)
 def test_semantic_edit_gap_forces_new_research_even_when_raw_duration_is_sufficient(self):
  from worker.news_media_sources import collect_automatic_media
  class Job:
   row={'id':'fixture','settings':{'target_seconds':120,'automation':'news_auto_v1'}}
   def check(self):pass
  class Runner:
   def _stage(self,job,name,context,task):
    if name.endswith('media_queries'):return {'queries':['exact comparison vessel']}
    self.context=context;return {'media_urls':['https://www.dvidshub.net/image/8497736/exact-subject']}
  asset={'id':'v','kind':'video','file':'fixture','coverage':'underway'};gap={'error':'Scene 7 has no relevant subject','quality_notes':['Need exact comparison ship']};runner=Runner()
  with tempfile.TemporaryDirectory() as temp,patch('worker.news_media_sources.collect_media',return_value=[asset]) as reader:
   result=collect_automatic_media(Job(),[{'title':'기사','url':'https://news.example.org/a','text':'본문'}],Path(temp),runner,lambda args:(b'',b'Duration: 00:03:00.00'),feedback=gap)
   self.assertEqual(result,[asset]);self.assertEqual(reader.call_count,2);self.assertEqual(runner.context['visual_selection_gap'],gap);self.assertEqual(runner.context['missing_nonceremony_seconds'],0)
 def test_public_photo_requires_employee_credit_item_badge_and_matching_cdn_id(self):
  from worker.news_dvids import candidates
  html='<h1>Actual vessel comparison</h1><h4 class="public-domain">PUBLIC DOMAIN</h4><meta property="og:image" content="https://d1ldvf68ux039x.cloudfront.net/thumbs/photos/2406/8497736/1000w_q95.jpg"><p>(U.S. Navy photo by Mass Communication Specialist Example Person) Date Taken: 06.15.2024</p>'
  url='https://www.dvidshub.net/image/8497736/example';found=candidates(html,url,'source');self.assertEqual(found[0]['kind'],'image');self.assertEqual(found[0]['date'],'2024-06-15')
  self.assertFalse(candidates(html.replace('Navy photo by','Navy courtesy of'),url,'source'));self.assertFalse(candidates(html.replace('2406/8497736','2406/1111111'),url,'source'));self.assertFalse(candidates(html.replace('PUBLIC DOMAIN','COPYRIGHT'),url,'source'))
  self.assertTrue(candidates('<h4 class="public-domain">Video Analytics</h4>'+html,url,'source'))
 def test_research_fetches_context_and_retries_a_concrete_gap_without_promoting_search_claims(self):
  class Runner:
   stage_output_dir=None
   def __init__(self):self.calls=[]
   def _stage(self,job,name,context,task):
    self.calls.append((name,copy.deepcopy(context)))
    if name=='00_news_explainer_research':return {'article_urls':['https://second.example.org/a','https://third.example.org/a'],'media_urls':['https://www.dvidshub.net/video/1014076'],'quality_notes':['Unsupported search claim 9999 percent']}
    if name.endswith('_0'):return {'usable':False,'missing':['Need baseline number'],'retain_source_ids':[]}
    return {'usable':True,'comparisons':[{'basis':'baseline'},{'basis':'external'}]}
  def fetch(url):
   raw=('<h1>테스트 원문</h1><article>'+('서로 비교하는 실제 원문 데이터와 조건을 보관합니다. '*20)+'</article>').encode()
   return {'html':raw.decode(),'raw':raw,'source':{'final_url':url,'fetched_at':'2026-12-23T00:00:00Z','sha256':'a'*64}}
  with tempfile.TemporaryDirectory() as temp,patch('worker.news_article_sources.fetch_product_page',side_effect=fetch) as read:
   runner=Runner();settings={'automation':'news_auto_v1','source_urls':['https://first.example.org/a'],'as_of':'2026-12-23'};result=collect(settings,Path(temp),runner,lambda:None)
   self.assertEqual(len(result['sources']),3);self.assertEqual(read.call_count,3);self.assertTrue(any(c[1].get('missing_context')==['Need baseline number'] for c in runner.calls));self.assertNotIn('9999',json.dumps(result));collect(settings,Path(temp),runner,lambda:None);self.assertEqual(read.call_count,3)
 def test_selected_review_repairs_bad_pixels_on_the_same_voice_and_saves_a_version(self):
  class Job:
   row={'id':'fixture','sources':[]}
   def check(self):pass
   def bridge(self,path,action,**kwargs):
    self.saved=kwargs;return {'revision':2,'edit_hash':'x'}
  voice={'audio_sha256':'a'*64,'timeline':[]};initial={'visual_edit':['bad']};fixed={'visual_edit':['good']};job=Job()
  with tempfile.TemporaryDirectory() as temp,patch('worker.news_edit_timing.fit',side_effect=lambda p,*args:p),patch('worker.news_auto_visual.review',side_effect=[{'usable':False,'bad_shots':[{'scene':1,'shot':1,'reason':'empty shore'}]},{'usable':True}]) as inspect,patch('worker.news_auto_visual.repair',return_value=fixed) as repair:
   (Path(temp)/'qa').mkdir();result,version=select_reviewed(job,initial,voice,120,Path(temp),None,None)
   self.assertEqual(result,fixed);self.assertEqual(inspect.call_count,2);self.assertEqual(repair.call_args.args[2],voice);self.assertEqual(job.saved['edit'],['good']);self.assertEqual(version['revision'],2)
 def test_real_mix_preserves_video_uses_source_hashes_and_decodes_the_uploaded_candidate(self):
  with tempfile.TemporaryDirectory() as temp:
   home=Path(temp);(home/'sound').mkdir();ff=ffmpeg_path()
   def run(args,**kwargs):
    p=subprocess.run([ff,'-hide_banner',*map(str,args)],capture_output=True,check=True);return p.stdout,p.stderr
   video=home/'base.mp4';voice=home/'voice.wav';music=home/'music.wav'
   run(['-y','-v','error','-f','lavfi','-i','color=c=navy:s=320x180:r=30:d=3','-c:v','libx264','-threads','1','-pix_fmt','yuv420p',video])
   for file,freq in [(voice,330),(music,120)]:run(['-y','-v','error','-f','lavfi','-i',f'sine=frequency={freq}:sample_rate=48000:duration=3','-ac','2',file])
   receipt={'file':str(video),'duration':3,'audio_sha256':digest(voice),'quality_notes':[]};sound={'asset_id':'bgm','audio_sha256':digest(music)}
   output=mix(receipt,{'audio_sha256':digest(voice)},voice,sound,music,home,run)
   self.assertTrue(output['sound_mix']['video_stream_preserved']);self.assertGreater(output['sound_mix']['reference_correlation'],.97);self.assertEqual(output['sha256'],digest(output['file']));self.assertTrue(Path(output['file']).is_file())
   with self.assertRaises(SourceError):mix(receipt,{'audio_sha256':digest(voice)},voice,{**sound,'audio_sha256':'0'*64},music,home,run)

if __name__=='__main__':unittest.main()

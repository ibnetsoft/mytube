import copy,unittest
import tempfile
from pathlib import Path
from unittest.mock import patch
from worker.news_caption_numbers import screen_text,reading_text
from worker.news_infographics import validate_spec
from worker.news_media_render import shot_schedule
from worker.news_dvids import candidates
from worker.foreign_shorts_source import SourceError

class NewsExplainerTests(unittest.TestCase):
 def test_recut_json_roundtrip_keeps_numeric_evidence_and_rejects_actual_changes(self):
  from worker.news_longform_worker import same_json_evidence
  self.assertTrue(same_json_evidence({'shots':[{'weight':1.0,'start':10.1}],'text':'확정 대본'},{'text':'확정 대본','shots':[{'weight':1,'start':10.1}]}))
  self.assertFalse(same_json_evidence({'weight':1},{'weight':True}))
  self.assertFalse(same_json_evidence({'start':10.1},{'start':10.2}))
  self.assertFalse(same_json_evidence({'text':'확정 대본'},{'text':'수정 대본'}))
 def test_discovery_candidates_are_fetched_and_notes_are_not_factual_evidence(self):
  from worker.news_article_sources import collect_articles
  class Runner:
   def _stage(self,*args):return {'article_urls':['https://context.example.org/report','http://127.0.0.1/secret'],'media_urls':['https://www.dvidshub.net/video/1014076'],'quality_notes':['Unverified claim: performance 999 percent']}
  def fetch(url):
   title='주요 기사' if 'main.example' in url else '검증한 비교 기사';body='공개된 비교 근거와 실제 수치, 조건, 기준 날짜를 확인합니다. '*15;html=f'<h1>{title}</h1><article>{body}</article>'
   return {'html':html,'raw':html.encode(),'source':{'final_url':url,'fetched_at':'2026-12-23T00:00:00Z','sha256':'a'*64}}
  with tempfile.TemporaryDirectory() as temp,patch('worker.news_article_sources.fetch_product_page',side_effect=fetch):
   settings={'edit_profile':'explainer_news_v1','source_urls':['https://main.example.org/report'],'as_of':'2026-12-23'};p=collect_articles(settings,Path(temp),Runner())
   self.assertEqual(len(p['sources']),2);self.assertEqual(settings['source_urls'],['https://main.example.org/report']);self.assertTrue(p['sources'][1]['text']);self.assertFalse(any('999' in n for n in p['quality_notes']));self.assertIn('999',(Path(temp)/'research-discovery.json').read_text(encoding='utf-8'))
 def test_dates_change_only_display_and_keep_pronunciation(self):
  speech='이천이십육년 십이월 이십이일에 인도됐습니다. 십이월 이십이일, 이천이십오년 구월 십칠일.'
  self.assertEqual(screen_text(speech),'2026년 12월 22일에 인도됐습니다. 12월 22일, 2025년 9월 17일.')
  self.assertIn('이천이십육년',speech)
  self.assertEqual(screen_text('일일이 살핍니다. 다음 날입니다.'),'일일이 살핍니다. 다음 날입니다.')
  self.assertEqual(screen_text('공개 보도, 세대 변화, 일명 이기종 체계.'),'공개 보도, 세대 변화, 일명 이기종 체계.')
  self.assertEqual(screen_text('백스물여덟 개, 여든여덟 셀, 백일흔 미터. 공오오형.'),'128개, 88셀, 170m. 055형.')
  self.assertEqual(screen_text('정조대왕급은 백일흔 미터입니다. 중국 공오오형 백열두 셀입니다.'),'정조대왕급은 170m입니다. 중국 055형 112셀입니다.')
  self.assertEqual(reading_text('백일흔 미터입니다. 백열두 셀입니다.'),'백칠십 미터입니다. 백십이 셀입니다.')
  source='백예순여섯 미터, 백일흔 미터, 백열두 셀.';spoken=reading_text(source)
  self.assertEqual(spoken,'백육십육 미터, 백칠십 미터, 백십이 셀.');self.assertEqual(screen_text(source),screen_text(spoken))
  self.assertEqual(screen_text('이천이십오년 이월 삼십일'),'2025년 이월 삼십일')
  self.assertEqual(screen_text('이천이십오년 구월 진수, 이천이십삼년 유월 인도. 시월 삼십일일.'),'2025년 9월 진수, 2023년 6월 인도. 10월 31일.')
  self.assertEqual(screen_text('유월절, 세월, 일월오봉도, 십삼월.'),'유월절, 세월, 일월오봉도, 십삼월.')
 def test_graph_rejects_unpublished_value_and_fabricated_quote(self):
  sources=[{'id':'a','text':'기존 함정의 길이는 166m, 새 함정의 길이는 170m다.'}]
  quote=sources[0]['text'];spec={'kind':'lengths','title':'길이 비교','unit':'m','rows':[{'label':'기존','value':166,'source_id':'a','quote':quote},{'label':'신형','value':170,'source_id':'a','quote':quote}]}
  validate_spec(spec,sources);bad=copy.deepcopy(spec);bad['rows'][1]['value']=180
  with self.assertRaises(SourceError):validate_spec(bad,sources)
  bad=copy.deepcopy(spec);bad['rows'][1]['quote']='길이 180m라는 존재하지 않는 공식 발표문입니다.'
  with self.assertRaises(SourceError):validate_spec(bad,sources)
 def test_public_domain_badge_and_employee_credit_are_both_required(self):
  html='<h1>ROKS destroyer departs</h1><h4 class="public-domain">PUBLIC DOMAIN</h4><p>Video by Vance Hand Commander U.S. Navy video by Vance Hand Date Taken: 07.08.2026</p><source src="https://d34w7g4gy10iej.cloudfront.net/video/2607/DOD_111829596/DOD_111829596.mp4">'
  found=candidates(html,'https://www.dvidshub.net/video/1014076','source');self.assertEqual(found[0]['date'],'2026-07-08')
  self.assertFalse(candidates(html.replace('PUBLIC DOMAIN','PRIVATE COPYRIGHT'),'https://www.dvidshub.net/video/1014076','source'))
  self.assertFalse(candidates(html.replace('U.S. Navy video by','private production by'),'https://www.dvidshub.net/video/1014076','source'))
  self.assertFalse(candidates(html.replace('d34w7g4gy10iej.cloudfront.net','evil.example.com'),'https://www.dvidshub.net/video/1014076','source'))
 def test_mixed_clock_rejects_all_video_wrong_chart_and_ceremony_reel(self):
  assets=[{'id':'sea','kind':'video','sha256':'sea','duration':40,'coverage':'underway','sampled_windows':[{'start':0,'end':12},{'start':20,'end':32}]}]
  for i in range(2):assets.append({'id':'g'+str(i),'kind':'video','sha256':'g'+str(i),'duration':15,'authorship':'source_bound_infographic/v1','chart_scene':i+1,'chart_spec':{'kind':'bars'},'sampled_windows':[{'start':0,'end':15}]})
  for a in assets:a.update(source_id='source',license='fixture',credit='fixture')
  def shot(asset,start,weight,relation):return {'asset_id':asset,'start':start,'weight':weight,'relation':relation,'narration_anchor':'함정 비교','visible_subject':'자료에 있는 실제 대상','composition':asset+str(start)}
  plan={'scenes':[{'text':'함정 비교를 통해 무엇이 바뀌었는지 봅니다.'}]*2,'media_catalog':assets,'visual_edit':[{'scene':i+1,'shots':[shot('sea',i*20,1.2,'comparison_subject'),shot('g'+str(i),0,.8,'data_explanation')]} for i in range(2)]}
  schedule,_=shot_schedule(plan,[{'start':0},{'start':10}],20,subject_mode=True,explainer_mode=True);self.assertEqual(len(schedule),4)
  bad=copy.deepcopy(plan);bad['visual_edit'][1]['shots'][1]['asset_id']='g0'
  with self.assertRaises(SourceError):shot_schedule(bad,[{'start':0},{'start':10}],20,subject_mode=True,explainer_mode=True)
  bad=copy.deepcopy(plan);bad['media_catalog'][0]['coverage']='ceremony'
  with self.assertRaises(SourceError):shot_schedule(bad,[{'start':0},{'start':10}],20,subject_mode=True,explainer_mode=True)
  bad=copy.deepcopy(plan)
  for s in bad['visual_edit']:s['shots'][0]['weight']=2;s['shots'][1]['weight']=.5
  with self.assertRaises(SourceError):shot_schedule(bad,[{'start':0},{'start':10}],20,subject_mode=True,explainer_mode=True)

if __name__=='__main__':unittest.main()

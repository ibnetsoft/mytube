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
if __name__=='__main__':unittest.main()

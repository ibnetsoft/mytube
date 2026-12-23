import json,re,subprocess,tempfile,unittest
from pathlib import Path
from worker.foreign_shorts_worker import ffmpeg_path
from worker.foreign_shorts_source import SourceError,digest
from worker.news_media_sources import nasa_candidates,collect_media
from worker.news_media_render import render,captions,shot_schedule
from worker.news_public_archive import archive_candidates

class NewsMediaTests(unittest.TestCase):
 def test_subject_edit_accepts_distinct_views_from_one_source_and_rejects_context(self):
  asset={'id':'ship','sha256':'same-source','kind':'video','duration':30,'source_id':'news','license':'fixture','credit':'fixture','sampled_windows':[{'start':0,'end':7},{'start':10,'end':17}]}
  def shot(start,composition):return {'asset_id':'ship','start':start,'relation':'same_subject_archive','narration_anchor':'다산정약용함','visible_subject':'함번과 실제 선체','composition':composition}
  plan={'scenes':[{'text':'다산정약용함의 진수식 자료를 확인합니다.'}],'media_catalog':[asset],'visual_edit':[{'scene':1,'shots':[shot(0,'선수 전경'),shot(10,'함번 근접')]}]}
  shots,_=shot_schedule(plan,[{'start':0}],12,subject_mode=True)
  self.assertEqual(len(shots),2);self.assertTrue(all(s[2]['relation']=='same_subject_archive' for s in shots))
  plan['visual_edit'][0]['shots'][1]['relation']='generic_context'
  with self.assertRaises(SourceError):shot_schedule(plan,[{'start':0}],12,subject_mode=True)
  plan['visual_edit'][0]['shots'][1]['relation']='same_subject_archive';plan['visual_edit'][0]['shots'][1]['narration_anchor']='서울 도시 전경'
  with self.assertRaises(SourceError):shot_schedule(plan,[{'start':0}],12,subject_mode=True)
 def test_korean_archive_requires_item_level_type_one_and_public_preview(self):
  html='<h3>국회 외관</h3><dd class="view-spec-kogl"><a href="https://www.kogl.or.kr/info/licenseType1.do">공공누리 1</a></dd><script>vodUrl_m: encodeURI("https://cdnplay.g.ktv.go.kr/Lowres/a/playlist.m3u8")</script>촬영일자 2026-07-13'
  item=archive_candidates(html,'https://nanuri.ktv.go.kr/content/detail.do?cntntsId=1','article')[0]
  self.assertEqual(item['license'],'KOGL-1');self.assertEqual(item['date'],'2026-07-13')
  self.assertFalse(archive_candidates(html.replace('licenseType1','licenseType4'),'https://nanuri.ktv.go.kr/content/detail.do?cntntsId=1','article'))
  self.assertFalse(archive_candidates(html,'https://other.example.org/item','article'))
 def test_smooth_schedule_rejects_cross_scene_repeats_overlap_and_photo_reuse(self):
  a=[{'id':'a','sha256':'a','kind':'video','duration':50},{'id':'b','sha256':'b','kind':'image','duration':None}]
  plan={'scenes':[{},{}],'media_catalog':a,'visual_edit':[{'scene':1,'shots':[{'asset_id':'a','start':0},{'asset_id':'b','start':0}]},{'scene':2,'shots':[{'asset_id':'a','start':15}]}]}
  for item in a:item.update(source_id='fixture',license='fixture',credit='fixture')
  timeline=[{'start':0},{'start':10}];schedule,visuals=shot_schedule(plan,timeline,20)
  self.assertEqual(sum(s[2]['frames'] for s in schedule),600);self.assertEqual(schedule[-1][2]['transition_handle'],0)
  a[0]['sampled_windows']=[{'start':0,'end':7},{'start':15,'end':25.5}]
  shot_schedule(plan,timeline,20)
  a[0]['sampled_windows'][1]['end']=20
  with self.assertRaises(SourceError):shot_schedule(plan,timeline,20)
  del a[0]['sampled_windows']
  plan['visual_edit'][1]['shots'][0]['start']=4
  with self.assertRaises(SourceError):shot_schedule(plan,timeline,20)
  plan['visual_edit'][1]['shots'][0]={'asset_id':'b','start':0}
  with self.assertRaises(SourceError):shot_schedule(plan,timeline,20)
 def test_item_credits_and_1080_source_are_required_not_site_logo_or_music(self):
  html='<article><div class="hds-module"><video title="filament"><source src="https://assets.science.nasa.gov/a4k.mp4"></video><a href="https://assets.science.nasa.gov/a1080.mp4">1080</a><p>Science visualization. Credit: NASA/Scientific Visualization Studio</p></div></article>'
  a=nasa_candidates(html,'https://science.nasa.gov/a/','source')
  self.assertEqual(a[0]['url'],'https://assets.science.nasa.gov/a1080.mp4')
  self.assertEqual(a[0]['credit'],'NASA/Scientific Visualization Studio')
  self.assertFalse(nasa_candidates(html,'https://news.example.org/a/','source'))
  self.assertFalse(nasa_candidates(html.replace('Science visualization.','Music credit: another publisher.'),'https://science.nasa.gov/a/','source'))
 def test_no_licensed_media_does_not_silently_make_slides(self):
  with tempfile.TemporaryDirectory() as folder:
   with self.assertRaisesRegex(SourceError,'설명 카드만으로 대체하지'):
    collect_media([{'id':'source','url':'https://news.example.org/a/','title':'fixture'}],{},folder)
 def test_word_boundaries_and_narration_are_preserved_in_captions(self):
  with tempfile.TemporaryDirectory() as folder:
   p=Path(folder)/'captions.ass';text='태양권의 경계와 중성 원자의 이동을 실제 관측의 원리와 연결해서 설명합니다. 성간 자기장과 상호작용하는 구조를 구분합니다.'
   captions(p,[{'text':text,'start':0,'end':18}],'ko');lines=[l.split(',',9)[9] for l in p.read_text(encoding='utf-8').splitlines() if l.startswith('Dialogue:')]
   self.assertEqual(re.sub(r'\s','',text),re.sub(r'\s','',''.join(lines).replace('\\N','')))
   for line in lines:
    for part in line.split('\\N'):
     self.assertTrue(any(word==part.split()[-1] for word in text.split()))
 def test_actual_full_frame_clip_photo_mux_preserves_voice_and_rejects_unreviewed_source(self):
  from PIL import Image
  with tempfile.TemporaryDirectory() as folder:
   home=Path(folder)
   def run(args,**kw):
    r=subprocess.run([ffmpeg_path(),'-hide_banner',*args],capture_output=True,timeout=120,**kw)
    if r.returncode:raise AssertionError(r.stderr.decode(errors='replace')[-1500:])
    return r.stdout,r.stderr
   audio=home/'voice.wav';run(['-y','-v','error','-f','lavfi','-i','sine=frequency=440:duration=12','-c:a','pcm_s16le',str(audio)])
   video=home/'source.mp4';run(['-y','-v','error','-f','lavfi','-i','testsrc2=size=1280x720:rate=24:duration=12','-an','-c:v','libx264','-preset','ultrafast',str(video)])
   photo=home/'source.jpg';Image.new('RGB',(1920,1080),'#26455d').save(photo)
   assets=[{'id':'v','kind':'video','file':str(video),'sha256':digest(video),'duration':12,'full_decode_passed':True,'sampled_review':{'usable':True},'source_id':'fixture','credit':'Technical fixture','license':'fixture','depiction':'scientific_visualization'},{'id':'p','kind':'image','file':str(photo),'sha256':digest(photo),'duration':None,'full_decode_passed':True,'sampled_review':{'usable':True},'source_id':'fixture','credit':'Technical fixture','license':'fixture','depiction':'archive_photo'}]
   text='실제 기사나 음성이 아닌 자료화면 합성의 기술 시험입니다.';plan={'scenes':[{'text':text,'headline':'자료화면 합성 시험'}],'media_catalog':assets,'visual_edit':[{'scene':1,'shots':[{'asset_id':'v','start':0},{'asset_id':'p','start':0},{'asset_id':'v','start':5}]}],'quality_notes':['Synthetic technical test.']}
   voice={'audio_sha256':digest(audio),'evidence_sha256':'a'*64,'settings_hash':'b'*64,'timeline':[{'text':text,'start':0,'end':12}]}
   receipt=render(plan,[],{'target_seconds':12,'language':'ko'},voice,audio,{},home,run)
   self.assertTrue(receipt['full_decode_passed']);self.assertGreater(receipt['audio_correlation'],.97);self.assertEqual(sum(s['frames'] for s in receipt['visuals'][0]['shots']),288)
   smooth=home/'smooth';smooth.mkdir()
   receipt=render(plan,[],{'target_seconds':12,'language':'ko','edit_profile':'smooth_news_v1','font_scale':1.5,'as_of':'2026-12-23'},voice,audio,{},smooth,run)
   self.assertEqual(receipt['fps'],30);self.assertEqual(receipt['duration'],12);self.assertGreater(receipt['audio_correlation'],.97)
   self.assertEqual(sum(s['frames'] for s in receipt['visuals'][0]['shots']),360)
   self.assertIn(',69,', (smooth/'subtitles.ass').read_text(encoding='utf-8'))
   _,probe=run(['-i',receipt['file'],'-f','null','-'])
   self.assertIn(b'30 fps',probe)
   assets[0]['sampled_review']['usable']=False
   with self.assertRaises(SourceError):render(plan,[],{'target_seconds':12,'language':'ko'},voice,audio,{},home,run)

if __name__=='__main__':unittest.main()

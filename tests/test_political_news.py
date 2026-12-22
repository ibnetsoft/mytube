import copy,json,subprocess,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from worker.foreign_shorts_source import SourceError,digest
from worker.political_news_sources import official_url,extract,download_video
from worker.political_news_plan import validate_plan
from worker.political_news_render import render,graphic_image
from worker.foreign_shorts_worker import ffmpeg_path

SETTINGS={'language':'ko','target_seconds':30,'as_of':'2026-12-22','visual_mode':'public_or_graphics','style':'briefing'}
BODY='검증 전용 문장입니다. 실제 뉴스가 아닌 기술 시험 자료이며 근거와 날짜를 연결하는지 검사합니다. '*5
def source():return {'id':'fixture-source','url':'https://www.ktv.go.kr/content/view?content_id=1','title':'기술 시험 원문','published_at':'2026-12-22','text':BODY,'license':None}
def plan():return {'title':'기술 검증 전용','quality_notes':['실제 뉴스 제작이 아닌 기술 시험입니다.'],'scenes':[{'text':'이것은 첫 번째 시험 설명입니다.','headline':'원문과 화면 연결 검사','graphic':'briefing','points':['실제 뉴스가 아닌 기술 시험입니다.'],'citations':[{'source_id':'fixture-source','quote':BODY[:30]}],'footage_source_id':None},{'text':'두 번째 장면에서는 자료화면 연결을 검사합니다.','headline':'자료화면과 출처 검사','graphic':'compare','points':['원문 근거와 제작 기록','출력 시간축 검사'],'citations':[{'source_id':'fixture-source','quote':BODY[:30]}],'footage_source_id':'fixture-source'}]}

class SourceTests(unittest.TestCase):
 def test_official_url_rejects_ssrf_and_spoofed_domains(self):
  for url in ['http://www.ktv.go.kr/a','https://127.0.0.1/a','https://ktv.go.kr.evil.test/a','https://www.ktv.go.kr:443/a','https://user@www.ktv.go.kr/a','https://www.ktv.go.kr\\@evil.test/a']:
   with self.assertRaises((SourceError,ValueError)):official_url(url)
  self.assertEqual(official_url('https://www.korea.kr/a#x'),'https://www.korea.kr/a')
 def html(self,badge='공공누리 제1유형',extra='',location='article'):
  license=f'<img alt="{badge}"><video><source src="https://www.ktv.go.kr/media/fixture.mp4"></video>'
  return f'<html><head><title>기술검사</title><meta property="article:published_time" content="2026-12-22"></head><body><article>{BODY}{extra}{license if location=="article" else ""}</article><footer>{license if location=="footer" else ""}</footer></body></html>'.encode()
 def test_item_license_zero_and_one_allow_video(self):
  for n in [0,1]:
   s=extract(self.html(f'공공누리 제{n}유형'),'https://www.ktv.go.kr/a')
   self.assertEqual(s['license'],f'KOGL-{n}');self.assertEqual(s['license_evidence']['page_sha256'],s['page_sha256'])
 def test_restricted_missing_footer_and_third_party_never_license_video(self):
  for html in [self.html('공공누리 제2유형'),self.html('공공누리 제3유형'),self.html('공공누리 제4유형'),self.html(location='footer'),self.html(extra='자료제공: 연합뉴스'),self.html(extra='변경 금지')]:
   self.assertIsNone(extract(html,'https://www.ktv.go.kr/a')['media_url'])
  self.assertIsNone(extract(self.html(),'https://www.korea.kr/a')['media_url'])
 def test_license_change_blocks_cached_video_reuse(self):
  s=extract(self.html(),'https://www.ktv.go.kr/a')
  with tempfile.TemporaryDirectory() as folder,patch('worker.political_news_sources.fetch',return_value=(self.html('공공누리 제2유형'),s['url'])):
   with self.assertRaises(SourceError):download_video(s,folder)
 def test_missing_date_and_body_do_not_become_evidence(self):
  with self.assertRaises(SourceError):extract(b'<main>undated text</main>','https://www.ktv.go.kr/a')
 def test_every_scene_requires_real_quote_and_matching_source(self):
  self.assertEqual(validate_plan(plan(),[source()],SETTINGS)['title'],'기술 검증 전용')
  for patcher in [lambda p:p['scenes'][0].update(citations=[]),lambda p:p['scenes'][0]['citations'][0].update(quote='원문에 전혀 없는 인용문입니다.'),lambda p:p['scenes'][0].update(footage_source_id='another-source')]:
   p=plan();patcher(p)
   with self.assertRaises(SourceError):validate_plan(p,[source()],SETTINGS)

class ActualRenderTests(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
  cls.home=Path(__file__).resolve().parents[1]/'output/political-tests/render';cls.home.mkdir(parents=True,exist_ok=True);cls.ffmpeg=ffmpeg_path()
 def run_ffmpeg(self,args,**kwargs):
  p=subprocess.run([self.ffmpeg,'-hide_banner',*args],capture_output=True,timeout=180,**kwargs)
  if p.returncode:raise AssertionError(p.stderr.decode('utf-8',errors='replace')[-2200:])
  return p.stdout,p.stderr
 def test_actual_graphics_and_mixed_mp4_preserve_audio_and_frame_clock(self):
  p=plan();audio=self.home/'technical.wav';clip=self.home/'technical-source.mp4'
  self.run_ffmpeg(['-y','-f','lavfi','-i','sine=frequency=440:sample_rate=44100:duration=3','-c:a','pcm_s16le',str(audio)])
  self.run_ffmpeg(['-y','-f','lavfi','-i','testsrc2=size=640x360:rate=24:duration=3','-an','-c:v','libx264','-pix_fmt','yuv420p',str(clip)])
  voice={'audio_sha256':digest(audio),'evidence_sha256':'a'*64,'settings_hash':'b'*64,'timeline':[{'text':p['scenes'][0]['text'],'start':0,'end':1.2},{'text':p['scenes'][1]['text'],'start':1.37,'end':3}]}
  media={'fixture-source':{'file':str(clip),'sha256':digest(clip),'duration':3,'reviewed':True,'source_id':'fixture-source','license':'KOGL-1'}}
  for kind in ['public_or_graphics','graphics']:
   folder=self.home/kind;folder.mkdir(exist_ok=True)
   receipt=render(p,[source()],{**SETTINGS,'visual_mode':kind},voice,audio,media,folder,self.run_ffmpeg)
   self.assertTrue(receipt['full_decode_passed']);self.assertGreater(receipt['audio_correlation'],.97)
   self.assertEqual(sum(v['frames'] for v in receipt['visuals']),72)
   self.assertEqual([v['kind'] for v in receipt['visuals']],['graphic','public_video' if kind=='public_or_graphics' else 'graphic'])
   self.run_ffmpeg(['-y','-ss','2.1','-i',receipt['file'],'-frames:v','1',str(folder/'review.png')])
 def test_wrong_selected_recording_is_rejected(self):
  with self.assertRaises(SourceError):render(plan(),[source()],SETTINGS,{'timeline':[]},Path('missing.wav'),{},self.home,self.run_ffmpeg)
 def test_maximum_korean_graphic_fields_fit_both_layouts(self):
  scene=plan()['scenes'][0];scene['headline']='검증용긴제목입니다'*4;scene['headline']=scene['headline'][:44];scene['points']=['한글설명항목입니다'*7 for _ in range(3)];scene['points']=[p[:65] for p in scene['points']]
  for video in (False,True):graphic_image(scene,SETTINGS,self.home/f'long-fields-{video}.png',with_video=video,sources=[source()])

if __name__=='__main__':unittest.main()

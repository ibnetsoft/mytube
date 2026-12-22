import copy,json,subprocess,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from worker.foreign_shorts_source import SourceError,digest
from worker.foreign_shorts_worker import ffmpeg_path
from worker.news_article_sources import extract_article,collect_articles,article_url
from worker.news_longform_plan import validate_plan,prepare_plan
from worker.news_longform_render import render,graphic_image
from worker.political_news_plan import validate_plan as short_plan
from worker.political_shorts_worker import execute
from worker.news_longform_worker import NewsLongformJob
from worker.public_product_source import _address,ProductSourceError

SETTINGS={'contract':'news_longform/v1','source_urls':['https://news.example.org/article'],'topic':'기술 시험','language':'ko','target_seconds':300,'as_of':'2026-12-22','visual_mode':'graphics','style':'briefing','music':'none','publish':'save_only','output_format':{'version':1,'mode':'longform','aspect_ratio':'16:9'}}
BODY='이 자료는 뉴스가 아닌 기술 검증용 가상 원문입니다. 출처와 작성일, 실제 녹음 시계와 영상의 연결을 시험합니다. '*40
def source(): return {'id':'fixture','url':SETTINGS['source_urls'][0],'title':'기술 시험 원문','published_at':'2026-12-22','text':BODY,'license':None,'media_url':None}
def plan(): return {'title':'뉴스 롱폼 기술 시험','quality_notes':['실제 뉴스 제작이나 실제 내레이션 청취 시험이 아닙니다.'],'scenes':[{'chapter':i,'text':('가상 자료의 원문과 설명, 출처를 연결하는 기술 검증 문장입니다. '*10)[:330],'headline':'기술 검증 화면 '+str(i+1),'points':['실제 뉴스가 아닌 가상 자료입니다.','원문·발화·가로 영상 연결 시험'],'graphic':'briefing','citations':[{'source_id':'fixture','quote':BODY[:55]}],'footage_source_id':None} for i in range(6)]}

class NewsSourcesTests(unittest.TestCase):
    def test_length_repair_receives_actual_count_budget_and_rejected_draft(self):
        valid=plan();valid['scenes'].append(copy.deepcopy(valid['scenes'][-1]))
        rejected=copy.deepcopy(valid)
        rejected['scenes'].append(copy.deepcopy(rejected['scenes'][-1]))
        observations=[]
        class Runner:
            def _stage(self,identity,name,context,task):
                if '_review_' in name:return {'supported':True,'issues':[],'quality_notes':[]}
                observations.append(copy.deepcopy(context))
                return copy.deepcopy(rejected if len(observations)==1 else valid)
        class TestJob:
            row={'id':'length-repair-fixture','settings':SETTINGS,'settings_hash':'a'*64}
            def check(self):pass
        with tempfile.TemporaryDirectory() as folder:
            result=prepare_plan(TestJob(),[source()],folder,Runner())
        self.assertEqual(result['scenes'],valid['scenes'])
        feedback=observations[1]
        self.assertEqual(feedback['narration_budget']['minimum_characters'],2220)
        self.assertEqual(feedback['narration_budget']['maximum_characters'],2580)
        self.assertIn('2640',feedback['repair_feedback'])
        self.assertEqual(feedback['proposed_plan_for_repair'],rejected)
    def test_actual_voice_clock_rejects_three_minute_result_before_render(self):
        job=NewsLongformJob({'id':'test','settings':SETTINGS},None)
        with self.assertRaises(SourceError):job.validate_voice_duration({'timeline':[{'end':184.838}]})
        job.validate_voice_duration({'timeline':[{'end':300}]})
    def test_publisher_body_and_jsonld_are_selected_without_navigation(self):
        html='<html><head><meta property="og:title" content="기술 시험"><meta property="article:published_time" content="2026-12-22T10:00:00+09:00"></head><nav>원문 밖 광고</nav><article><div id="dic_area">'+BODY+'<aside>관련 광고</aside></div></article></html>'
        record=extract_article(html,SETTINGS['source_urls'][0]);self.assertEqual(record['published_at'],'2026-12-22');self.assertNotIn('광고',record['text']);self.assertIsNone(record['media_url'])
        html='<script type="application/ld+json">'+json.dumps({'@graph':[{'@type':'NewsArticle','headline':'JSON 기사','datePublished':'2026-12-20','articleBody':BODY}]})+'</script>'
        self.assertEqual(extract_article(html,SETTINGS['source_urls'][0])['text'],BODY.strip())
    def test_unsupported_and_unsafe_sources_fail_explicitly(self):
        for url in ['http://127.0.0.1/a','https://localhost/a','file:///etc/passwd','https://user:password@news.example.org/a','https://www.youtube.com/watch?v=abcdefghijk']:
            with self.assertRaises(SourceError):article_url(url)
        with patch('worker.public_product_source.socket.getaddrinfo',return_value=[(2,1,6,'',('127.0.0.1',443))]):
            with self.assertRaises(ProductSourceError):_address('news.example.org',443)
        with self.assertRaises(SourceError):extract_article('<main>광고만 있는 짧은 페이지</main>',SETTINGS['source_urls'][0])
    def test_unknown_date_stays_unknown_and_cache_is_source_bound(self):
        html='<h1>기술 시험</h1><article>'+BODY+'</article>'
        self.assertIsNone(extract_article(html,SETTINGS['source_urls'][0])['published_at'])
        fetched={'html':html,'raw':html.encode(),'source':{'final_url':SETTINGS['source_urls'][0],'fetched_at':'2026-12-22T00:00:00Z','sha256':'a'*64}}
        with tempfile.TemporaryDirectory() as folder,patch('worker.news_article_sources.fetch_product_page',return_value=fetched) as fetch:
            first=collect_articles(SETTINGS,folder);second=collect_articles(SETTINGS,folder);self.assertEqual(first,second);self.assertEqual(fetch.call_count,1)
            with self.assertRaises(SourceError):collect_articles({**SETTINGS,'language':'ja'},folder)
            self.assertTrue(first['quality_notes'])
    def test_longform_citations_length_and_chapters_preserve_short_limits(self):
        def grounded():
            p=plan();p['scenes'].append(copy.deepcopy(p['scenes'][-1]));return p
        p=grounded();self.assertEqual(validate_plan(p,[source()],SETTINGS),p)
        for modify in [lambda p:p['scenes'][0].update(chapter=5),lambda p:p['scenes'][0].update(citations=[]),lambda p:p['scenes'][0]['citations'][0].update(quote='실제 원문에 없는 가짜 인용문입니다.'),lambda p:[s.update(text='짧은 문장') for s in p['scenes']]]:
            p=grounded();modify(p)
            with self.assertRaises(SourceError):validate_plan(p,[source()],SETTINGS)
        p=plan();p['scenes']*=3
        with self.assertRaises(SourceError):short_plan(p,[source()],{'language':'ko','target_seconds':90})

class LandscapeRenderTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.home=Path(__file__).resolve().parents[1]/'output/news-longform-tests';cls.home.mkdir(parents=True,exist_ok=True);cls.ffmpeg=ffmpeg_path()
    def run_ffmpeg(self,args,**kw):
        result=subprocess.run([self.ffmpeg,'-hide_banner',*args],capture_output=True,timeout=300,**kw)
        if result.returncode:raise AssertionError(result.stderr.decode('utf-8',errors='replace')[-2200:])
        return result.stdout,result.stderr
    def test_actual_five_minute_landscape_mp4_and_recording_clock(self):
        audio=self.home/'technical.wav';self.run_ffmpeg(['-y','-f','lavfi','-i','sine=frequency=440:sample_rate=44100:duration=300','-c:a','pcm_s16le',str(audio)])
        p=plan();timeline=[{'text':s['text'],'start':i*50,'end':i*50+49.83 if i<5 else 300} for i,s in enumerate(p['scenes'])]
        voice={'audio_sha256':digest(audio),'evidence_sha256':'a'*64,'settings_hash':'b'*64,'timeline':timeline}
        receipt=render(p,[source()],SETTINGS,voice,audio,{},self.home,self.run_ffmpeg)
        self.assertTrue(receipt['full_decode_passed']);self.assertGreater(receipt['audio_correlation'],.97)
        self.assertEqual(receipt['duration'],300);self.assertEqual(sum(v['frames'] for v in receipt['visuals']),7200)
        raw,_=self.run_ffmpeg(['-v','error','-i',receipt['file'],'-frames:v','1','-vf','scale=2:2','-pix_fmt','rgb24','-f','rawvideo','-']);self.assertEqual(len(raw),12)
        self.run_ffmpeg(['-y','-ss','151','-i',receipt['file'],'-frames:v','1',str(self.home/'review.png')])
        ass=(self.home/'subtitles.ass').read_text(encoding='utf-8');self.assertIn('PlayResX: 1920',ass);self.assertIn('PlayResY: 1080',ass)
    def test_long_fields_fit_korean_and_japanese_landscape(self):
        s=plan()['scenes'][0];s['headline']='긴제목검증'*9;s['headline']=s['headline'][:44];s['points']=['가로형설명항목검증'*7 for _ in range(3)];s['points']=[v[:65] for v in s['points']]
        graphic_image(s,SETTINGS,self.home/'maximum-fields.png',sources=[source()])
        s['headline']='日本語のニュース解説';s['points']=['これは技術検証用の情報です。']
        graphic_image(s,{**SETTINGS,'language':'ja'},self.home/'japanese-fields.png',sources=[source()])

class ExistingPipelineTests(unittest.TestCase):
    def test_news_job_connects_existing_steps_and_reuses_registered_sources(self):
        stages=[]
        class Store:
            def request(self,*a,**kw):return [ [job.row] ]
        class TestJob(NewsLongformJob):
            def check(self):pass
            def stage(self,name,detail):stages.append(name)
            def checkpoint(self,**values):self.row.update(values)
            def bridge(self,directory,action,**kw):
                stages.append(action)
                if action=='register':self.row['project_id']='test-project'
                if action=='voice':return {'audio_sha256':'a'*64,'timeline':[{'end':300}]}
                return {'project_id':'test-project'}
            def process(self,*args,**kwargs):return b'',b''
        with tempfile.TemporaryDirectory() as folder:
            job=TestJob({'id':'test','lease_token':'test-lease','settings':SETTINGS,'settings_hash':'a'*64},Store())
            with patch.object(TestJob,'source_collector',return_value={'sources':[source()],'quality_notes':[]}) as collect,patch.object(TestJob,'planner',return_value=plan()) as prepare,patch.object(TestJob,'renderer',return_value={'file':'test.mp4'}) as renderer,patch('worker.political_shorts_worker.acquire_audio',return_value=Path(folder)/'voice.wav'):
                execute(job,folder,runner=type('Runner',(),{})());execute(job,folder,runner=type('Runner',(),{})())
                self.assertEqual(collect.call_count,1);self.assertEqual(prepare.call_count,1);self.assertEqual(renderer.call_count,2)
                self.assertEqual(stages.count('finish'),2);self.assertIn('voice',stages);self.assertIn('verify',stages)

if __name__=='__main__':unittest.main()

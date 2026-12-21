import hashlib,json,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from worker import scene_video_prompt_worker as queue
from worker import flow_scene_video as flow
from worker import scene_video_generation as generation
from tests.test_scene_video_prompt_worker import Store

class FlowPipelineTests(unittest.TestCase):
    def test_apparel_queue_is_invisible_to_legacy_flow_consumer(self):
        store=Store();store.row['metadata'].update(kind='scene_video_generation')
        store.row['metadata']['input'].update(provider='flow',aspect='9:16',shopping_motion_policy={'prepare_from_current_source':True})
        requested=[];request=store.request
        def isolated(method,table,**kwargs):
            params=kwargs.get('params',{})
            if method=='GET' and table==queue.TABLE and 'mime_type' in params:
                requested.append(params['mime_type'])
                if params['mime_type']!='eq.'+queue.SHOPPING_FLOW_GENERATION_MIME:return [],None
            return request(method,table,**kwargs)
        store.request=isolated
        self.assertFalse(queue.process_one(store,generation=True,provider='flow',_desktop_locked=True))
        self.assertEqual(store.writes,[])
        def finish(_store,_runner,_job,_meta,_source,save,current):
            self.assertTrue(current());save(state='ready',phase='complete',clip_id='portrait-clip')
        with patch.object(generation,'generate_and_register',side_effect=finish):
            self.assertTrue(queue.process_one(store,runner=object(),downloader=lambda *_:Path('fixture.png'),generation=True,provider='flow',_desktop_locked=True,apparel_only=True))
        self.assertEqual(store.row['metadata']['clip_id'],'portrait-clip')
        self.assertIn('eq.'+queue.SHOPPING_FLOW_GENERATION_MIME,requested)
        self.assertNotEqual(queue.SHOPPING_FLOW_GENERATION_MIME,queue.FLOW_GENERATION_MIME)

    def test_flow_consumer_uses_isolated_mime_and_finishes_the_combined_job(self):
        store=Store();store.row['metadata'].update(kind='scene_video_generation')
        store.row['metadata']['input']['provider']='flow'
        queries=[];request=store.request
        def tracked(method,table,**kwargs):
            queries.append((method,table,kwargs.get('params',{})));return request(method,table,**kwargs)
        store.request=tracked
        def finish(_store,_runner,_job,_meta,_source,save,current):
            self.assertTrue(current());save(state='ready',phase='complete',clip_id='fixture-clip')
        with patch.object(generation,'generate_and_register',side_effect=finish):
            queue.process_one(store,runner=object(),downloader=lambda *_:Path('fixture.png'),generation=True,provider='flow',_desktop_locked=True)
        self.assertEqual(queries[0][2]['mime_type'],'eq.'+queue.FLOW_GENERATION_MIME)
        self.assertNotEqual(queue.FLOW_GENERATION_MIME,queue.GENERATION_MIME)
        self.assertEqual(store.row['metadata']['clip_id'],'fixture-clip')

    def test_verified_download_recovery_never_opens_gui_or_resubmits(self):
        with tempfile.TemporaryDirectory() as d:
            d=Path(d);raw=d/'flow-original.mp4';raw.write_bytes(b'fixture-download')
            (d/'flow-download.json').write_text(json.dumps({'status':'downloaded_and_verified','sha256':hashlib.sha256(raw.read_bytes()).hexdigest()}))
            (d/'flow-generation-receipt.json').write_text(json.dumps({'state':'generated','project_url':'https://flow.google.com/project/project'}))
            saved=[]
            with patch.object(flow.os,'name','nt'),patch.object(flow,'_run') as execute:
                self.assertEqual(flow.flow_video('job',{'duration':5,'aspect':'16:9'},'prompt',d/'source.png',d,lambda:True,lambda **x:saved.append(x)),raw)
                execute.assert_not_called()
            self.assertEqual(saved[0]['provider'],'flow')

    def test_frozen_input_mismatch_does_not_submit_a_different_video(self):
        with tempfile.TemporaryDirectory() as d:
            d=Path(d);(d/'flow-intent.json').write_text(json.dumps({'input_hash':'other'}))
            with patch.object(flow.os,'name','nt'),patch.object(flow,'_run') as execute:
                with self.assertRaises(generation.VideoNeedsAttention):flow.flow_video('job',{'duration':5,'aspect':'16:9'},'changed',d/'source.png',d,lambda:True,lambda **_:None)
                execute.assert_not_called()

    def test_existing_intent_only_allows_recovery_and_forbids_new_submission(self):
        with tempfile.TemporaryDirectory() as d:
            d=Path(d);spec={'duration':5,'aspect':'16:9'}
            identity=hashlib.sha256(json.dumps(['job',spec,'prompt'],sort_keys=True,ensure_ascii=False).encode()).hexdigest()
            (d/'flow-intent.json').write_text(json.dumps({'input_hash':identity}))
            def inspect(command,directory,task,current):
                self.assertIn('"recovery_only": true',task);self.assertIn('submission is prohibited',task)
                (d/'flow-generation-receipt.json').write_text(json.dumps({'state':'needs_attention','reason':'quota'}))
            with patch.object(flow.os,'name','nt'),patch.object(flow,'_gui_command',return_value=['fixture']),patch.object(flow,'_run',side_effect=inspect):
                with self.assertRaisesRegex(generation.VideoNeedsAttention,'quota'):flow.flow_video('job',spec,'prompt',d/'source.png',d,lambda:True,lambda **_:None)

    def test_cancelled_or_lost_lease_never_downloads_a_generated_candidate(self):
        with tempfile.TemporaryDirectory() as d:
            d=Path(d);(d/'flow-generation-receipt.json').write_text(json.dumps({'state':'generated','project_url':'https://flow.google.com/project/00000000-0000-4000-8000-000000000007','window_handle':1,'asset_title':'fixture'}))
            with patch.object(flow.os,'name','nt'),patch.object(flow,'_run') as execute:
                with self.assertRaises(generation.VideoNeedsAttention):flow.flow_video('job',{'duration':5,'aspect':'16:9'},'prompt',d/'source.png',d,lambda:False,lambda **_:None)
                execute.assert_not_called()

if __name__=='__main__':unittest.main()

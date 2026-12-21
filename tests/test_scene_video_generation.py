import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from worker import scene_video_generation as video
from tests.test_scene_video_prompt_worker import Store
from worker import scene_video_prompt_worker as worker


class SceneVideoGenerationTests(unittest.TestCase):
    def test_owned_ugc_delivery_policy_preserves_failure_flags_and_required_anatomy(self):
        import copy
        spec={'provider':'flow','source':{'sha256':'a'*64},'shopping_motion_policy':{'review_profile':'ugc_design_identity/v1'}}
        job={'project_id':'project','scene_number':1,'metadata':{'production_run_id':'run'}}
        policy={'contract':'ugc_quality_notes_delivery/v1','run_id':'run','project_id':'project','source_sha256':'a'*64,'anatomy_required':True,'allowed_scene_numbers':[1,5]}
        review={'passed':False,'identity_passed':False,'face_geometry_passed':False,'product_details_passed':False,'anatomy_passed':True,'disposition':'rejected','face_review_evidence':{'source_face_found':True,'sample_count':40},'notes':['Actual identity/construction review remains uncertain.']}
        result=video.ugc_quality_notes_delivery(spec,review,policy,job)
        self.assertEqual(result['disposition'],'usable_with_quality_notes')
        self.assertFalse(result['passed']);self.assertFalse(result['identity_passed'])
        self.assertFalse(result['delivery_policy']['visual_review_approved'])
        self.assertEqual(review['disposition'],'rejected')
        for group,key,value in [('policy','run_id','other'),('policy','project_id','other'),('policy','source_sha256','b'*64),('policy','allowed_scene_numbers',[2]),('review','anatomy_passed',False),('spec','provider','gemini')]:
            items={'policy':copy.deepcopy(policy),'review':copy.deepcopy(review),'spec':copy.deepcopy(spec)}
            items[group][key]=value
            self.assertIsNone(video.ugc_quality_notes_delivery(items['spec'],items['review'],items['policy'],job))
        missing=copy.deepcopy(review);missing.pop('face_review_evidence')
        self.assertIsNone(video.ugc_quality_notes_delivery(spec,missing,policy,job))

    def test_apparel_mask_preparation_precedes_provider_and_never_falls_back_after_failure(self):
        job={'id':'job','project_id':'project','scene_number':2}
        meta={'input':{'provider':'flow','shopping_motion_policy':{'prepare_from_current_source':True}},'result':{'prompt':'gaze'}}
        with tempfile.TemporaryDirectory() as directory, \
                patch('worker.shopping_motion_planning.prepare_preservation',side_effect=ValueError('uncertain eye mask')), \
                patch('worker.flow_scene_video.flow_video') as provider:
            with self.assertRaisesRegex(video.VideoNeedsAttention,'uncertain eye mask'):
                video.generate_and_register(object(),object(),job,meta,Path(directory)/'source.png',lambda **_:None,lambda:True)
            provider.assert_not_called()

    def test_registration_requires_database_readback_before_marking_ready(self):
        from types import SimpleNamespace
        job={'id':'job','project_id':'project','scene_number':2}
        meta={'input':{'provider':'flow'},'result':{'prompt':'motion'},'worker_token':'lease'}
        info={'sha256':'b'*64,'duration':5,'width':1280,'height':720,'size':100}
        for readable in [False,True]:
            saved=[]
            class Store:
                def request(self,*args,**kwargs):
                    return ([{'id':'clip','scene_number':2,'status':'assigned','metadata':{'generation_job_id':'job','sha256':'b'*64}}] if readable else []),None
            response=SimpleNamespace(ok=True,json=lambda:{'clip_id':'clip'})
            with tempfile.TemporaryDirectory() as directory, \
                patch('worker.flow_scene_video.flow_video',return_value=Path('raw.mp4')), \
                patch.object(video,'prepare_video',return_value=(Path('use.mp4'),info)), \
                patch.object(video,'review_video',return_value={'passed':True}), \
                patch('worker.ae_highlight_worker._upload_gcs_file',return_value=('bucket','path',None)), \
                patch('requests.post',return_value=response),patch.dict('os.environ',{'SUPABASE_SERVICE_ROLE_KEY':'fixture'}):
                call=lambda:video.generate_and_register(Store(),object(),job,meta,Path(directory)/'source.png',lambda **kw:saved.append(kw),lambda:True)
                if readable:call()
                else:
                    with self.assertRaises(video.VideoNeedsAttention):call()
            self.assertEqual(any(s.get('state')=='ready' for s in saved),readable)

    def test_combined_job_invokes_generation_and_not_prompt_only_completion(self):
        store=Store();store.row['metadata']['kind']='scene_video_generation'
        def generate(_store,_runner,_row,_meta,_source,save,current):
            self.assertTrue(current());save(state='ready',clip_id='actual-fixture-clip',phase='complete')
        with patch.object(video,'generate_and_register',side_effect=generate):
            worker.process_one(store,runner=object(),downloader=lambda *_:Path('fixture.png'),generation=True)
        self.assertEqual(store.row['metadata']['clip_id'],'actual-fixture-clip')
        self.assertEqual(store.row['metadata']['phase'],'complete')

    def test_ambiguous_gemini_submission_is_never_resent(self):
        with tempfile.TemporaryDirectory() as directory:
            directory=Path(directory);(directory/'gemini-intent.json').write_text('{}')
            with patch.object(video.subprocess,'run') as run:
                with self.assertRaises(video.VideoNeedsAttention):video.gemini_video('job',{'source':{'sha256':'a'*64}},'prompt',directory/'source.png',directory)
                run.assert_not_called()

    def test_output_review_cannot_publish_an_uncertain_or_failed_anatomy(self):
        store=Store();store.row['metadata']['kind']='scene_video_generation'
        with patch.object(video,'generate_and_register',side_effect=video.VideoNeedsAttention('팔 연결 검토 필요')):
            worker.process_one(store,runner=object(),downloader=lambda *_:Path('fixture.png'),generation=True)
        self.assertEqual(store.row['metadata']['state'],'failed')
        self.assertNotIn('clip_id',store.row['metadata'])
        self.assertIn('팔 연결',store.row['metadata']['error'])

    def test_real_file_is_trimmed_at_normal_speed_and_short_clips_are_not_padded(self):
        import subprocess
        from worker.ae_highlight_worker import _ffmpeg_executable
        with tempfile.TemporaryDirectory() as directory:
            directory=Path(directory);raw=directory/'fixture.mp4'
            subprocess.run([_ffmpeg_executable(),'-v','error','-y','-f','lavfi','-i','color=c=blue:s=640x360:d=2:r=24','-c:v','libx264',str(raw)],check=True)
            path,info=video.prepare_video(raw,directory,{'duration':5,'scene_duration':1.5,'aspect':'16:9'})
            self.assertTrue(path.is_file());self.assertAlmostEqual(info['duration'],1.5,delta=.1)
            self.assertEqual((info['width'],info['height']),(1280,720));self.assertEqual(len(info['sha256']),64)
            with self.assertRaises(video.VideoNeedsAttention):video.prepare_video(raw,directory,{'duration':5,'aspect':'16:9'})

    def test_review_includes_final_frame_of_actual_trimmed_interval(self):
        import subprocess
        from PIL import Image
        from worker.ae_highlight_worker import _ffmpeg_executable
        class Reviewer:
            def _stage(self,_job,_stage,payload,_instruction):
                self.payload=payload
                return dict(passed=True,anatomy_passed=True,action_passed=True,identity_passed=True,notes=[])
        with tempfile.TemporaryDirectory() as directory:
            directory=Path(directory);clip=directory/'actual.mp4';source=directory/'source.png'
            subprocess.run([_ffmpeg_executable(),'-v','error','-y','-f','lavfi','-i','color=c=blue:s=640x360:d=1.6:r=30','-c:v','libx264',str(clip)],check=True)
            Image.new('RGB',(640,360),'blue').save(source)
            reviewer=Reviewer()
            video.review_video(reviewer,'job',{'duration':5,'source':{'sha256':'a'*64},'instructions':'hold'},'5-second source',source,clip,directory,'b'*64)
            self.assertAlmostEqual(reviewer.payload['actual_clip_duration_seconds'],1.6,delta=.05)
            self.assertGreater(reviewer.payload['detail_times_seconds'][-1],1.5)
            self.assertTrue((directory/'review-detail-2.png').is_file())
            class Rejector:
                def _stage(self,*_):
                    return dict(passed=False,anatomy_passed=False,action_passed=False,identity_passed=True,notes=['실제 손끝 잘림'])
            with self.assertRaises(video.VideoOutputRejected) as rejected:
                video.review_video(Rejector(),'job',{'duration':5,'source':{'sha256':'a'*64},'instructions':'hold'},'source',source,clip,directory,'b'*64)
            self.assertEqual(rejected.exception.review['disposition'],'rejected')
            self.assertEqual(rejected.exception.review['source_sha256'],'a'*64)
            self.assertEqual(rejected.exception.review['output_sha256'],'b'*64)
            self.assertFalse(rejected.exception.review['anatomy_passed'])

    def test_nonzero_provider_pts_preserves_all120_frames_in_five_seconds(self):
        import subprocess,cv2
        from worker.ae_highlight_worker import _ffmpeg_executable
        with tempfile.TemporaryDirectory() as directory:
            directory=Path(directory);raw=directory/'offset.mp4'
            subprocess.run([_ffmpeg_executable(),'-v','error','-f','lavfi','-i','color=c=blue:s=640x360:d=5:r=24',
                '-vf','setpts=PTS+0.083333/TB','-fps_mode','passthrough','-c:v','libx264',str(raw)],check=True)
            clip,info=video.prepare_video(raw,directory,{'duration':5,'aspect':'16:9','execution_contract':'flow_chrome_python/v1'})
            cap=cv2.VideoCapture(str(clip))
            try:
                self.assertEqual(cap.get(cv2.CAP_PROP_FRAME_COUNT),120)
                self.assertEqual(cap.get(cv2.CAP_PROP_FPS),24)
                self.assertEqual(info['duration'],5)
            finally:cap.release()

    def test_ugc_review_crops_preserve_native_pixels_and_include_last_frame(self):
        import subprocess
        from PIL import Image
        from worker.ae_highlight_worker import _ffmpeg_executable
        with tempfile.TemporaryDirectory() as directory:
            directory=Path(directory);clip=directory/'fixture.mp4';source=directory/'source.png'
            subprocess.run([_ffmpeg_executable(),'-v','error','-y','-f','lavfi','-i','color=c=blue:s=720x1280:d=1:r=24','-c:v','libx264',str(clip)],check=True)
            Image.new('RGB',(1080,1920),'red').save(source)
            paths,evidence=video.ugc_review_details(source,clip,directory)
            self.assertFalse(evidence['resized'])
            self.assertEqual(evidence['frame_numbers'],[0,3,6,9,12,15,18,21,23])
            self.assertEqual(evidence['sample_count'],9)
            with Image.open(paths[1]) as sheet:
                self.assertEqual(sheet.width,1296)
                self.assertGreater(sheet.height,1400)
            self.assertEqual(len(paths),4)

    def test_owned_ugc_review_profile_keeps_frozen_paid_input_immutable(self):
        import copy
        spec={'provider':'flow','execution_scope':'shopping_apparel/v1','shopping_motion_policy':{'preferred_motion':'reviewed_eye_apertures_only'}}
        before=copy.deepcopy(spec)
        settings={'script':{'shopping':{'contract':'shopping_video_settings/v1','format':'ugc_review'}}}
        self.assertEqual(video.ugc_review_input(spec,settings)['shopping_motion_policy']['review_profile'],'ugc_design_identity/v1')
        self.assertEqual(spec,before)
        self.assertIs(video.ugc_review_input(spec,{}),spec)
        settings['script']['shopping']['format']='product_intro'
        self.assertIs(video.ugc_review_input(spec,settings),spec)

    def test_face_inspection_reports_missing_detection_without_inventing_pixels(self):
        import subprocess
        from PIL import Image
        from worker.ae_highlight_worker import _ffmpeg_executable
        import numpy as np
        class Detector:
            def __init__(self):self.calls=0
            def detectMultiScale(self,*args,**kwargs):
                self.calls+=1
                return np.empty((0,4),dtype=int) if self.calls==4 else np.array([[20,20,100,100]])
        with tempfile.TemporaryDirectory() as directory:
            directory=Path(directory);clip=directory/'fixture.mp4';source=directory/'source.png'
            subprocess.run([_ffmpeg_executable(),'-v','error','-y','-f','lavfi','-i','color=c=blue:s=720x1280:d=1:r=24','-c:v','libx264',str(clip)],check=True)
            Image.new('RGB',(1080,1920),'red').save(source)
            before=(source.read_bytes(),clip.read_bytes())
            with patch('cv2.CascadeClassifier',return_value=Detector()):
                paths,evidence=video.ugc_face_review_details(source,clip,directory)
            self.assertTrue(evidence['source_face_found'])
            self.assertEqual(evidence['missing_frames'],[6])
            self.assertEqual(len(evidence['frames']),8)
            self.assertFalse(evidence['affine_warp'])
            self.assertFalse(evidence['production_pixels_changed'])
            self.assertNotIn('identity_passed',evidence)
            self.assertEqual((source.read_bytes(),clip.read_bytes()),before)
            self.assertEqual(len(paths),2)


if __name__=='__main__':unittest.main()

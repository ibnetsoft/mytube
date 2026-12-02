import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from worker import scene_video_generation as video
from tests.test_scene_video_prompt_worker import Store
from worker import scene_video_prompt_worker as worker


class SceneVideoGenerationTests(unittest.TestCase):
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


if __name__=='__main__':unittest.main()

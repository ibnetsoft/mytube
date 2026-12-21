import copy
import hashlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from worker import scene_video_prompt_worker as worker


def spec():
    return {'scene_revision': 'revision-1', 'instructions': '팔짱 끼기', 'duration': 5, 'aspect': '16:9', 'camera': 'fixed',
            'source': {'id': 'image', 'bucket': 'fixture', 'path': 'source.png', 'sha256': 'a' * 64}}


def candidate():
    return {'can_write': True, 'prompt': 'Use the attached source image. Slowly cross both arms, then hold the pose. Preserve the original face, clothing and drawn art style. 16:9, fixed camera, no dialogue, no music, no subtitles.',
            'source_observation': 'Fixture source: one figure standing with arms down.', 'limitations': []}


class Store:
    def __init__(self):
        self.row = {'id': '00000000-0000-4000-8000-000000000007', 'project_id': 'project', 'scene_number': 7, 'updated_at': 'stamp',
                    'metadata': {'kind': worker.KIND, 'state': 'queued', 'input': spec(), 'owner_email': 'owner'}}
        self.revision = 'revision-1'
        self.claimable = True
        self.changed_on_return = False
        self.writes = []

    def request(self, method, table, params=None, body=None, **kwargs):
        if method == 'GET' and table == worker.TABLE:
            return [copy.deepcopy(self.row)], None
        if method == 'GET' and table == 'std_projects':
            return [{'id': 'project', 'status': 'in_progress', 'employee_email': 'owner'}], None
        if method == 'GET' and table == 'std_project_scenes':
            return [{'id': 'scene', 'updated_at': self.revision}], None
        if method == 'PATCH' and table == worker.TABLE:
            if 'updated_at' in params and not self.claimable:
                return [], None
            if 'metadata->>worker_token' in params and params['metadata->>worker_token'] != 'eq.' + self.row['metadata']['worker_token']:
                return [], None
            self.row.update(copy.deepcopy(body))
            self.writes.append(copy.deepcopy(body))
            return [copy.deepcopy(self.row)], None
        raise AssertionError((method, table))


class VideoPromptWorkerTests(unittest.TestCase):
    def test_apparel_consumer_does_not_claim_existing_longform_or_legacy_jobs(self):
        store=Store();store.row['metadata']['kind']='scene_video_generation'
        self.assertFalse(worker.process_one(store,generation=True,provider='flow',_desktop_locked=True,apparel_only=True))
        self.assertEqual(store.writes,[])
        self.assertEqual(store.row['metadata']['state'],'queued')

    def test_real_attachment_and_guidance_are_passed_to_cli_stage(self):
        class Runner:
            def _stage(self, identity, stage, context, task):
                self.context = context
                self.stage = stage
                return candidate()
        runner = Runner()
        with tempfile.TemporaryDirectory() as directory, patch('worker.script_worker_guidance.load_production_guidance', return_value='fixture policy'):
            path = Path(directory) / 'source.png'
            path.write_bytes(b'fixture only, not production artwork')
            result = worker.write_prompt(runner, 'fixture', spec(), path)
        self.assertEqual(runner.stage, '02_scene_video_prompt')
        self.assertEqual(runner.context['_local_image_paths'], [str(path.resolve())])
        self.assertEqual(result['writer'], 'local_codex_cli')
        self.assertEqual(result['source_sha256'], 'a' * 64)
        self.assertNotIn('ugc_motion_bounds', runner.context)

    def test_ugc_motion_bounds_are_given_only_to_the_presenter_profile(self):
        class Runner:
            def _stage(self, identity, stage, context, task):
                self.context = context
                return candidate()
        runner = Runner()
        with tempfile.TemporaryDirectory() as directory, patch('worker.script_worker_guidance.load_production_guidance', return_value='fixture policy'):
            path = Path(directory) / 'source.png'
            path.write_bytes(b'fixture only, not production artwork')
            value = spec()
            value['shopping_motion_policy'] = {'review_profile': 'ugc_design_identity/v1'}
            worker.write_prompt(runner, 'fixture', value, path)
            self.assertEqual(runner.context['ugc_motion_bounds']['direction'], 'wrist_only_not_outward')
            self.assertEqual(runner.context['ugc_motion_bounds']['maximum_wrist_tilt_degrees'], 5)
            self.assertTrue(runner.context['ugc_motion_bounds']['forearm_stationary'])
            value['existing_prompt'] = 'One small head nod, then return.'
            worker.write_prompt(runner, 'fixture', value, path)
            self.assertEqual(runner.context['ugc_motion_bounds']['profile'], 'head_shoulders')
            self.assertTrue(runner.context['ugc_motion_bounds']['hands_outside_frame'])
            self.assertNotIn('maximum_wrist_tilt_degrees', runner.context['ugc_motion_bounds'])
            value['shopping_motion_policy'] = None
            worker.write_prompt(runner, 'fixture', value, path)
            self.assertNotIn('ugc_motion_bounds', runner.context)
            value['shopping_motion_policy'] = {'preferred_motion': 'eyes_only'}
            worker.write_prompt(runner, 'fixture', value, path)
            self.assertNotIn('ugc_motion_bounds', runner.context)

    def test_ready_writes_only_job_result(self):
        store = Store()
        with patch.object(worker, 'write_prompt', return_value={'prompt': 'candidate'}):
            self.assertTrue(worker.process_one(store, runner=object(), downloader=lambda *_: Path('fixture.png')))
        self.assertEqual(store.row['metadata']['state'], 'ready')
        self.assertEqual(store.row['metadata']['result']['prompt'], 'candidate')
        self.assertTrue(all('metadata' in row for row in store.writes))

    def test_changed_scene_and_lost_claim_do_not_write_a_prompt(self):
        store = Store(); store.revision = 'new'
        with patch.object(worker, 'write_prompt') as write:
            worker.process_one(store, runner=object())
            write.assert_not_called()
        self.assertEqual(store.row['metadata']['state'], 'stale')
        store = Store(); store.claimable = False
        self.assertFalse(worker.process_one(store, runner=object()))

    def test_change_during_writing_preserves_old_result_and_marks_stale(self):
        store = Store()
        def write(*args):
            store.revision = 'new'
            return {'prompt': 'must not publish'}
        with patch.object(worker, 'write_prompt', side_effect=write):
            worker.process_one(store, runner=object(), downloader=lambda *_: Path('fixture.png'))
        self.assertEqual(store.row['metadata']['state'], 'stale')
        self.assertNotIn('result', store.row['metadata'])

    def test_validation_failure_is_not_a_template_success_and_execution_retries_are_bounded(self):
        store = Store()
        with patch.object(worker, 'write_prompt', side_effect=ValueError('cannot inspect source')):
            worker.process_one(store, runner=object(), downloader=lambda *_: Path('fixture.png'))
        self.assertEqual(store.row['metadata']['state'], 'failed')
        self.assertNotIn('result', store.row['metadata'])
        store = Store()
        with patch.object(worker, 'write_prompt', side_effect=RuntimeError('CLI interruption')):
            worker.process_one(store, runner=object(), downloader=lambda *_: Path('fixture.png'))
            self.assertEqual(store.row['metadata']['state'], 'queued')
            store.row['metadata'].update(attempts=2, next_attempt_at=0)
            worker.process_one(store, runner=object(), downloader=lambda *_: Path('fixture.png'))
        self.assertEqual(store.row['metadata']['state'], 'failed')

    def test_rejects_uncertain_or_invalid_model_output(self):
        with self.assertRaises(ValueError):
            worker.validate_result({**candidate(), 'can_write': False}, spec())
        with self.assertRaises(ValueError):
            worker.validate_result({**candidate(), 'prompt': 'arbitrary filler ' * 10}, spec())

    def test_source_refusal_preserves_actual_reasons_without_publishing_a_prompt(self):
        raw = {'can_write': False, 'prompt': '', 'source_observation': 'Visible elbow has an ambiguous connection.',
               'limitations': ['The visible arm connection needs source review.']}
        with self.assertRaises(worker.PromptCannotWrite) as issue:
            worker.validate_result(raw, spec())
        store = Store()
        with patch.object(worker, 'write_prompt', side_effect=issue.exception):
            worker.process_one(store, runner=object(), downloader=lambda *_: Path('fixture.png'))
        self.assertEqual(store.row['metadata']['state'], 'failed')
        self.assertEqual(store.row['metadata']['validation']['limitations'], raw['limitations'])
        self.assertEqual(store.row['metadata']['validation']['source_observation'], raw['source_observation'])
        self.assertNotIn('result', store.row['metadata'])

    def test_downloaded_pixels_must_match_the_frozen_source_hash(self):
        from PIL import Image
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / 'fixture.png'
            Image.new('RGB', (32, 32), '#884455').save(source)
            frozen = spec()
            frozen['source']['sha256'] = hashlib.sha256(source.read_bytes()).hexdigest()
            def download(_ref, target):
                target.write_bytes(source.read_bytes())
            with patch('worker.ae_highlight_worker._download_gcs_file', side_effect=download):
                result = worker.download_source(frozen, Path(directory) / 'download')
                self.assertEqual(result.read_bytes(), source.read_bytes())
                frozen['source']['sha256'] = '0' * 64
                with self.assertRaises(ValueError):
                    worker.download_source(frozen, Path(directory) / 'bad-hash')


if __name__ == '__main__':
    unittest.main()

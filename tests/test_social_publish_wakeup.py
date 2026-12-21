import unittest
from unittest.mock import patch, Mock
import requests
from worker.social_publish_wakeup import notify_committed_final


class FinalPublishWakeupTests(unittest.TestCase):
    def test_fixed_destination_and_bounded_authenticated_wakeup(self):
        with patch.dict('os.environ', {'WEBTOON_REVIEW_WORKER_TOKEN': 'test-only'}), patch('worker.social_publish_wakeup.requests.post', return_value=Mock(status_code=202)) as post:
            self.assertTrue(notify_committed_final('qa-job'))
            args, kwargs = post.call_args
            self.assertEqual(args[0], 'https://studio.airing.work/api/worker/social-publishing')
            self.assertEqual(kwargs['json'], {'job_id': 'qa-job'})
            self.assertEqual(kwargs['timeout'], 10)
            self.assertFalse(kwargs['allow_redirects'])

    def test_missing_token_or_transport_failure_never_fails_production(self):
        with patch.dict('os.environ', {'WEBTOON_REVIEW_WORKER_TOKEN': ''}), patch('worker.social_publish_wakeup.requests.post') as post:
            self.assertFalse(notify_committed_final('qa-job'))
            post.assert_not_called()
        with patch.dict('os.environ', {'WEBTOON_REVIEW_WORKER_TOKEN': 'test-only'}), patch('worker.social_publish_wakeup.requests.post', side_effect=requests.Timeout):
            self.assertFalse(notify_committed_final('qa-job'))

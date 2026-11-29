import unittest
from unittest.mock import patch, Mock
from worker.script_web_bridge import valid_path, execute, console_document

class ScriptWebBridgeTests(unittest.TestCase):
    def test_only_loopback_console_paths(self):
        for path in ['/', '/health', '/api/jobs/123?local_token=web-bridge', '/assets/app.js?v=1']:
            self.assertTrue(valid_path(path), path)
        for path in ['https://example.com/api/status', '//example.com/api/status', '/api/../secret', '/etc/passwd', '/api/a\\b', '/api/a\nb']:
            self.assertFalse(valid_path(path), path)

    @patch('worker.script_web_bridge.requests.request')
    def test_token_stays_on_worker(self, request):
        response = Mock(content=b'{"url":"?local_token=secret-local-token"}', text='{"url":"?local_token=secret-local-token"}', status_code=200, headers={'content-type':'application/json'})
        request.return_value = response
        result = execute({'path':'/api/status?local_token=web-bridge','method':'GET'}, 'http://127.0.0.1:3003', 'secret-local-token')
        self.assertNotIn('secret-local-token', result['body'])
        self.assertIn('web-bridge', result['body'])
        self.assertEqual(request.call_args.args[1], 'http://127.0.0.1:3003/api/status?local_token=secret-local-token')

    @patch('worker.script_web_bridge.requests.get')
    def test_console_scripts_run_after_body(self, get):
        def reply(url, **_):
            value = '<html><head><script src="/assets/app.js" defer></script></head><body><main id="target"></main></body></html>' if url.endswith('/') else 'document.getElementById("target");'
            return Mock(text=value, raise_for_status=lambda:None)
        get.side_effect = reply
        html = console_document('http://127.0.0.1:3003','secret')
        self.assertNotIn('src="/assets/app.js"', html)
        self.assertGreater(html.index('<script>'), html.index('<main'))

if __name__ == '__main__':
    unittest.main()

from worker.local_media_supervisor import queue_poll_delay

def test_idle_scans_are_at_most_once_per_minute_and_active_handoffs_stay_fast():
    assert queue_poll_delay(10, idle=True) == 60
    assert queue_poll_delay(10) == 10
    assert queue_poll_delay(120, idle=True) == 120

def test_connection_errors_back_off_and_cap_without_zero_delay():
    assert [queue_poll_delay(10, failures=i) for i in range(1, 8)] == [30, 60, 120, 240, 300, 300, 300]
    assert queue_poll_delay(10, failures=0, idle=True) == 60

def test_idle_scene_probe_uses_only_the_individual_scene_queue(monkeypatch):
    import requests
    from worker.local_media_supervisor import pending_roles
    calls = []
    class Empty:
        def raise_for_status(self): pass
        def json(self): return []
    def get(url, **options):
        calls.append((url, options['params']))
        return Empty()
    monkeypatch.setenv('SUPABASE_URL', 'https://example.invalid')
    monkeypatch.setenv('SUPABASE_SERVICE_ROLE_KEY', 'fixture')
    monkeypatch.setattr(requests, 'get', get)
    assert pending_roles(scene_only=True) == []
    assert len(calls) == 1
    assert calls[0][1]['metadata->>kind'] == 'eq.wuxia_scene_ae'
    assert calls[0][1]['limit'] == '1'

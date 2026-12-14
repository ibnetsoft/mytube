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
    monkeypatch.setattr(requests.Session,'get',staticmethod(get))
    monkeypatch.setattr(requests.Session,'post',lambda self,url,**kw: Empty())
    assert pending_roles(scene_only=True) == []
    assert len(calls) == 1
    assert calls[0][1]['metadata->>kind'] == 'eq.wuxia_scene_ae'
    assert calls[0][1]['limit'] == '1'

def test_read_probes_keep_discovered_work_and_bound_retries(monkeypatch):
    import requests,pytest
    from worker import local_media_supervisor as media
    monkeypatch.setenv('NEXT_PUBLIC_SUPABASE_URL','https://example.invalid')
    monkeypatch.setenv('SUPABASE_SERVICE_ROLE_KEY','fixture')
    monkeypatch.setattr(media.time,'sleep',lambda delay:None)
    calls=[]
    class Ready:
        def raise_for_status(self):pass
        def json(self):return True
    def post(self,url,**kw):
        assert url.endswith('/rpc/std_story_supervision_pending')
        calls.append(self)
        if len(calls)==1:raise requests.exceptions.SSLError('EOF')
        return Ready()
    def get(self,url,**kw):
        calls.append(self)
        raise requests.Timeout()
    monkeypatch.setattr(requests.Session,'get',get)
    monkeypatch.setattr(requests.Session,'post',post)
    issues=[]
    assert media.pending_roles(issues=issues)==['story_supervision']
    assert issues==['Timeout','Timeout']
    assert len(calls)==5 and len(set(calls))==1
    calls.clear()
    monkeypatch.setattr(requests.Session,'post',get)
    with pytest.raises(requests.Timeout):media.pending_roles()
    assert len(calls)==4

def test_failed_probe_does_not_hide_next_queue_or_retry_denials(monkeypatch):
    import requests,pytest
    from worker import local_media_supervisor as media
    monkeypatch.setenv('NEXT_PUBLIC_SUPABASE_URL','https://example.invalid')
    monkeypatch.setenv('SUPABASE_SERVICE_ROLE_KEY','fixture')
    monkeypatch.setattr(media.time,'sleep',lambda delay:None)
    calls=[]
    def probe(self,url,**kw):
        calls.append(url)
        response=requests.Response()
        response.status_code=status if '/rpc/' in url else 200
        response._content=b'[{"id":"active"}]'
        return response
    monkeypatch.setattr(requests.Session,'get',probe)
    monkeypatch.setattr(requests.Session,'post',probe)
    status=503
    assert media.pending_roles(scene_only=True)==['scene_ae']
    assert len(calls)==3
    for status in (401,403,429):
        calls.clear()
        with pytest.raises(requests.HTTPError):media.pending_roles()
        assert len(calls)==1

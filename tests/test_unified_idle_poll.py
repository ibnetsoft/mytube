from worker.unified_server.service import Server


def test_idle_claim_backoff_keeps_heartbeat_and_pending_work_responsive(tmp_path, monkeypatch):
    import worker.unified_server.service as service
    clock=[100.0]
    monkeypatch.setattr(service.time,'monotonic',lambda:clock[0])
    class Store:
        calls=[]
        pending=[]
        def request(self,method,path,**kw):
            self.calls.append(path)
            return (self.pending if path.endswith('_queue') else None),None
    store=Store();server=Server(tmp_path,tmp_path,store=store,connect=True,poll=5)
    server._caps={}
    server.tick();assert server.next_poll==110
    clock[0]=110;server.tick();assert server.next_poll==125
    clock[0]=115;server.last_contact=0;server.tick()
    assert store.calls[-1]=='rpc/std_execution_server_heartbeat'
    store.pending=[{'id':'one','owner_email':'owner@example.invalid','message':'command','mode':'chat','created_at':'now'}]
    clock[0]=125;server.tick();assert server.next_poll==130
    server.resume();assert server.next_poll==0
    server.journal.close()

"""Central Native recovery must report the original lease, without a local re-render."""
import sys,time,threading
from pathlib import Path
from unittest.mock import Mock
import pytest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'worker'))

@pytest.fixture
def store(tmp_path,monkeypatch):
 import job_store
 monkeypatch.setattr(job_store,'JOB_DB_PATH',tmp_path/'jobs.db')
 monkeypatch.setattr(job_store,'_local',threading.local())
 job_store.init_db()
 return job_store

@pytest.mark.parametrize('job_type',['render_air_motion','render_video'])
def test_abandoned_remote_native_job_enters_failure_outbox_without_local_retry(store,job_type):
 jid=store.create_from_remote_claim('remote-native',job_type,{'original':'preserved'},100,'lease','claimed-instance',time.time()+300)
 result=store.mark_abandoned_and_recover(store.get_job(jid))
 assert result['status']=='FAILED'
 assert result['retry_count']==result['max_retries']==0
 assert result['payload']=={'original':'preserved'} and not result['output_path']
 assert result['remote_ack_status']=='pending'
 assert [x['job_id']for x in store.list_pending_remote_acks()]==[jid]

def test_abandoned_local_native_job_does_not_enter_remote_outbox(store):
 jid=store.submit_job('render_air_motion',{},max_retries=0)
 store.claim_next_job(['render_air_motion'],123)
 result=store.mark_abandoned_and_recover(store.get_job(jid))
 assert result['status']=='FAILED'and result['remote_ack_status']is None
 assert store.list_pending_remote_acks()==[]

@pytest.mark.parametrize('success',[True,False])
def test_outbox_preserves_the_claimed_instance_after_manager_restart(monkeypatch,success):
 import render_worker as worker
 monkeypatch.setattr(worker,'WORKER_INSTANCE_ID','new-manager-instance')
 complete=Mock();failed=Mock();acked=Mock()
 monkeypatch.setattr(worker.central_client,'complete_job',complete)
 monkeypatch.setattr(worker.central_client,'fail_job',failed)
 monkeypatch.setattr(worker.job_store,'mark_remote_acked',acked)
 job={'job_id':'local','remote_job_id':'remote','source':'central_server','job_type':'render_air_motion','worker_instance_id':'claimed-instance','lease_id':'original-lease','payload':{'native_result':{'contract':'air_motion_output/v1'}}}
 worker._report_remote_outcome(job,Mock(),success=success,output_ref='owned-result',error_code='owned-failure')
 call=(complete if success else failed).call_args
 assert call.args[:4]==('remote','original-lease','claimed-instance','local')
 acked.assert_called_once_with('local')

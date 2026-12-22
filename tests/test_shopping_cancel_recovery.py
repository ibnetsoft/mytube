import copy,uuid
from worker.shopping_cancel_recovery import reconcile_cancelled_reservation


def fixture():
 rid='11111111-1111-4111-8111-111111111111';jid=uuid.uuid5(uuid.UUID(rid),'shopping-plan').hex
 job={'id':jid,'worker_id':'shopping-worker','ai_chat_request_id':rid,'ai_chat_attempt':1,'ai_chat_owner':'qa@example.invalid','status':'running','storage_revision':14}
 bundle={'job':job,'candidate':{'script':'preserved','images':['original']}}
 request={'state':'cancelled','attempt':1,'runtime':{'tasks':{rid:{'_execution_stopped':True}}}}
 class Store:
  saves=[]
  def request(self,method,table,params):
   assert params['limit']=='1'
   if table=='script_worker_jobs':assert params['worker_id']=='eq.shopping-worker';return [{'id':jid,'job_record':copy.deepcopy(job)}],None
   assert params['owner_email']=='eq.qa@example.invalid';return [copy.deepcopy(request)],None
  def get(self,identity):assert identity==jid;return copy.deepcopy(bundle)
  def save(self,value):self.saves.append(copy.deepcopy(value));assert value['job']['storage_revision']==14;return 15
 return Store(),job,bundle,request,{'id':'new-job','worker_id':'shopping-worker'},{'owner_email':'qa@example.invalid'},rid


def test_acknowledged_cancelled_shopping_child_is_reconciled_using_existing_cas_without_changing_candidate():
 store,prior,bundle,request,job,record,rid=fixture()
 assert reconcile_cancelled_reservation(store,job,record)
 assert store.saves[0]['job']['status']=='interrupted'
 assert store.saves[0]['candidate']==bundle['candidate']


def test_active_unacknowledged_changed_attempt_and_other_owner_are_preserved():
 for change in ['active','not-stopped','changed-attempt','other-owner']:
  store,prior,bundle,request,job,record,rid=fixture();store.saves=[]
  if change=='active':request['state']='working'
  if change=='not-stopped':request['runtime']['tasks'][rid]['_execution_stopped']=False
  if change=='changed-attempt':request['attempt']=2
  if change=='other-owner':prior['ai_chat_owner']='other@example.invalid'
  assert not reconcile_cancelled_reservation(store,job,record)
  assert not store.saves

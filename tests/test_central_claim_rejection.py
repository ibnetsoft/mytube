import ast
import importlib.util
import sys
import types
from pathlib import Path
import pytest

ROOT=Path(__file__).resolve().parents[1]

def client(monkeypatch,status=400,detail='no overlapping job_type between token and request',error='invalid_request'):
    fake=types.ModuleType('requests');fake.RequestException=RuntimeError;calls=[]
    class Response:
        status_code=status;content=b'{}';headers={'content-type':'application/json'};text='redacted-test-response'
        def json(self):return {'error':error,'detail':detail}
        def raise_for_status(self):
            if status>=400:raise ValueError('HTTP error')
    fake.request=lambda *a,**k:(calls.append((a,k)) or Response())
    monkeypatch.setitem(sys.modules,'requests',fake)
    dotenv=types.ModuleType('dotenv');dotenv.dotenv_values=lambda *a,**k:{};dotenv.load_dotenv=lambda *a,**k:None
    monkeypatch.setitem(sys.modules,'dotenv',dotenv)
    isolated=types.ModuleType('isolated_package');isolated.active=lambda:False
    monkeypatch.setitem(sys.modules,'isolated_package',isolated)
    native=types.ModuleType('air_motion_native');native.capabilities=lambda:{}
    monkeypatch.setitem(sys.modules,'air_motion_native',native)
    spec=importlib.util.spec_from_file_location('test_claim_client',ROOT/'worker/central_client.py');mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
    return mod,calls

@pytest.mark.parametrize('detail',['no overlapping job_type between token and request','worker_instance_id is required'])
def test_known_claim_configuration_is_terminal_and_does_not_retry_http(monkeypatch,detail):
    mod,calls=client(monkeypatch,detail=detail)
    with pytest.raises(mod.ClaimConfigurationError):mod.claim_job('worker','instance',['render_video'])
    assert len(calls)==1

def test_other_bad_requests_and_auth_keep_their_existing_error_classes(monkeypatch):
    mod,_=client(monkeypatch,detail='unrecognized failure')
    with pytest.raises(ValueError):mod.claim_job('worker','instance',['render_video'])
    mod,_=client(monkeypatch,status=401)
    with pytest.raises(mod.AuthError):mod.claim_job('worker','instance',['render_video'])

def test_valid_claim_keeps_authenticated_narrowing_and_exact_lease_result(monkeypatch):
    mod,calls=client(monkeypatch,status=200)
    expected={'job_id':'job-one','job_type':'render_video','lease_id':'lease-one','attempt_number':2,'lease_expires_at':1798020000}
    def send(*args,**kwargs):
        calls.append((args,kwargs))
        return types.SimpleNamespace(status_code=200,content=b'{}',headers={'content-type':'application/json'},json=lambda:expected,raise_for_status=lambda:None)
    mod.requests.request=send
    assert mod.claim_job('worker','instance',['render_video'])==expected
    assert calls[0][1]['json']['allowed_job_types']==['render_video']

def test_renderer_pauses_rejected_remote_claims_and_keeps_local_job_processing(monkeypatch):
    # Load only the claim function: importing the actual renderer starts native
    # media dependencies. Its claim/queue contract is exercised without them.
    tree=ast.parse((ROOT/'worker/render_worker.py').read_text(encoding='utf-8'))
    fn=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='_try_remote_claim')
    mod,calls=client(monkeypatch)
    class Logger:
        def error(self,*args):pass
    env={'_next_remote_claim_at':0,'_remote_claim_disabled_reason':None,'time':types.SimpleNamespace(time=lambda:1000),'central_client':mod,'WORKER_ID':'worker','WORKER_INSTANCE_ID':'instance','SUPPORTED_JOB_TYPES':['render_video'],'logger':Logger(),'REMOTE_CLAIM_RETRY_SECONDS':60}
    exec(compile(ast.Module(body=[fn],type_ignores=[]),'<claim>','exec'),env)
    assert env['_try_remote_claim']() is None
    for _ in range(10):assert env['_try_remote_claim']() is None
    assert len(calls)==1 and env['_remote_claim_disabled_reason']
    run=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='run_forever')
    source=ast.unparse(run)
    assert 'job_store.claim_next_queued_job' in source or 'job_store.claim_next_job' in source

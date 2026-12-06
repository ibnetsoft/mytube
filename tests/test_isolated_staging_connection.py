import importlib.util,json,sys
from pathlib import Path
import pytest
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'worker'))
import isolated_connection as c
spec=importlib.util.spec_from_file_location('staging_builder',ROOT/'scripts/build_air_worker_isolated.py');b=importlib.util.module_from_spec(spec);spec.loader.exec_module(b)

def config(mode='loopback'):
 d={'contract':'air_worker_test_connection/v1','distribution_allowed':False,'mode':mode,'central_origin':'http://127.0.0.1:43029','storage_origin':'http://127.0.0.1:43030','credential_file':'central-token.dpapi','worker_id':'test-worker'}
 if mode=='staging':d.update(central_origin='https://isolated-preview.vercel.app',storage_origin='https://abcdefghijklmnopqrst.supabase.co',supabase_project_ref='abcdefghijklmnopqrst',production_supabase_ref='zyxwvutsrqponmlkjihg',production_origins=['https://mytube.vercel.app'],execution_approved=True)
 return d

def test_offline_is_default(tmp_path):assert c.load(tmp_path,(43027,43028))is None

def test_loopback_cannot_use_external_or_manager_ports():
 assert c.validate(config(),(43027,43028))
 for value in ['https://mytube.vercel.app','http://127.0.0.1:43027','http://localhost:43029']:
  d=config();d['central_origin']=value
  with pytest.raises(ValueError):c.validate(d,(43027,43028))

@pytest.mark.parametrize('field,value',[('execution_approved',False),('production_supabase_ref','abcdefghijklmnopqrst'),('central_origin','https://mytube.vercel.app'),('storage_origin','https://zyxwvutsrqponmlkjihg.supabase.co'),('credential_file','../operating.dpapi')])
def test_cloud_configuration_fails_closed(field,value):
 d=config('staging');d[field]=value
 with pytest.raises(ValueError):c.validate(d)

def test_cloud_dns_is_pinned_and_nonpublic_addresses_refused():
 d=config('staging');origins=c.validate(d)
 with pytest.raises(ValueError):c.addresses({'origins':origins},lambda *a,**k:[(2,1,6,'',('127.0.0.1',443))])
 assert c.addresses({'origins':origins},lambda *a,**k:[(2,1,6,'',('8.8.8.8',443))])=={('8.8.8.8',443)}

def test_external_builder_requires_a_new_dedicated_root(tmp_path,monkeypatch):
 monkeypatch.setattr(b,'ROOT',tmp_path/'checkout')
 for target in [tmp_path/'build',tmp_path/'AIR-Motion-Staging-owned/operating']:
  with pytest.raises(ValueError):b.validate_output(target,True)
 target=tmp_path/'AIR-Motion-Staging-owned/build';assert b.validate_output(target,True)==target.resolve()
 target.mkdir(parents=True)
 with pytest.raises(ValueError):b.validate_output(target,True)

@pytest.mark.parametrize('secret',['S'*43,'ab'*32])
def test_connection_uses_the_actual_opaque_token_contract_without_logging_it(tmp_path,secret):
 import win32crypt
 d=config();(tmp_path/'test-connection.json').write_text(json.dumps(d))
 token='awt_isolatedTest_'+secret
 (tmp_path/'central-token.dpapi').write_bytes(win32crypt.CryptProtectData(token.encode(),None,None,None,None,0))
 assert c.load(tmp_path,(43027,43028))['token']==token

def test_loopback_cannot_load_an_operating_worker_credential(tmp_path):
 import win32crypt
 (tmp_path/'test-connection.json').write_text(json.dumps(config()))
 (tmp_path/'central-token.dpapi').write_bytes(win32crypt.CryptProtectData(('awt_bridgeToken1_'+'x'*43).encode(),None,None,None,None,0))
 with pytest.raises(ValueError,match='synthetic'):c.load(tmp_path,(43027,43028))

def test_offline_isolation_does_not_allow_remote_claim_from_environment(monkeypatch):
 import isolated_package as package
 monkeypatch.setattr(package,'_ACTIVE',{'home':'owned-test'})
 monkeypatch.setenv('AIRWORKER_CENTRAL_SERVER_URL','https://mytube.vercel.app')
 assert package.remote_claim_allowed()is False
 monkeypatch.setattr(package,'_ACTIVE',{'verified_central_connection':True})
 assert package.remote_claim_allowed()is True
 monkeypatch.setattr(package,'_ACTIVE',None)
 assert package.remote_claim_allowed()is True

def test_validated_connection_does_not_read_legacy_dotenv_credentials(tmp_path):
 import subprocess,os,win32crypt
 (tmp_path/'isolated-package.json').write_text(json.dumps({'contract':'air_worker_isolated_package/v1','distribution_allowed':False,'local_api_port':43027,'dashboard_port':43028}))
 home=tmp_path/'isolated-data';home.mkdir();d=config();(home/'test-connection.json').write_text(json.dumps(d));token='awt_isolatedTest_'+'X'*43
 (home/'central-token.dpapi').write_bytes(win32crypt.CryptProtectData(token.encode(),None,None,None,None,0))
 (home/'.env').write_text('AIRWORKER_CENTRAL_SERVER_URL=https://operating.invalid\nAIRWORKER_TOKEN=must-not-load\n')
 code="import sys;sys.path.insert(0,sys.argv[1]);import isolated_package as p;p.activate(sys.argv[2]);import central_client as c;assert c.CENTRAL_SERVER_URL=='http://127.0.0.1:43029';assert c.WORKER_TOKEN.startswith('awt_isolatedTest_');assert p.remote_claim_allowed();print('PASS validated connection; dotenv ignored')"
 run=subprocess.run([sys.executable,'-X','utf8','-c',code,str(ROOT/'worker'),str(tmp_path)],cwd=tmp_path,capture_output=True,text=True,env={k:v for k,v in os.environ.items()if k not in ['PYTHONPATH','PYTHONHOME']})
 assert run.returncode==0,run.stderr
 assert 'must-not-load'not in run.stdout

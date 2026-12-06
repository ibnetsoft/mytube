import json
import os
from pathlib import Path
import subprocess
import sys

import pytest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'worker'))
import isolated_package


def test_ordinary_worker_keeps_its_roles_and_mutex(monkeypatch):
    monkeypatch.setattr(isolated_package,'_ACTIVE',None)
    roles=('render_worker','hermes_worker','local_api')
    assert isolated_package.selected_roles(roles) is roles
    assert isolated_package.mutex_name('Global\\AIRWorker_Manager_SingleInstance')=='Global\\AIRWorker_Manager_SingleInstance'


def test_test_roles_never_expand_the_existing_profile(monkeypatch):
    monkeypatch.setattr(isolated_package,'_ACTIVE',{'test_roles':['hermes_worker']})
    with pytest.raises(RuntimeError):isolated_package.selected_roles(('render_worker','local_api'))


def test_isolated_manager_mutex_is_home_bound(monkeypatch):
    monkeypatch.setattr(isolated_package,'_ACTIVE',{'home':'owned-test-home'})
    name=isolated_package.mutex_name('Global\\AIRWorker_Manager_SingleInstance')
    assert name.startswith('Local\\AIRWorker_Isolated008A_')
    assert name==isolated_package.mutex_name('anything')


def test_marked_package_rejects_network_secrets_and_foreign_database(tmp_path):
    marker={'contract':'air_worker_isolated_package/v1','distribution_allowed':False,'local_api_port':43027,'dashboard_port':43028}
    (tmp_path/'isolated-package.json').write_text(json.dumps(marker),encoding='utf-8')
    source=Path(__file__).resolve().parents[1]/'worker'
    code="""import json,os,socket,sqlite3,sys
from pathlib import Path
sys.path.insert(0,sys.argv[1])
import isolated_package
data=isolated_package.activate(sys.argv[2])
assert 'OPENAI_API_KEY' not in os.environ
assert os.environ['AIRWORKER_CENTRAL_SERVER_URL']=='http://127.0.0.1:9'
# The Windows event loop requires a process-owned ephemeral socketpair.
import asyncio
with asyncio.Runner() as runner:
 async def local_task():return 'owned event loop works'
 assert runner.run(local_task())=='owned event loop works'
left,right=socket.socketpair();left.sendall(b'owned');assert right.recv(5)==b'owned';left.close();right.close()
for host,port in [('example.invalid',443),('127.0.0.1',9)]:
 try:socket.create_connection((host,port),timeout=.1)
 except PermissionError:pass
 else:raise AssertionError('Unowned network access was allowed')
file=Path(data['root']).parent/'unowned-test-db.sqlite'
try:sqlite3.connect(file)
except PermissionError:pass
else:raise AssertionError('Foreign database was allowed')
assert not file.exists()
db=sqlite3.connect(Path(data['home'])/'owned.sqlite');db.close()
print(json.dumps({'passed':True,'home':data['home']}))
"""
    env=dict(os.environ,OPENAI_API_KEY='fixture-secret-must-not-inherit')
    result=subprocess.run([sys.executable,'-X','utf8','-c',code,str(source),str(tmp_path)],env=env,capture_output=True,text=True)
    assert result.returncode==0,result.stderr
    assert json.loads(result.stdout)['passed'] is True


def test_missing_marker_cannot_unlock_a_test_runtime(tmp_path,monkeypatch):
    (tmp_path/'runtime').mkdir();(tmp_path/'runtime/motion-runtime.json').write_text('{}')
    monkeypatch.setattr(isolated_package,'_ACTIVE',None)
    with pytest.raises(RuntimeError,match='marker missing'):isolated_package.activate(tmp_path)


def ordinary_marker(root):
    import hashlib
    (root/'runtime').mkdir()
    runtime=root/'runtime/motion-runtime.json';runtime.write_text('{}')
    (root/'air-worker-package.json').write_text(json.dumps({'contract':'air_worker_pilot_package/v1','mode':'internal_pilot','distribution_allowed':False,'runtime_sha256':hashlib.sha256(runtime.read_bytes()).hexdigest()}))

def test_separately_frozen_ordinary_runtime_keeps_existing_roles(tmp_path,monkeypatch):
    ordinary_marker(tmp_path)
    monkeypatch.setattr(isolated_package,'_ACTIVE',None)
    monkeypatch.setattr(sys,'_air_worker_ordinary_build',True,raising=False)
    monkeypatch.setattr(sys,'_air_worker_isolated_build',False,raising=False)
    assert isolated_package.activate(tmp_path) is None
    roles=('render_worker','hermes_worker','local_api')
    assert isolated_package.selected_roles(roles) is roles

def test_source_or_isolated_build_cannot_forge_ordinary_package(tmp_path,monkeypatch):
    ordinary_marker(tmp_path)
    monkeypatch.setattr(isolated_package,'_ACTIVE',None)
    with pytest.raises(RuntimeError,match='marker missing'):isolated_package.activate(tmp_path)
    monkeypatch.setattr(sys,'_air_worker_ordinary_build',True,raising=False)
    monkeypatch.setattr(sys,'_air_worker_isolated_build',True,raising=False)
    with pytest.raises(RuntimeError,match='marker missing'):isolated_package.activate(tmp_path)

def test_ordinary_runtime_manifest_tampering_stays_blocked(tmp_path,monkeypatch):
    ordinary_marker(tmp_path)
    monkeypatch.setattr(isolated_package,'_ACTIVE',None)
    monkeypatch.setattr(sys,'_air_worker_ordinary_build',True,raising=False)
    (tmp_path/'runtime/motion-runtime.json').write_text('{"changed":true}')
    with pytest.raises(RuntimeError,match='marker missing'):isolated_package.activate(tmp_path)

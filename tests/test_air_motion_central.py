"""No live services: central clock/transport negative regressions."""
import hashlib
import os
import sys
from pathlib import Path
from unittest.mock import Mock
import pytest


def test_existing_native_worker_accepts_the_private_project_bucket_and_reports_its_transport(monkeypatch):
    import air_motion_native as native
    monkeypatch.setattr(native, 'enabled', lambda: True)
    monkeypatch.setattr(native, 'runtime_errors', lambda: [])
    value = {'contract': 'air_motion_job/v1', 'renderer': native.RENDERER, 'qualification': 'reviewed_sources',
             'project_id': 'project', 'plan_sha256': 'a' * 64, 'bundle_sha256': 'b' * 64,
             'bundle': {'storage_bucket': 'std-project-assets',
                        'storage_path': 'std-projects/project/air-motion/inputs/' + 'a' * 64 + '/' + 'b' * 64 + '.zip'}}
    assert native.payload({'job_type': native.JOB_TYPE, 'payload': value}) == value
    assert 'supabase-private-assets/v1' in native.capabilities()['air_motion']['transports']
    with pytest.raises(native.PermissionDenied):
        native.payload({'job_type': native.JOB_TYPE, 'payload': {**value, 'bundle': {**value['bundle'], 'storage_bucket': 'downloads'}}})
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'worker'))
import air_motion_native as native
import air_motion_transport as transport
import central_client

def test_postgres_iso_lease_is_normalized_to_the_existing_epoch_clock():
    assert central_client.lease_epoch('2026-12-06T00:00:00+00:00')==central_client.lease_epoch('2026-12-06T00:00:00Z')
    assert central_client.lease_epoch(1796515200)==1796515200
    for bad in [True,None,float('nan'),0,'2026-12-06T00:00:00']:
        with pytest.raises((ValueError,TypeError)):central_client.lease_epoch(bad)

def test_production_native_is_opt_in_and_rejects_local_or_fixture_payload(monkeypatch):
    monkeypatch.setattr(native,'runtime_errors',lambda:[])
    monkeypatch.delenv('AIR_MOTION_ISOLATED_TEST',raising=False)
    monkeypatch.setenv('AIRWORKER_CENTRAL_SERVER_URL','https://central.example.test')
    monkeypatch.setenv('AIRWORKER_STORAGE_ORIGIN','https://storage.example.test')
    monkeypatch.delenv('AIR_MOTION_CENTRAL_ENABLED',raising=False)
    assert not native.enabled()
    monkeypatch.setenv('AIR_MOTION_CENTRAL_ENABLED','1');assert native.enabled()
    p={'contract':'air_motion_job/v1','renderer':native.RENDERER,'project_id':'owned','plan_sha256':'a'*64,'bundle_sha256':'b'*64,'qualification':'reviewed_sources','bundle':{'storage_bucket':'content-assets','storage_path':f"std-projects/owned/air-motion/inputs/{'a'*64}/{'b'*64}.zip"}}
    assert native.payload({'job_type':native.JOB_TYPE,'payload':p})==p
    p['bundle']['storage_path']=p['bundle']['storage_path'].replace('/owned/','/foreign/')
    with pytest.raises(native.PermissionDenied):native.payload({'job_type':native.JOB_TYPE,'payload':p})
    p['bundle']={'local_path':'input.zip'}
    with pytest.raises(native.PermissionDenied):native.payload({'job_type':native.JOB_TYPE,'payload':p})

def test_signed_storage_url_is_exact_origin_https_and_never_redirected(monkeypatch):
    monkeypatch.setenv('AIRWORKER_STORAGE_ORIGIN','https://storage.example.test')
    assert transport._url('https://storage.example.test/private?token=short-lived')
    for value in ['https://other.example.test/private','http://storage.example.test/private','https://user:password@storage.example.test/private','https://storage.example.test/private#fragment']:
        with pytest.raises(ValueError):transport._url(value)

def test_bundle_download_uses_existing_authenticated_claim_without_leaking_worker_token(monkeypatch,tmp_path):
    monkeypatch.setenv('AIRWORKER_STORAGE_ORIGIN','https://storage.example.test')
    content=b'actual bounded bytes';expected=hashlib.sha256(content).hexdigest()
    job={'source':'central_server','remote_job_id':'job','lease_id':'lease','worker_instance_id':'instance'}
    call=Mock(return_value={'signed_url':'https://storage.example.test/object?token=temporary','sha256':expected})
    monkeypatch.setattr(central_client,'_request',call)
    response=Mock(status_code=200,headers={'Content-Length':str(len(content))});response.__enter__=Mock(return_value=response);response.__exit__=Mock(return_value=False);response.iter_content=Mock(return_value=[content])
    download=Mock(return_value=response);monkeypatch.setattr(transport.requests,'get',download)
    out=transport.download_bundle(job,{'bundle_sha256':expected},tmp_path)
    assert out.read_bytes()==content
    assert call.call_args.args[1]=='/api/internal/worker/jobs/job/motion-transfer'
    assert call.call_args.args[2]=={'action':'download','lease_id':'lease','worker_instance_id':'instance'}
    assert 'headers' not in download.call_args.kwargs
    assert download.call_args.kwargs['allow_redirects'] is False
    with pytest.raises(ValueError,match='SHA'):transport.download_bundle(job,{'bundle_sha256':'f'*64},tmp_path)

def test_foreign_or_noncentral_job_cannot_request_signed_transfer(monkeypatch):
    call=Mock();monkeypatch.setattr(central_client,'_request',call)
    with pytest.raises(ValueError):transport.transfer({'source':'local_fixture'},'download')
    call.assert_not_called()

def test_bad_claim_fails_the_owned_job_without_crashing_the_worker(monkeypatch,tmp_path):
    import job_store,worker_config
    import threading
    monkeypatch.setattr(job_store,'JOB_DB_PATH',tmp_path/'jobs.sqlite')
    monkeypatch.setattr(job_store,'_local',threading.local())
    monkeypatch.setattr(worker_config,'TEMP_DIR',tmp_path)
    monkeypatch.setattr(native,'runtime_errors',lambda:[])
    monkeypatch.setenv('AIR_MOTION_ISOLATED_TEST','1');monkeypatch.setenv('AIRWORKER_CENTRAL_SERVER_URL','http://127.0.0.1:9')
    job_store.init_db()
    key=job_store.create_from_remote_claim('malformed-owned-job',native.JOB_TYPE,{'contract':'invalid'},100,'lease','instance',9999999999)
    report=Mock();native.process_job(job_store.get_job(key),Mock(),state=Mock(),report=report,renew=lambda *a:(None,None))
    assert job_store.get_job(key)['status']=='FAILED'
    assert report.call_args.kwargs['success'] is False

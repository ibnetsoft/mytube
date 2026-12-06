"""Lease-scoped asset transport for the existing render worker/central queue.

Only central_client holds the Worker token. Signed asset requests never receive
that token, and no service-role/DB credential is installed on the Worker.
"""
import hashlib
import os
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import urlsplit
import requests

MAX_BYTES = 500 * 1024**2

@contextmanager
def _get(url):
    try:
        with requests.get(_url(url),stream=True,timeout=(10,60),allow_redirects=False) as response:yield response
    except requests.RequestException:
        raise ValueError('Native private asset network request failed') from None

def _url(value):
    actual=urlsplit(value)
    expected=urlsplit(os.environ.get('AIRWORKER_STORAGE_ORIGIN',''))
    if not expected.hostname or (actual.scheme,actual.netloc)!=(expected.scheme,expected.netloc) or actual.username or actual.password or actual.fragment:
        raise ValueError('Native signed storage origin is not configured/matched')
    if actual.scheme!='https' and not(os.getenv('AIR_MOTION_ISOLATED_TEST')=='1' and actual.scheme=='http' and actual.hostname in ('127.0.0.1','localhost','::1')):
        raise ValueError('Native storage requires HTTPS')
    return value

def transfer(job,action):
    import central_client
    if job.get('source')!='central_server' or not job.get('remote_job_id'):
        raise ValueError('Native storage requires an existing central claim')
    return central_client._request('POST',f"/api/internal/worker/jobs/{job['remote_job_id']}/motion-transfer",{
        'action':action,'lease_id':job['lease_id'],'worker_instance_id':job['worker_instance_id']})

def _download(url,target,expected_sha,cancel=lambda:None):
    target=Path(target);target.parent.mkdir(parents=True,exist_ok=True);total=0;digest=hashlib.sha256()
    with _get(url) as response:
        if response.status_code!=200:raise ValueError('Native private asset download failed')
        if int(response.headers.get('Content-Length','0'))>MAX_BYTES:raise ValueError('Native private asset exceeds size limit')
        with target.open('wb') as stream:
            for block in response.iter_content(1024*1024):
                cancel();total+=len(block)
                if total>MAX_BYTES:raise ValueError('Native private asset exceeds size limit')
                digest.update(block);stream.write(block)
    if not total or digest.hexdigest()!=expected_sha:raise ValueError('Native private asset SHA mismatch')
    return target

def download_bundle(job,job_input,directory,cancel=lambda:None):
    link=transfer(job,'download')
    if link.get('sha256')!=job_input['bundle_sha256']:raise ValueError('Central package SHA differs from claim')
    return _download(link['signed_url'],Path(directory)/'motion-input.zip',job_input['bundle_sha256'],cancel)

class CentralMotionUploadAdapter:
    def __init__(self,job,cancel=lambda:None):self.job=job;self.cancel=cancel
    def upload(self,output,_stable_job):
        output=Path(output)
        if not output.is_file() or not 0<output.stat().st_size<=MAX_BYTES:raise ValueError('Native MP4 missing/oversized')
        self.cancel();link=transfer(self.job,'upload')
        response=None
        try:
            with output.open('rb') as stream:
                response=requests.put(_url(link['signed_url']),data=stream,headers={'Content-Type':'video/mp4','x-upsert':'false'},timeout=(10,120),allow_redirects=False)
        except requests.RequestException:
            pass  # Ambiguous upload response: resolve by exact-byte readback below.
        self.cancel()
        if response is None or response.status_code not in (200,201):
            # A lost upload response/restart may leave the same immutable object.
            # Reuse only after exact byte verification; never overwrite it.
            existing=transfer(self.job,'output')
            with output.open('rb') as stream:expected=hashlib.file_digest(stream,'sha256').hexdigest()
            check=output.with_suffix('.uploaded-check')
            try:_download(existing['signed_url'],check,expected,self.cancel)
            finally:check.unlink(missing_ok=True)
        return link['output_ref']

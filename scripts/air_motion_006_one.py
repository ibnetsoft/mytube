"""One actual existing AIR Worker claim, launched by the isolated fault harness."""
import os,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'worker'))
import job_store,render_worker,upload_adapter
job=job_store.claim_next_job(['render_air_motion'],os.getpid());assert job and job['job_id']==sys.argv[1]
render_worker.process_one_job(job,upload_adapter.LocalCopyUploadAdapter(Path(sys.argv[2])))

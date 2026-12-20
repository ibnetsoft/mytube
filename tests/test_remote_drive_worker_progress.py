from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
REMOTE_WORKER = (ROOT / "remote_drive_worker.py").read_text(encoding="utf-8")
PROCESS = (ROOT / "worker" / "remote_drive_worker_process.py").read_text(encoding="utf-8")


def test_remote_worker_process_refreshes_dashboard_progress_from_the_queue():
    assert "def get_job(self, job_id):" in REMOTE_WORKER
    assert '"select": "id,status,progress,message,error_message"' in REMOTE_WORKER
    assert 'latest_job = worker.get_job(claimed["id"]) or claimed' in PROCESS
    assert 'int(latest_job.get("progress") or 1)' in PROCESS


def test_drive_renderer_reports_local_progress_file_back_to_the_remote_queue():
    assert "import threading" in REMOTE_WORKER
    assert 'progress_file = os.path.join(temp_dir, "progress.txt")' in REMOTE_WORKER
    assert "def sync_render_progress():" in REMOTE_WORKER
    assert "self.update_job(job_id, progress=progress, message=message)" in REMOTE_WORKER
    assert "progress_thread.join(timeout=3)" in REMOTE_WORKER


def test_manifest_download_uses_only_its_gcs_source_and_reports_missing_assets():
    import ast
    import pytest
    tree = ast.parse(REMOTE_WORKER)
    method = next(node for node in ast.walk(tree) if isinstance(node, ast.FunctionDef) and node.name == '_download_asset_with_fallback')
    scope = {}
    exec(compile(ast.Module(body=[method], type_ignores=[]), '<gcs-download>', 'exec'), scope)
    class Worker:
        def _download_from_gcs_storage(self, source, destination):
            assert source == {'bucket':'qa', 'path':'verified/image.png'}
            assert destination == 'destination.png'
            return True
    assert scope[method.name](Worker(), 'job', None, 'destination.png', storage_source={'bucket':'qa', 'path':'verified/image.png'}, label='image') == 'gcs_storage'
    with pytest.raises(RuntimeError, match='GCS'):
        scope[method.name](Worker(), 'job', None, 'destination.png', label='missing')


def test_remote_drive_worker_uses_verified_gpu_path_by_default():
    assert 'os.getenv("USE_GPU_RENDER", "true").lower() == "true"' in REMOTE_WORKER

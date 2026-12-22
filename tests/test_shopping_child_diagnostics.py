from worker.shopping_child_diagnostics import failure_detail


def test_shopping_error_keeps_actual_cause_and_redacts_paths_tokens_and_urls():
 r={'receipt':{'settings':{'shopping':{'contract':'shopping_video_settings/v1'}}}}
 lines=['Traceback:', '  File "C:/private/file.py", line 1', 'Authorization: Bearer secret-value', 'https://host.invalid/?token=private', 'StoreUnavailable: database returned HTTP 401']
 result=failure_detail(r,lines)
 assert 'HTTP 401' in result
 assert all(v not in result for v in ['C:/private','secret-value','host.invalid','token='])


def test_normal_and_longform_failures_keep_existing_opaque_message():
 assert failure_detail({},['ValueError: private detail'])=='Codex process failed'


def test_import_error_retains_its_cause_after_removing_a_local_module_path():
 r={'context':{'shopping_automation':True}}
 result=failure_detail(r,["ImportError: cannot import name 'Missing' from 'worker.module' (C:/private/module.py)"])
 assert 'ImportError' in result and 'Missing' in result and 'C:/private' not in result

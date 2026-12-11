"""Bounded cancellation/attempt check for scene-tool child production queues."""
def current(binding,project,number,fetch):
    if not binding:return True
    if not isinstance(binding,dict) or not all(binding.get(k) for k in ('id','attempt','attempt_id')):return False
    rows=fetch({'id':'eq.'+binding['id'],'select':'mode,state,attempt,attempt_id,cancel_requested,context','limit':'1'})
    row=rows[0] if rows else {}
    return (row.get('mode')=='scene_edit' and row.get('state') in ('checking','working','reviewing','awaiting_result')
        and not row.get('cancel_requested') and row.get('attempt')==binding['attempt']
        and row.get('attempt_id')==binding['attempt_id'] and (row.get('context') or {}).get('project_id')==project
        and (row.get('context') or {}).get('scene_number')==number)

import copy
import pytest
from worker.flow_all_scenes import attach_plan, task_for, validate_stage
from worker.script_start_request import StartRequest

def test_settings_normalize_conflicts_and_use_confirmed_manual_script_path():
    request = StartRequest(mode='new', production_mode='flow_all_scenes', parallax_mode='all_scenes', character_state_count=3)
    assert request.manual_stages is True
    assert request.required_video_scene_count == 0
    assert request.parallax_mode == 'selective'
    assert request.image_layer_mode == 'hybrid'
    assert request.character_state_count == 0

def test_plan_has_no_18_scene_cap_and_does_not_claim_media():
    structure = {'scenes': [{} for _ in range(29)]}
    attach_plan(structure, {'production_mode': 'flow_all_scenes'})
    assert structure['required_video_scene_count'] == 29
    assert all(s['video_generation_mode'] == 'flow' for s in structure['scenes'])
    assert all('video_url' not in s for s in structure['scenes'])

def test_all_cuts_selected_and_runtime_budget_checked():
    request = {'production_mode': 'flow_all_scenes', 'duration_minutes': 1}
    validate_stage(0, {'scenes': [{'target_duration_seconds': 6} for _ in range(10)]}, request)
    with pytest.raises(ValueError): validate_stage(0, {'scenes': [{'target_duration_seconds': 60}]}, request)
    with pytest.raises(ValueError): validate_stage(2, {'selections': [{'selected': False}]}, request)
    validate_stage(2, {'selections': [{'selected': True, 'provider': 'flow'}]}, request)
    assert 'ALL cuts are required Flow' in task_for(2, request, 'select sparsely')

def test_legacy_settings_and_plan_stay_unchanged():
    value = {'scenes': [{}]}; original = copy.deepcopy(value)
    attach_plan(value, {'production_mode': 'standard'})
    assert value == original
    assert task_for(2, {}, 'existing contract') == 'existing contract'

def test_chat_child_persists_real_count_for_existing_delivery_rpc(tmp_path, monkeypatch, capsys):
    from worker.codex_chat_production import script
    import worker.script_worker_store as stores
    import worker.codex_local_workflow as workflow
    saved = []
    class Store:
        def save(self, bundle):
            saved.append(copy.deepcopy(bundle))
            return len(saved)
    monkeypatch.setattr(stores, 'ScriptStore', Store)
    monkeypatch.setattr(workflow, 'produce', lambda *args: {
        'script': 'fixture', 'structure': {'production_mode': 'flow_all_scenes', 'scenes': [{} for _ in range(27)]},
        'manual_workflow': {'contract': 'script_manual_workflow/v1', 'revision': 1, 'stages': [{'name': '대본', 'status': 'review'}]}})
    script({'id': '11111111-1111-4111-a111-111111111111', 'attempt': 1, 'message': 'fixture',
        'owner_email': 'fixture@example.invalid', 'receipt': {'confirmed': True, 'settings': {
            'production_mode': 'flow_all_scenes', 'title': 'Fixture', 'category': 'Fixture'}}}, tmp_path)
    assert saved[0]['request']['required_video_scene_count'] == 0
    assert saved[-1]['request']['required_video_scene_count'] == 27
    assert saved[-1]['job']['status'] == 'awaiting_approval'
    assert 'production.result' in capsys.readouterr().out

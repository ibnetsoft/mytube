"""Recovery cannot overwrite an approved topic or manufacture missing speech."""
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
import hermes_worker as worker


def test_deferred_checkpoints_are_durable_job_scoped_and_never_write_remote(monkeypatch, tmp_path):
    import requests
    monkeypatch.setattr(worker, 'RESULTS_DIR', tmp_path)
    monkeypatch.setattr(requests, 'patch', lambda *a, **k: pytest.fail('Deferred replacement must not modify current topic'))
    data = dict(script='기존 원음과 연결할 대본', structure={'scenes': [{'scene_order': 1}]},
        script_quality_report={'verdict': 'pass', 'score': 90}, narrative_blueprint={'protagonist': '서진'},
        progress_payload={'generation_checkpoint': {'stage': 'script', 'status': 'ready'}})
    worker._save_topic_generation_checkpoint('3197', **data, checkpoint_job_id='job-A', defer_ready_until_quality_gate=True)
    recovered = worker._load_topic_generation_checkpoint('3197', checkpoint_job_id='job-A', defer_ready_until_quality_gate=True)
    assert recovered['pregenerated_script'] == data['script']
    assert recovered['pregenerated_structure_status'] == 'generating'
    assert worker._load_topic_generation_checkpoint('3198', checkpoint_job_id='job-A', defer_ready_until_quality_gate=True) == {}
    assert worker._load_topic_generation_checkpoint('3197', checkpoint_job_id='job-B', defer_ready_until_quality_gate=True) == {}


def test_failed_atomic_checkpoint_keeps_prior_valid_content(monkeypatch, tmp_path):
    monkeypatch.setattr(worker, 'RESULTS_DIR', tmp_path)
    worker._persist_generation_checkpoint('1', {'value': 'first'}, checkpoint_job_id='own', defer_ready_until_quality_gate=True)
    def fail(*args):
        raise OSError('test disk failure')
    monkeypatch.setattr(worker.os, 'replace', fail)
    with pytest.raises(OSError, match='disk failure'):
        worker._persist_generation_checkpoint('1', {'value': 'second'}, checkpoint_job_id='own', defer_ready_until_quality_gate=True)
    assert worker._load_topic_generation_checkpoint('1', checkpoint_job_id='own', defer_ready_until_quality_gate=True)['value'] == 'first'


def test_plan_checkpoint_stays_partial_and_preserves_other_progress(monkeypatch, tmp_path):
    monkeypatch.setattr(worker, 'RESULTS_DIR', tmp_path)
    worker._persist_generation_checkpoint('1', {'progress_payload': {'retained': 'source metadata'}},
        checkpoint_job_id='own', defer_ready_until_quality_gate=True)
    worker._save_script_plan_checkpoint('1', structure={'scenes': [{'scene_order': 1}]}, progress_message='1/8',
        checkpoint_job_id='own', defer_ready_until_quality_gate=True)
    data = worker._load_topic_generation_checkpoint('1', checkpoint_job_id='own', defer_ready_until_quality_gate=True)
    assert data['progress_payload']['retained'] == 'source metadata'
    assert data['progress_payload']['prepared_topic_ready'] is False
    assert data['pregenerated_structure_status'] == 'generating'
    assert 'pregenerated_script_status' not in data


@pytest.mark.parametrize('records', [[], [{'scene_order': 1, 'text': '대사'}] * 2, [{'scene_order': 9, 'text': '다른 씬'}]])
def test_incomplete_or_ambiguous_sections_cannot_invoke_synthetic_fallback(records):
    def forbidden(*args):
        pytest.fail('Parser must never manufacture missing narration')
    with pytest.raises(RuntimeError):
        worker._parse_script_chunk_sections(json.dumps({'sections': records}), [{'scene_order': 1}, {'scene_order': 2}], False, forbidden)


def test_unicode_scene_text_survives_json_binding_and_cleanup():
    text = '彼は「海」へ行った。カタカナ、漢字。'
    result = worker._parse_script_chunk_sections(json.dumps({'sections': [{'scene_order': 8, 'text': text}]}, ensure_ascii=False), [{'scene_order': 8}], False)
    assert result == [text]


def test_manual_rewrite_override_does_not_grant_delivery_approval():
    from services.hermes_offline_harness import build_valid_sample_payload
    payload = build_valid_sample_payload('무협')
    payload['script_quality_report'] = {'verdict': 'manual_override', 'score': 0, 'critical_issues': []}
    assert worker._script_needs_revision(payload['script_quality_report']) is False
    with pytest.raises(RuntimeError, match='not passing'):
        worker._validate_script_generate_stage(payload, category='무협')


def test_scoped_model_override_keeps_global_models_unchanged(monkeypatch):
    import config as runtime
    from app.services.scene_planner import scene_planner_service
    from services import script_style_resolver
    before = (runtime.config.SCRIPT_PLANNING_MODEL, runtime.Config.SCRIPT_PLANNING_MODEL,
              runtime.config.SCRIPT_GENERATION_MODEL, runtime.Config.SCRIPT_GENERATION_MODEL)
    captured = {}
    class StopBeforeLiveGeneration(Exception):
        pass
    async def plan(**kwargs):
        captured.update(kwargs)
        raise StopBeforeLiveGeneration()
    monkeypatch.setattr(scene_planner_service, 'plan_scenes', plan)
    monkeypatch.setattr(worker.job_store, 'transition', lambda *a, **k: None)
    monkeypatch.setattr(worker.job_store, 'update_progress', lambda *a, **k: None)
    monkeypatch.setattr(worker, 'write_state', lambda *a, **k: None)
    monkeypatch.setattr(worker, 'ensure_project_root_on_path', lambda: None)
    monkeypatch.setattr(script_style_resolver, 'resolve_script_style_directive', lambda _: '')
    class Log:
        def info(self, *args):
            pass
    job = {'payload': {'topic_queue_id': '1', 'topic': '낡은 비녀의 약속', 'target_duration_seconds': 30,
                       'ai_model_override': {'script_model': 'existing-scoped-model'}}}
    with pytest.raises(StopBeforeLiveGeneration):
        worker._process_script_plan_generate(job, 'owned-job', Log())
    assert captured['model_override'] == 'existing-scoped-model'
    assert before == (runtime.config.SCRIPT_PLANNING_MODEL, runtime.Config.SCRIPT_PLANNING_MODEL,
                      runtime.config.SCRIPT_GENERATION_MODEL, runtime.Config.SCRIPT_GENERATION_MODEL)


@pytest.mark.parametrize('value', [[], 123, {'unsupported': 'model'}])
def test_invalid_scoped_overrides_are_explicitly_rejected(value):
    with pytest.raises(ValueError, match='existing model'):
        worker._resolve_job_model_override(value, stage='script')

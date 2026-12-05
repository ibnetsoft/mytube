"""No fabricated success/identity after provider failure; valid production stays usable."""
import asyncio
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
import hermes_worker as worker
from services import ai_router


class Log:
    def info(self, *a): pass
    def warning(self, *a): pass


class Router:
    def __init__(self, value): self.value, self.calls = value, 0
    async def generate_text(self, *a, **k):
        self.calls += 1
        if isinstance(self.value, Exception): raise self.value
        return json.dumps(self.value)


def metadata():
    return {'titles': ['Courtyard promise'],
            'description': ('The courtyard promise changes a family decision. ' * 5).strip(),
            'tags': ['courtyard', 'promise', 'family', 'choice', 'story'],
            'hashtags': ['#courtyard', '#promise', '#family']}


def anchor():
    return {'name': 'Seojin', 'gender': 'male', 'visual_dna_en': 'Approved black hair and angular face.',
            'wardrobe_en': 'Approved blue robe.', 'continuity_instruction': 'Preserve the supplied identity.'}


@pytest.mark.parametrize('value', [None, []])
def test_metadata_rejects_non_object_without_templates(value):
    with pytest.raises(ValueError, match='object'):
        worker._normalize_publish_metadata(value, 'promise', 'Courtyard promise', 'courtyard promise', 'en')


def test_metadata_does_not_fill_missing_description_or_tags():
    result = worker._normalize_publish_metadata({}, 'promise', 'Courtyard promise', 'courtyard promise', 'en')
    assert result['titles'] == ['Courtyard promise']  # Saved title is preserved.
    assert result['description'] == '' and result['tags'] == result['hashtags'] == []
    with pytest.raises(ValueError, match='description'):
        worker._validate_publish_metadata_quality(result, 'promise', 'Courtyard promise', 'courtyard promise', 'en')


def test_valid_metadata_uses_actual_generated_fields(monkeypatch):
    monkeypatch.setattr(worker, '_fallback_publish_metadata', lambda *a: pytest.fail('must not fabricate metadata'))
    router = Router(metadata())
    result = asyncio.run(worker._generate_publish_metadata(router, 'saved-model', 'promise',
        'Courtyard promise', 'A courtyard promise changes the family decision.', 'en', {}, {}))
    assert router.calls == 1
    for key, value in metadata().items(): assert result[key] == value


@pytest.mark.parametrize('failure', [RuntimeError('provider unavailable'), RuntimeError('HTTP status 402 insufficient balance')])
def test_metadata_provider_failure_cannot_return_success(failure):
    router = Router(failure)
    expected = ai_router.ProviderCreditExhaustedError if '402' in str(failure) else RuntimeError
    with pytest.raises(expected):
        asyncio.run(worker._generate_publish_metadata(router, 'saved-model', 'promise',
            'Courtyard promise', 'A courtyard promise changes the family decision.', 'en', {}, {}))
    assert router.calls == 1


def test_invalid_metadata_exhausts_existing_bounded_qa_attempts():
    router = Router({})
    with pytest.raises(RuntimeError, match='no substitute metadata'):
        asyncio.run(worker._generate_publish_metadata(router, 'saved-model', 'promise',
            'Courtyard promise', 'A courtyard promise changes the family decision.', 'en', {}, {}))
    assert router.calls == 2


def test_predefined_character_preserves_exact_identity_without_generation():
    router = Router(RuntimeError('must not call'))
    result = asyncio.run(worker._generate_main_character_anchor(router, 'saved-model', 'promise',
        'Courtyard promise', {}, 'en', {}, Log(), predefined_character=anchor()))
    assert router.calls == 0
    for key, value in anchor().items(): assert result[key] == value


def test_incomplete_predefined_character_cannot_be_invented():
    router = Router(RuntimeError('must not call'))
    with pytest.raises(ValueError, match='source preparation'):
        asyncio.run(worker._generate_main_character_anchor(router, 'saved-model', 'promise',
            'Courtyard promise', {}, 'en', {}, Log(), predefined_character={'name': 'Seojin'}))
    assert router.calls == 0


@pytest.mark.parametrize('value', [{}, RuntimeError('provider unavailable'), RuntimeError('insufficient credits')])
def test_character_failure_never_registers_a_substitute_identity(value):
    router = Router(value)
    with pytest.raises(RuntimeError):
        asyncio.run(worker._generate_main_character_anchor(router, 'saved-model', 'promise',
            'Courtyard promise', {}, 'en', {}, Log()))
    assert router.calls == 1


def test_valid_generated_character_keeps_supplied_fields():
    result = asyncio.run(worker._generate_main_character_anchor(Router(anchor()), 'saved-model', 'promise',
        'Courtyard promise', {}, 'en', {}, Log()))
    for key, value in anchor().items(): assert result[key] == value


@pytest.fixture
def music_job(monkeypatch, tmp_path):
    import notion_learning
    import job_store
    import threading
    from config import Config
    monkeypatch.setattr(Config, 'TOPIC_GENERATION_MODEL', 'saved-model')
    monkeypatch.setattr(worker, 'ensure_project_root_on_path', lambda: None)
    monkeypatch.setattr(worker, 'write_state', lambda *a, **k: None)
    monkeypatch.setattr(worker, 'RESULTS_DIR', tmp_path / 'results')
    monkeypatch.setattr(job_store, 'JOB_DB_PATH', tmp_path / 'jobs.db')
    monkeypatch.setattr(job_store, '_local', threading.local())
    job_store.init_db()
    async def empty(*a, **k): return []
    monkeypatch.setattr(notion_learning, 'fetch_music_learning_rows', empty)
    monkeypatch.setattr(notion_learning, 'create_music_learning_row', empty)
    job_id = job_store.submit_job('music_prompt_pack_generate', {'track_count': 1})
    claimed = job_store.claim_next_job(['music_prompt_pack_generate'], 1)
    assert claimed['job_id'] == job_id
    return job_store, claimed, tmp_path


@pytest.mark.parametrize('value', [RuntimeError('provider unavailable'), {'tracks': []}])
def test_music_failure_has_no_output_or_completed_state(music_job, monkeypatch, value):
    store, job, directory = music_job
    router = Router(value)
    monkeypatch.setattr(ai_router, 'generate_text', router.generate_text)
    with pytest.raises((RuntimeError, ValueError)):
        worker._process_music_prompt_pack_generate(job, job['job_id'], Log())
    assert store.get_job(job['job_id'])['status'] != store.COMPLETED
    assert not list((directory / 'results').glob('*'))


def test_valid_music_job_traverses_real_state_machine_once(music_job, monkeypatch):
    store, job, directory = music_job
    router = Router({'tracks': [{'title': 'Original track', 'genre': 'lofi', 'mood': 'calm',
        'prompt': 'Original instrumental piano with a clean mix and no artist imitation.'}]})
    monkeypatch.setattr(ai_router, 'generate_text', router.generate_text)
    path, payload = worker._process_music_prompt_pack_generate(job, job['job_id'], Log())
    assert store.get_job(job['job_id'])['status'] == store.COMPLETED
    assert Path(path).is_file() and len(payload['tasks']) == 1
    assert payload['tasks'][0]['title'] == 'Original track' and router.calls == 1


def test_partial_music_pack_cannot_be_registered_complete(music_job, monkeypatch):
    store, job, directory = music_job
    job['payload']['track_count'] = 2
    router = Router({'tracks': [{'title': 'Only track', 'prompt': 'Original instrumental piano.'}, {}]})
    monkeypatch.setattr(ai_router, 'generate_text', router.generate_text)
    with pytest.raises(ValueError, match='1 of 2'):
        worker._process_music_prompt_pack_generate(job, job['job_id'], Log())
    assert store.get_job(job['job_id'])['status'] != store.COMPLETED
    assert not list((directory / 'results').glob('*'))

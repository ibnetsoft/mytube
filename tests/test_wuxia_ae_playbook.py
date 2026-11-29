from pathlib import Path
import sys

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))

from wuxia_ae_playbook import CONTRACT, motion_progress, recorded_scene_plan, script_effects, source_approval
from wuxia_worker_contract import claim_acknowledgement


def sample():
    direction = {'keys': [{'scale': 1}], 'effects': [], 'fit': 'contain', 'transition': 'cut'}
    return {'number': 31, 'source_kind': 'image', 'start': 10, 'end': 12, 'title': '회색 보석',
            'prepared_direction': direction, 'script_worker_directions': {'ae_instruction': {
                'source_sha256': 'a' * 64, 'execution_effects': [{'type': 'focus_glow',
                    'start_seconds': .25, 'end_seconds': .75, 'color': [0, 1, 0], 'center': [.51, .62],
                    'radius': .07, 'intensity': .25, 'reason': '돌의 초록 균열에 발광'}]}}}


def test_frozen_effect_uses_current_source_and_recorded_clock():
    scene = sample()
    plan = recorded_scene_plan(scene)
    timed = script_effects(scene, 'a' * 64, plan['scene'], 24)
    assert [(effect['type'], effect['start'], effect['end']) for effect in timed['effects']] == [('focus_glow', .125, .375)]
    assert scene['prepared_direction']['effects'] == []
    with pytest.raises(ValueError, match='다른 원화'):
        script_effects(scene, 'b' * 64, plan['scene'], 24)


def test_saved_review_reuses_only_matching_source_and_respects_exclusion():
    check = {'source_sha256': 'a' * 64}
    saved = {'source_sha256': 'a' * 64, 'decision': 'passed', 'passed': True}
    assert source_approval(check, saved) == saved
    assert source_approval({'source_sha256': 'b' * 64}, saved) is None
    assert source_approval({**check, 'excluded': True}, saved)['excluded'] is True


def test_playbook_lease_matches_submission_and_status_contains_named_effects():
    assert claim_acknowledgement({'ae_playbook': CONTRACT}, {'required_worker_contract': CONTRACT}, 'lease') == {
        'worker_contract_ack': {'contract': CONTRACT, 'lease_token': 'lease'}}
    with pytest.raises(ValueError, match='playbook'):
        claim_acknowledgement({}, {'required_worker_contract': CONTRACT}, 'lease')
    assert motion_progress(sample(), 'AE 컷 렌더', ['국소 발광', '국소 발광', '입모양']) == {
        'scene_number': 31, 'scene_title': '회색 보석', 'action': 'AE 컷 렌더', 'effects': ['국소 발광', '입모양']}

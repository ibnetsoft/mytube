import hashlib

from PIL import Image
import pytest

from worker import shopping_automatic, travel_vlog


def test_travel_script_verification():
    scope = {'travel': {'profile': travel_vlog.PROFILE}, 'image_count': 3,
             'product_source': {'product': {'name': '[제주] 호텔위드제주'}}}
    request = {'web_brief': {'shopping_automation': scope}}

    def validate(line):
        scenes = [{'scene_id': str(i), 'spoken_blocks': [{'text': text}], 'screen_text': []}
                  for i, text in enumerate(['이 방에서 제일 먼저 눈에 띄는 게 뭘까요?', line, '침대랑 창가, 어디가 더 좋아요?'])]
        shopping_automatic.validate_shot_scope(0, {'scenes': scenes}, request, {})

    validate('바로 창 옆에 있는 이 작은 탁자예요.')
    for text in ['여 기 어 때', '호텔 위드 제주예요.', '직접 묵어 보니 좋더라고요.', '한' * 26]:
        with pytest.raises(ValueError):
            validate(text)


def test_travel_planning_uses_reviewed_frames_and_flow_only(tmp_path):
    source = tmp_path/'source.jpg'
    image = Image.new('RGB', (900, 500), '#92bf98')
    image.paste('#156ea1', (0,0,320,500))
    image.paste('#923560', (640,0,900,500))
    image.save(source)
    candidate = {'id': 1, 'sha256': hashlib.sha256(source.read_bytes()).hexdigest(), 'local_file': str(source)}
    scope = {'travel': {'profile': travel_vlog.PROFILE}, 'image_count': 3, 'target_seconds': 15,
             'product_source': {'product': {'name': 'test'}}}
    request = {'web_brief': {'shopping_automation': scope}}
    report = {'input_fingerprint': 'test'}

    class Runner:
        def _stage(self, key, name, context, task):
            if name == 'travel_portrait_review':
                assert len(context['_local_image_paths']) == 4
                return {'passed': True, 'evidence': 'fixture'}
            return {'shots': [{'candidate_id': 1, 'focus': [x,.5], 'label': '', 'camera': {'kind': 'push_in'},
                               'source_evidence': 'fixture', 'video_prompt': 'forward', 'action_evidence': 'fixture',
                               'source_video': {'url': 'must be ignored'}} for x in (0,.5,1)]}

    plan = travel_vlog.prepare_plan(report, [candidate], Runner(), 'test', request)
    assert sum(s['target_duration_seconds'] for s in plan['shots']) == 15
    for shot in plan['shots']:
        assert shot['ai_video'] and shot['travel_profile'] == travel_vlog.PROFILE and 'source_video' not in shot
        assert shot['source_box']['width']*16 == shot['source_box']['height']*9
        assert shot['frame_review']['framed_sha256'] == shot['framed_sha256']
    assert 'Flow' in shopping_automatic.shot_scope_task(request, {'shopping_product_analysis': report})

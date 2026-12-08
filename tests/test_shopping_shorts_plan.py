import copy
import json
from pathlib import Path
import pytest
from worker.shopping_shorts_plan import recommend, selection, provided_details, apply

CASES = json.loads((Path(__file__).resolve().parents[1] / 'auth-web/tests/shopping-plan-cases.json').read_text(encoding='utf-8'))


@pytest.mark.parametrize('case', CASES, ids=lambda c: c['name'])
def test_same_web_worker_catalog_decisions(case):
    evidence = [{'id': 'n', 'field': 'name', 'value': case['name'], 'source': 'jsonld'}]
    if case['description']:
        evidence.append({'id': 'd', 'field': 'description', 'value': case['description'], 'source': 'jsonld'})
    plan = recommend({'name': case['name'], 'evidence': evidence, 'images': ['url'] * case['images']})
    assert (plan['category']['id'], plan['format'], plan['visual_style']) == (case['category'], case['format'], case['visual'])
    assert not plan['available_material']['pixel_reviewed']
    if not case['description']:
        assert plan['category']['confidence'] == 'tentative'


def test_user_override_requires_real_comparison_sources_and_is_versioned():
    raw = {'version': 1, 'format': 'before_after', 'visual_style': 'hands_demo'}
    p = recommend({'name': '수납함', 'evidence': [], 'images': []}, raw)
    assert p['selection'] == raw
    assert 'same_condition_before_after_evidence' in p['missing_material']
    assert not p['available_material']['verified_usage_footage']
    request = {'web_brief': {'shopping_production': raw}, 'shorts_production': {'version': 1, 'target_seconds': 60, 'structure': 'explain'}}
    apply(request, {'shopping_video_plan': p})
    assert request['shorts_production']['structure'] == 'problem_solution'
    request['web_brief']['shopping_production']['format'] = 'feature_focus'
    with pytest.raises(ValueError):
        apply(request, {'shopping_video_plan': p})


def test_product_notes_never_become_youtube_transcripts():
    assert provided_details({'youtube_url': 'https://youtu.be/abcdefghijk', 'product_details': '제품 규격', 'transcript': '영상 자막'}) == '제품 규격'
    assert provided_details({'youtube_url': 'https://youtu.be/abcdefghijk', 'transcript': '영상 자막'}) == ''
    assert provided_details({'transcript': '기존 등록 상품 설명'}) == '기존 등록 상품 설명'
    for fmt in ['__proto__', 'invented']:
        with pytest.raises(ValueError):
            selection({'version': 1, 'format': fmt, 'visual_style': 'auto'})


def test_unavailable_page_uses_explicit_notes_without_fabricated_html_or_page_timestamp(monkeypatch, tmp_path):
    from tests.test_shopping_product_analysis import Runner, URL
    from worker import shopping_product_analysis as product
    from worker.public_product_source import ProductSourceError
    def unavailable(_):
        raise ProductSourceError('쇼핑몰에서 자동 접근을 제한했습니다.')
    monkeypatch.setattr(product, 'fetch_product_page', unavailable)
    report = product.analyze_product(URL, Runner(), 'supplied', source_dir=tmp_path,
        provided_details='USB-C 외장 SSD. 직접 입력한 연결 설명입니다.')
    assert report['status'] == 'partial'
    assert report['source']['acquisition'] == 'user_submission_only'
    assert report['source']['fetched_at'] is None and report['source']['final_url'] is None
    assert report['source']['sha256_scope'] == 'user_provided_details'
    assert report['shopping_video_plan']['category']['id'] == 'electronics'
    assert all(f['source'].startswith('user_submission:') for f in report['product']['evidence'])
    assert list(tmp_path.glob('*/provided-details.txt')) and not list(tmp_path.glob('*/source.html'))
    with pytest.raises(ProductSourceError):
        product.analyze_product(URL, Runner(), 'without-source', source_dir=tmp_path)
    def blocked(_):
        raise ProductSourceError('공개 인터넷 주소의 상품 페이지만 분석할 수 있습니다.')
    monkeypatch.setattr(product, 'fetch_product_page', blocked)
    with pytest.raises(ProductSourceError):
        product.analyze_product(URL, Runner(), 'blocked', source_dir=tmp_path, provided_details='USB-C 외장 SSD')


def test_frozen_selection_flows_to_script_images_and_later_changes_invalidate(monkeypatch, tmp_path):
    from tests.test_shopping_product_analysis import Runner, page, URL
    from worker import shopping_product_analysis as product
    from worker import script_manual_workflow as manual
    from worker.web_topic_submissions import BriefPreparationError
    monkeypatch.setattr(product, 'fetch_product_page', lambda _: page())
    original = product.analyze_product
    monkeypatch.setattr(product, 'analyze_product', lambda *a, **kw: original(*a, **kw, source_dir=tmp_path))
    chosen = {'version': 1, 'format': 'before_after', 'visual_style': 'hands_demo'}
    request = {'mode': 'new', 'manual_stages': True, 'production_mode': 'standard',
        'web_brief': {'content_type': 'shopping_shorts', 'product_url': URL, 'shopping_production': copy.deepcopy(chosen)},
        'output_format': {'version': 1, 'mode': 'shorts', 'aspect_ratio': '9:16'},
        'shorts_production': {'version': 1, 'target_seconds': 35, 'structure': 'explain'}}
    class ScriptRunner(Runner):
        def _stage(self, identity, name, context, task):
            if name == '02_shopping_product_analysis':
                return super()._stage(identity, name, context, task)
            plan = context['shopping_product_analysis']['shopping_video_plan']
            assert plan['selection'] == chosen
            assert context['confirmed_settings']['shorts_production']['structure'] == 'problem_solution'
            assert context['shopping_product_analysis']['hook_structure'] == 'problem_solution'
            if name.endswith('_review'):
                return {'passed': True, 'issues': [], 'evidence': 'source-bound planning only'}
            assert '[Shopping video plan]' in task and 'Never invent measured performance' in task
            if name.startswith('manual_2'):
                return {'cuts': [{'cut_id': str(i), 'scene_id': str(i), 'image_prompt': 'Portrait reviewed product reference', 'references': ['unreviewed product image URL']} for i in range(3)], 'quality_notes': []}
            return {'scenes': [{'scene_id': str(i), 'title': beat, 'visual_action': 'Product reference with explanatory graphics', 'spoken_blocks': [],
                'shorts_beat': beat, 'target_duration_seconds': seconds} for i, (beat, seconds) in enumerate([('hook', 3), ('core', 27), ('payoff', 5)])], 'quality_notes': []}
    runner = ScriptRunner()
    candidate = manual.initial('plan-fixture', request, lambda _: None, runner=runner)
    assert candidate['structure']['shopping_video_plan']['selection'] == chosen
    assert candidate['structure']['shorts_production']['structure'] == 'problem_solution'
    workflow = candidate['manual_workflow']
    manual.generate(1, request, workflow, 'plan-fixture', lambda _: None, runner=runner)
    request['web_brief']['shopping_production']['format'] = 'feature_focus'
    with pytest.raises(BriefPreparationError):
        manual.generate(1, request, workflow, 'plan-fixture', lambda _: None, runner=runner)

"""Evidence-bound shopping format planning; shared taxonomy with the user web."""
import copy
import json
import re
import unicodedata
from pathlib import Path

CATALOG = json.loads((Path(__file__).resolve().parents[1] / 'auth-web/lib/shoppingShortsCatalog.json').read_text(encoding='utf-8'))
CONTRACT = 'shopping_shorts_plan/v1'
DIRECTIVE = ('[Shopping video plan] Apply shopping_video_plan to the script, image prompts, video selections, '
    'AE directions and cover. Use its hook/core/payoff beats and visual_direction while preserving confirmed '
    'language, duration and image art style. Recommendations are editorial plans, never new product facts. '
    'A demonstration, before/after or wearing scene needs actual reviewed supporting source; if unavailable, '
    'explain with actual reviewed product imagery and editable diagrams. Never invent measured performance, '
    'reviews, efficacy, fit or before/after results. Generated visuals are illustrative, not actual tests. '
    'Unreviewed image URLs do not authorize pixel claims. Preserve product identity and unknown details. ')


def selection(raw=None):
    if raw is None:
        return {'version': 1, 'format': 'auto', 'visual_style': 'auto'}
    if (not isinstance(raw, dict) or type(raw.get('version')) is not int or raw['version'] != 1
            or raw.get('format') not in ['auto', *CATALOG['formats']]
            or raw.get('visual_style') not in ['auto', *CATALOG['visual_styles']]):
        raise ValueError('쇼핑 영상 구성·화면 스타일을 확인하세요.')
    return {k: raw[k] for k in ('version', 'format', 'visual_style')}


def provided_details(data):
    # New product notes remain distinct from legacy reference-video transcripts.
    return data.get('product_details', '') or (data.get('transcript', '') if not data.get('youtube_url') else '')


def _contains(text, word):
    value = unicodedata.normalize('NFKC', text).lower()
    return bool(re.search(r'\b' + re.escape(word) + r'\b', value, re.ASCII)) if re.fullmatch('[a-z0-9 ]+', word) else word in value


def recommend(product, raw=None):
    from worker.shopping_asset_library import LIBRARY, infer_kind, infer_gender
    chosen = selection(raw)
    ranked = []
    for category in CATALOG['categories']:
        keywords=category['keywords']+sum(LIBRARY['garment_keywords'].values(),[]) if category['id']=='fashion' else category['keywords']
        matches = [f for f in product['evidence'] if f['field'] in ('name', 'category', 'description', 'specification', 'provided_detail')
                   and any(_contains(f['value'], word) for word in keywords)]
        ranked.append({**category, 'score': sum(4 if f['field'] in ('name', 'category') else 1 for f in matches),
                       'evidence_ids': [f['id'] for f in matches]})
    ranked.sort(key=lambda c: -c['score'])
    best = ranked[0]
    identified = best['score'] > 0 and best['score'] > ranked[1]['score']
    has_details = any(f['field'] in ('description', 'specification', 'material', 'size', 'model', 'provided_detail') for f in product['evidence'])
    category = {k: best[k] for k in ('id', 'label', 'evidence_ids')} | {'confidence': 'supported' if best['score'] >= 4 and has_details else 'tentative'} if identified else {
        'id': 'general', 'label': '분류 확인 필요', 'confidence': 'uncertain', 'evidence_ids': []}
    recommended_format = best['format'] if identified and has_details else 'purchase_check'
    recommended_visual = best['visual_style'] if identified and has_details and product['images'] else 'detail_graphic'
    fmt = recommended_format if chosen['format'] == 'auto' else chosen['format']
    visual = recommended_visual if chosen['visual_style'] == 'auto' else chosen['visual_style']
    missing = list(product.get('unknown_fields') or [])
    if not has_details:
        missing.append('product_details')
    if fmt in ('demonstration', 'before_after') or visual in ('hands_demo', 'lifestyle'):
        missing.append('reviewed_usage_material')
    if fmt == 'before_after':
        missing.append('same_condition_before_after_evidence')
    reasons = [best['reason'] if identified else '상품 유형을 특정할 근거가 부족해 구매 전 확인할 정보를 중심으로 추천합니다.']
    if not has_details:
        reasons.append('상세 정보가 부족해 효능·성능·사용 결과를 추정하지 않는 구성을 추천합니다.')
    if not product['images']:
        reasons.append('상품 이미지 자료가 없어 설명 그래픽 중심으로 추천합니다.')
    from worker.shopping_ugc import direction
    from worker.shopping_hooks import candidates
    return {'contract': CONTRACT, 'product_name': product['name'], 'category': category, 'apparel_kind':infer_kind(product) if category['id']=='fashion' else None,'apparel_model_gender':infer_gender(product) if category['id']=='fashion' else None,
        'selected_options':copy.deepcopy(product.get('selected_options')),
        'recommended': {'format': recommended_format, 'visual_style': recommended_visual}, 'selection': chosen,
        'hook': candidates(product, category['id']),
        'format': fmt, 'format_label': CATALOG['formats'][fmt]['label'], 'visual_style': visual,
        'visual_label': CATALOG['visual_styles'][visual]['label'], 'structure': CATALOG['formats'][fmt]['structure'],
        'beats': CATALOG['formats'][fmt]['beats'], 'visual_direction': CATALOG['visual_styles'][visual]['direction'],
        'reasons': reasons, 'available_material': {'image_candidates': len(product['images']), 'pixel_reviewed': False, 'verified_usage_footage': False},
        'missing_material': list(dict.fromkeys(missing)), 'guardrails': copy.deepcopy(CATALOG['guardrails']),
        **({'ugc':direction(fmt,category['id'])} if fmt=='ugc_review' else {})}


def apply(request, report):
    """Resolve auto once from frozen evidence; keep explicit user selections."""
    plan = report.get('shopping_video_plan')
    if not plan:
        return  # Preserve previously finalized analysis and scripts.
    expected = selection((request.get('web_brief') or {}).get('shopping_production'))
    if expected != plan['selection']:
        raise ValueError('쇼핑 영상 설정이 바뀌었습니다. 대본 단계부터 다시 확인하세요.')
    from worker.shopping_asset_library import selection_changed
    if selection_changed(report,(request.get('web_brief') or {}).get('shopping_asset_selection')):
        raise ValueError('쇼핑 모델·착장 템플릿이 바뀌었습니다. 대본 단계부터 다시 확인하세요.')
    profile = request.get('shorts_production')
    if profile:
        request['shorts_production'] = {**profile, 'structure': plan['structure']}
    request['shopping_video_plan'] = copy.deepcopy(plan)
    if report.get('shopping_product_visual_plan'):
        request['shopping_product_visual_plan']=copy.deepcopy(report['shopping_product_visual_plan'])
    if report.get('shopping_asset_plan'):
        request['shopping_asset_plan']=copy.deepcopy(report['shopping_asset_plan'])
    else:
        request.pop('shopping_asset_plan',None)


def stage_task(report):
    plan = report.get('shopping_video_plan')
    from worker.shopping_asset_library import DIRECTIVE as ASSET_DIRECTIVE
    assets=report.get('shopping_asset_plan')
    from worker.shopping_product_visuals import DIRECTIVE as PRODUCT_DIRECTIVE
    product=report.get('shopping_product_visual_plan')
    if product and product.get('strategy')=='original_video_first':
        from worker.shopping_source_video import DIRECTIVE as PRODUCT_DIRECTIVE
    from worker.shopping_ugc import DIRECTIVE as UGC_DIRECTIVE
    from worker.shopping_hooks import stage_task as hook_task
    return ('\n'+DIRECTIVE+'\n'+json.dumps(plan,ensure_ascii=False)+ ('\n'+ASSET_DIRECTIVE+'\n'+json.dumps(assets,ensure_ascii=False) if assets else '')+ ('\n'+PRODUCT_DIRECTIVE+'\n'+json.dumps(product,ensure_ascii=False) if product else '')+ ('\n'+UGC_DIRECTIVE if plan.get('ugc') else '')+hook_task(report)) if plan else ''

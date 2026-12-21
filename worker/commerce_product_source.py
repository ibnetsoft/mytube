"""Frozen catalog input for the opt-in shopping pipeline; never scrape a dummy URL."""
import copy
import hashlib
import json
from pathlib import Path
from worker.public_product_source import ProductSourceError, public_url

CONTRACT = 'commerce_product_brief/v1'


def validated_brief(value):
    if not isinstance(value, dict) or value.get('contract') != CONTRACT:
        raise ProductSourceError('상품 연동 원본 계약을 확인하세요.')
    if type(value.get('product_revision')) is not int or value['product_revision'] < 1:
        raise ProductSourceError('상품 연동 버전을 확인하세요.')
    product = value.get('product') or {}
    variant = next((v for v in product.get('variants', []) if v.get('id') == value.get('variant_id')), None)
    images = [a for a in product.get('assets', []) if value.get('variant_id') in a.get('variant_ids', [])]
    if product.get('contract') != 'commerce_product/v1' or not product.get('name') or not variant or not (images or any(value.get('variant_id') in v.get('variant_ids',[]) for v in product.get('source_videos',[]))) or len(images) > 32:
        raise ProductSourceError('선택 상품·옵션·원본 사진을 확인하세요.')
    for image in images:
        import re
        if not re.fullmatch('[a-f0-9]{64}', image.get('sha256', '')):
            raise ProductSourceError('상품 원본 사진 해시를 확인하세요.')
        public_url(image.get('url', ''))
    return value


def input_fingerprint(value):
    return hashlib.sha256(json.dumps(validated_brief(value), sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def stored_original(image, brief, owner_verified=False):
    """Read our unchanged private upload after its browser URL expires.

    The caller has just resolved the owner-scoped catalog locator. Do not turn
    arbitrary seller URLs or asset IDs into privileged storage reads.
    """
    import os
    import re
    from urllib.parse import urlsplit
    from uuid import UUID
    if not owner_verified or not isinstance(image, dict):
        return None
    sha=image.get('sha256','')
    if not re.fullmatch('[a-f0-9]{64}',sha) or image.get('id')!='upload-'+sha:
        return None
    connection=str(brief.get('connection_id',''))
    try:
        if str(UUID(connection))!=connection:return None
    except ValueError:
        return None
    mime=image.get('mime_type');extension={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}.get(mime)
    if not extension:return None
    bucket=os.getenv('GCS_BUCKET_NAME') or 'air-studio-prod'
    path=f'commerce-sources/{connection}/{sha}.{extension}'
    url=urlsplit(image.get('url',''))
    if url.scheme!='https' or url.netloc!='storage.googleapis.com' or url.path!='/'+bucket+'/'+path:
        return None
    from worker.cowork_scene_assets import _download_gcs_bytes
    raw=_download_gcs_bytes(bucket,path)
    if len(raw)>4*1024*1024 or hashlib.sha256(raw).hexdigest()!=sha:
        raise ProductSourceError('저장된 상품 원본 사진의 해시·용량이 다릅니다.')
    return {'raw':raw,'source':{'content_type':mime,'acquisition':'owner_scoped_private_catalog_original','sha256':sha}}


def analyze_product(value, runner, identity, notify, shopping_production=None, shopping_asset_selection=None, target_seconds=None, source_dir=None, image_count=None):
    from worker.shopping_product_analysis import CONTRACT as REPORT_CONTRACT
    from worker.shopping_shorts_plan import recommend
    from worker.shopping_asset_library import bind_report
    brief = validated_brief(copy.deepcopy(value))
    catalog = brief['product']
    variant = next(v for v in catalog['variants'] if v['id'] == brief['variant_id'])
    fingerprint = input_fingerprint(brief)
    evidence = []
    def fact(field, content, origin):
        if content:
            evidence.append({'id': 'catalog-' + str(len(evidence)+1), 'field': field,
                             'value': str(content), 'source': 'seller_catalog:' + origin})
    for key in ('name', 'brand', 'category', 'description'):
        fact(key, catalog.get(key), key)
    for f in catalog.get('facts', []):
        # A catalog assertion remains seller-provided evidence, never an
        # independently tested benefit, review, price or medical claim.
        if not f['field'].startswith('source_') and f['field'] not in ('price', 'stock', 'availability', 'review', 'rating','offer_price','offer_currency','purchase_cost','margin','commission'):
            fact(f['field'], f['value'], f['id'] + ':' + f['source'])
    for option in variant.get('options', []):
        fact('specification', option['name'] + ': ' + option['value'], 'variant:' + variant['id'])
    allowed = [f for f in evidence if f['field'] in ('description', 'specification', 'material', 'color', 'size', 'weight', 'width', 'height', 'depth', 'model', 'provided_detail')]
    if not allowed:
        raise ProductSourceError('상품 특징의 근거가 부족합니다. 상품 설명·규격을 보완하세요.')
    images = [{**a, 'source': 'seller_catalog:asset:' + a['id'], 'review_status': 'hash_declared_not_pixel_reviewed'}
              for a in catalog['assets'] if variant['id'] in a['variant_ids']]
    options = {o['name']: o['value'] for o in variant['options']}
    selected = {'variant_id': variant['id'], 'sku': variant['sku'], 'options': options}
    color = next((o['value'] for o in variant['options'] if o['name'].lower() in ('color', 'colour', '색상', '색')), None)
    if color:
        selected['color_code'] = color
    product = {'name': catalog['name'], 'description': catalog.get('description', ''), 'evidence': evidence,
               'images': images, 'source_video_status':next((f['value'] for f in catalog.get('facts',[]) if f['field']=='source_video_status'),None), 'source_videos':[copy.deepcopy(v) for v in catalog.get('source_videos',[]) if variant['id'] in v.get('variant_ids',[])], 'offers': [], 'details': {}, 'selected_options': selected,
               'unknown_fields': [], 'extraction_method': 'seller_catalog_snapshot',
               'limitations': ['seller_provided_not_independently_verified', 'source_photos_require_hash_and_pixel_review']}
    notify('확정 상품·옵션·원본 사진 자료 확인')
    plan = recommend(product, shopping_production)
    report = {'contract': REPORT_CONTRACT, 'status': 'partial', 'product': product,
              'source': {'acquisition': 'seller_catalog_snapshot', 'connection_id': brief['connection_id'],
                         'product_id': brief['product_id'], 'product_revision': brief['product_revision'],
                         'variant_id': brief['variant_id'], 'sha256': fingerprint, 'sha256_scope': 'frozen_catalog_brief'},
              'selling_points': copy.deepcopy(allowed[:5]), 'hook_structure': 'feature_focus',
              'shopping_video_plan': plan, 'input_fingerprint': fingerprint}
    # Catalog revision, stock and refreshed URLs must not recast an unchanged
    # product campaign. The source fingerprint still binds the exact revision.
    model_seed = ':'.join((brief['connection_id'], brief['product_id'], brief['variant_id']))
    bind_report(report, shopping_asset_selection, model_seed, target_seconds, image_count)
    report['analysis_fingerprint'] = hashlib.sha256(json.dumps(report, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    root = Path(source_dir) if source_dir else Path(__file__).resolve().parents[1] / 'output/shopping-product-sources'
    archive = root / ('catalog-' + fingerprint)
    archive.mkdir(parents=True, exist_ok=True)
    (archive / 'catalog.json').write_text(json.dumps(brief, ensure_ascii=False, indent=2), encoding='utf-8')
    (archive / 'analysis.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    return report

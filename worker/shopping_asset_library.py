"""Versioned shopping-only model/scene references, never retroactive longform defaults."""
import copy
import hashlib
import json
import re
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LIBRARY = json.loads((ROOT / 'auth-web/lib/shoppingAssetLibrary.v1.json').read_text(encoding='utf-8'))
CONTRACT = 'shopping_asset_plan/v1'
LABEL_KEYS = {'gender': ['any','female','male'], 'age_band': ['any','20s','30_40s','50_60s'],
              'body_type': ['any','slender','regular','fuller','athletic'], 'style': ['any','casual','office','sporty','classic','minimal']}
DIRECTIVE = ('[Shopping asset library] Use the frozen shopping_asset_plan for selected adult model identity, background and apparel storyboard. '
    'Neutral gray reference clothing and synthetic template-preview garments are NOT the sales product. '
    'Preserve this exact model face/body/age; replace only wardrobe with the exact reviewed product variant. '
    'Use actual reviewed product front and detail sources, keeping neckline, color, print, logo, closure, pocket and sleeve geometry. '
    'Unreviewed product URLs do not authorize a wearing image. Missing product views stay needs_source; never invent a back, lining, fabric or measured fit. '
    'At SCRIPT PLANNING time, retain the requested model-wearing composition and mark missing views as required source preparation. Do not replace the whole realistic clothing showcase with generic cards/diagrams merely because production review is a later stage. '
    'Each template shot becomes a source-bound scene/cut with hook/core/payoff and a planned share of the confirmed duration. '
    'Use fixed-camera readable shots, brief local hand/gaze changes and motivated cuts; no walking cycles, sliding figures or a rectangle carrying background pixels. '
    'For new default tops/outerwear video cuts choose a brief eyes-only gaze change with two visible open eyes; keep head, hands, body and garment fixed. The motion worker prepares and separately reviews source-bound eye apertures before generation. Preserve explicit user requests for different actions and route them to full-motion review; never silently replace them. '
    'Visual fitting is illustrative, not proof of size or performance. Plan preparation is not actual try-on generation or approval. ')


def selection(raw=None):
    if raw is None:
        return None
    def fail():
        raise ValueError('쇼핑 모델·착장 템플릿 선택을 확인하세요.')
    if not isinstance(raw, dict) or type(raw.get('version')) is not int or raw['version'] != 1 or raw.get('mode') not in ('auto','none','tops','outerwear'):
        fail()
    for key, rows in [('model_id',LIBRARY['models']),('template_id',LIBRARY['templates']),('background_id',LIBRARY['backgrounds'])]:
        if not isinstance(raw.get(key), str) or raw[key] != 'auto' and not any(row['id'] == raw[key] and row['status'] == 'ready' for row in rows):
            fail()
    prefs = raw.get('preferences')
    if not isinstance(prefs,dict) or any(prefs.get(k) not in allowed for k,allowed in LABEL_KEYS.items()):
        fail()
    template = next((t for t in LIBRARY['templates'] if t['id'] == raw['template_id']), None)
    if template and raw['mode'] in ('tops','outerwear') and template['garment_kind'] != raw['mode']:
        fail()
    return {k:raw[k] for k in ('version','mode','model_id','template_id','background_id')} | {'preferences':{k:prefs[k] for k in LABEL_KEYS}}


def _contains(text, word):
    text=unicodedata.normalize('NFKC', text).lower()
    return bool(re.search(r'\b'+re.escape(word)+r'\b',text,re.ASCII)) if re.fullmatch('[a-z0-9 ]+',word) else word in text


def infer_kind(product):
    primary=' '.join([product['name'],*[f['value'] for f in product['evidence'] if f['field']=='category']])
    secondary=' '.join(f['value'] for f in product['evidence'] if f['field'] in ('description','provided_detail'))
    for text in (primary,secondary):
        matches=[kind for kind,words in LIBRARY['garment_keywords'].items() if any(_contains(text,w) for w in words)]
        if len(matches)==1:
            return matches[0]
        if len(matches)>1:
            return None
    return None


def matching_models(prefs):
    return [m for m in LIBRARY['models'] if m['status']=='ready' and all(prefs[k]=='any' or m[k]==prefs[k] for k in ('gender','age_band','body_type'))
            and (prefs['style']=='any' or prefs['style'] in m['styles'])]


def infer_gender(product):
    text=unicodedata.normalize('NFKC',' '.join([product['name'],*[f['value'] for f in product['evidence'] if f['field']=='category']])).lower()
    if re.search(r'남녀공용|젠더리스|\bunisex\b|\bgenderless\b',text,re.ASCII):return None
    female=bool(re.search(r"여성|여자|여성용|\bwomen(?:'s)?\b|\bfemale\b|\bladies\b",text,re.ASCII))
    male=bool(re.search(r"남성|남자|남성용|\bmen(?:'s)?\b|\bmale\b",text,re.ASCII))
    return None if female==male else 'female' if female else 'male'


def resolve(raw, inferred=None, seed='', inferred_gender=None):
    chosen=selection(raw)
    if not chosen or chosen['mode']=='none':
        return None
    template=next((t for t in LIBRARY['templates'] if t['id']==chosen['template_id']),None)
    kind=(template['garment_kind'] if template else inferred) if chosen['mode']=='auto' else chosen['mode']
    if not kind:
        return None
    template=template or next(t for t in LIBRARY['templates'] if t['garment_kind']==kind and t['status']=='ready')
    if template['garment_kind']!=kind:
        raise ValueError('선택한 의류 유형과 착장 템플릿이 다릅니다.')
    effective={**chosen['preferences'],'gender':inferred_gender if chosen['preferences']['gender']=='any' and inferred_gender else chosen['preferences']['gender']}
    models=matching_models(effective)
    index=0
    for char in seed:
        index=(index*31+ord(char))%2147483647
    model=(models[index%len(models)] if models else None) if chosen['model_id']=='auto' else next(m for m in LIBRARY['models'] if m['id']==chosen['model_id'])
    if not model:
        raise ValueError('조건에 맞는 모델이 없습니다. 필터를 바꾸거나 모델을 직접 선택하세요.')
    background=LIBRARY['backgrounds'][0] if chosen['background_id']=='auto' else next(b for b in LIBRARY['backgrounds'] if b['id']==chosen['background_id'])
    return copy.deepcopy({'contract':CONTRACT,'selection':chosen,'garment_kind':kind,'model':model,'template':template,'background':background,
        'status':'references_prepared_product_images_need_review','effective_preferences':effective,'source_requirements':template['required_product_views'],'safeguards':LIBRARY['safeguards'],'library_version':LIBRARY['version']})


def verified_library_files(plan):
    """Resolve allowlisted immutable files; catalog metadata alone is not a local image."""
    template=next((t for t in LIBRARY['templates'] if t['id']==plan['template']['id'] and t['status']=='ready'),None)
    if template!=plan['template'] or plan['source_requirements']!=template['required_product_views']:
        raise ValueError('착장 템플릿 기준이 바뀌었습니다. 라이브러리에서 다시 선택하세요.')
    files=[]
    for kind,rows in [('model',LIBRARY['models']),('background',LIBRARY['backgrounds'])]:
        saved=plan[kind]
        approved=next((row for row in rows if row['id']==saved['id'] and row['status']=='ready'),None)
        if not approved or saved['reference']!=approved['reference']:
            raise ValueError('선택한 모델·배경 기준 이미지가 바뀌었습니다. 라이브러리에서 다시 선택하세요.')
        relative=approved['reference']['path'].lstrip('/')
        path=(ROOT/'auth-web/public'/relative).resolve()
        if not path.is_relative_to((ROOT/'auth-web/public/shopping-library/v1').resolve()) or not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest()!=approved['reference']['sha256']:
            raise ValueError('검수된 쇼핑 기준 이미지 파일을 확인하지 못했습니다.')
        files.append(str(path))
    return files


def scoped_shots(plan, image_count=None):
    """Derive explicit sources without changing immutable library templates."""
    base = copy.deepcopy(plan['template']['shots'])
    if image_count is None:
        return base
    if type(image_count) is not int or not 4 <= image_count <= 6:
        raise ValueError('상품 이미지 수는 4~6컷입니다.')
    details = [('neckline', '목선', 'neckline'), ('shoulder', '어깨', 'shoulder seam'),
               ('sleeve', '소매', 'sleeve and its visible stitching'), ('silhouette', '실루엣', 'visible front silhouette')]
    if image_count == 4:
        details = [('neckline', '목선·어깨', 'neckline and shoulder seam'), ('sleeve', '소매', 'sleeve and its visible stitching')]
    details = details[:image_count-2]
    weight = (1-base[0]['weight']-base[-1]['weight']) / len(details)
    return [base[0], *[{**base[1], 'id': 'detail_'+key, 'label': label, 'weight': weight,
        'direction': 'One distinct full-frame source shot of the source-visible '+feature+'. Preserve the reviewed selected garment geometry, color and stitching. No collage or invented hidden/rear detail.'}
        for key, label, feature in details], base[-1]]


def bind_report(report, raw, seed, seconds=None, image_count=None):
    if image_count is not None:
        report['shopping_shot_scope']={'contract':'shopping_shot_scope/v1','image_count':image_count}
    # Freeze even an auto selection that resolves to no apparel (e.g. electronics).
    if raw is not None:
        report['shopping_asset_selection']=selection(raw)
    plan=resolve(raw,report['shopping_video_plan'].get('apparel_kind'),seed,report['shopping_video_plan'].get('apparel_model_gender'))
    if not plan:
        return
    verified_library_files(plan)
    plan['product_fingerprint']=report['input_fingerprint']
    product=report.get('product') or {}
    options=product.get('selected_options') or report['shopping_video_plan'].get('selected_options')
    if options:
        plan['selected_options']=copy.deepcopy(options)
        plan['product_image_candidate_urls']=[i.get('url') if isinstance(i,dict) else i for i in product.get('images',[])]
    if seconds:
        shots=[]; clock=0.0
        source_shots=scoped_shots(plan,image_count)
        for i,shot in enumerate(source_shots):
            end=round(clock+seconds*shot['weight'],3) if i<len(source_shots)-1 else float(seconds)
            shots.append({**shot,'scene_id':'shop_'+shot['id'],'shorts_beat':'hook' if i==0 else 'payoff' if i==len(source_shots)-1 else 'core','planned_start':clock,'planned_end':end,'target_duration_seconds':round(end-clock,3)})
            clock=end
        plan['planned_shots']=shots
        if image_count is not None:
            plan['shot_scope']={'contract':'shopping_shot_scope/v1','image_count':image_count}
    from worker.shopping_ugc import tailor_assets
    tailor_assets(report,plan)
    report['shopping_asset_plan']=plan


def selection_changed(report, raw):
    frozen=report.get('shopping_asset_selection', (report.get('shopping_asset_plan') or {}).get('selection'))
    return frozen != selection(raw)


def stage_context(report):
    plan=report.get('shopping_asset_plan')
    if not plan:return {}
    result={'shopping_asset_plan':copy.deepcopy(plan),'shopping_library_reference_files':verified_library_files(plan)}
    if plan.get('product_views'):
        args=prepare_imagegen_arguments(plan,plan['product_views'],'Source-bound prompt preparation only.',wearing_reference=plan.get('wearing_reference'))
        wearing=[str(Path(plan['wearing_reference']['local_file']).resolve())] if plan.get('wearing_reference') else []
        result['shopping_wearing_reference_files']=wearing
        result['shopping_product_reference_files']=[p for p in args['referenced_image_paths'] if p not in result['shopping_library_reference_files']+wearing]
    return result


def bind_product_views(report, views):
    """The production operator binds actual reviewed sources before image prompt/generation work."""
    plan=report.get('shopping_asset_plan')
    if not plan:raise ValueError('이 상품에 적용할 모델·착장 템플릿이 없습니다.')
    product=report.get('product') or {}
    if product.get('selected_options'):
        plan['selected_options']=copy.deepcopy(product['selected_options'])
        plan['product_image_candidate_urls']=[i.get('url') if isinstance(i,dict) else i for i in product.get('images',[])]
    prepare_imagegen_arguments(plan,views,'Validate actual product reference handoff only.')
    plan['product_views']=copy.deepcopy(views)
    plan['status']='references_prepared_product_images_reviewed'
    return stage_context(report)


def bind_wearing_reference(report, reference):
    plan=report.get('shopping_asset_plan') or {}
    prepare_imagegen_arguments(plan,plan.get('product_views'), 'Validate one actual wearing reference, not all cuts or final output.',wearing_reference=reference)
    plan['wearing_reference']=copy.deepcopy(reference)
    plan['status']='one_wearing_reference_reviewed'
    return stage_context(report)


def prepare_imagegen_arguments(plan, product_views, prompt, *, wearing_reference=None):
    """Prepare real attachments only after source-bound product pixel review by the assigned operator."""
    from PIL import Image
    files=verified_library_files(plan)
    if not isinstance(product_views,dict):
        raise ValueError('실제 상품 사진 검수가 필요합니다.')
    references=[*[m['reference'] for m in LIBRARY['models']],*[b['reference'] for b in LIBRARY['backgrounds']],*[t['preview'] for t in LIBRARY['templates']]]
    forbidden={digest for ref in references for digest in (ref['sha256'],ref['source_png_sha256'])}
    for role in plan['source_requirements']:
        source=product_views.get(role) or {}; review=source.get('review') or {}
        path=Path(source.get('local_file') or '')
        if not path.is_file():
            raise ValueError('착장에 필요한 실제 상품 사진이 없습니다: '+role)
        digest=hashlib.sha256(path.read_bytes()).hexdigest()
        if digest in forbidden or digest!=source.get('sha256') or review.get('status')!='approved' or review.get('source_sha256')!=digest or source.get('product_fingerprint')!=plan['product_fingerprint']:
            raise ValueError('실제 상품·옵션에 묶인 이미지 검수가 필요합니다: '+role)
        if plan.get('selected_options'):
            expected=plan['selected_options'];variant=source.get('variant') or {}
            if variant.get('color_code')!=expected.get('color_code') or source.get('source_url') not in plan.get('product_image_candidate_urls',[]):
                raise ValueError('선택한 상품 색상과 해당 원본 이미지가 일치하지 않습니다: '+role)
        with Image.open(path) as image:
            image.load()
            if min(image.size)<256:
                raise ValueError('상품 사진의 해상도가 부족합니다: '+role)
        files.append(str(path.resolve()))
    if wearing_reference:
        ref=wearing_reference;path=Path(ref.get('local_file') or '');review=ref.get('review') or {}
        digest=hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else None
        if not digest or digest!=ref.get('sha256') or digest in forbidden or review.get('source_sha256')!=digest or review.get('status')!='approved' or ref.get('product_fingerprint')!=plan['product_fingerprint'] or ref.get('model_id')!=plan['model']['id']:
            raise ValueError('이 모델·상품에 묶인 실제 착장 기준 이미지 검수가 필요합니다.')
        with Image.open(path) as image:image.load()
        files.insert(0,str(path.resolve()))
    return {'prompt':DIRECTIVE+'\n'+prompt,'referenced_image_paths':list(dict.fromkeys(files)),'transparent_background':False}

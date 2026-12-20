"""Reviewed source-photo crops for shopping details, never simulated AI generation."""
import hashlib
import io
import json
from pathlib import Path
from PIL import Image, ImageOps


def detail_runner():
    # The standalone image executor has no legacy worker search path, unlike
    # script production. Keep this compatibility setup inside the isolated job.
    import sys
    worker_dir=str(Path(__file__).resolve().parent)
    if worker_dir not in sys.path:sys.path.insert(0,worker_dir)
    from worker.codex_content_runner import CodexStagedContentRunner
    return CodexStagedContentRunner()


def crop_box(value, size):
    box=value.get('box') or {}
    if any(type(box.get(k)) is not int for k in ('x','y','width','height')):
        raise ValueError('상품 상세 크롭은 원본 픽셀 정수 좌표가 필요합니다.')
    x,y,w,h=(box[k] for k in ('x','y','width','height'))
    if min(x,y)<0 or min(w,h)<256 or x+w>size[0] or y+h>size[1]:
        raise ValueError('상품 상세 크롭이 원본 범위를 벗어나거나 작습니다.')
    return x,y,w,h


def frame_bytes(raw, box):
    x,y,w,h=box
    with Image.open(io.BytesIO(raw)) as original:
        cropped=original.convert('RGB').crop((x,y,x+w,y+h))
        fitted=ImageOps.contain(cropped,(1080,1920),Image.Resampling.LANCZOS)
        frame=Image.new('RGB',(1080,1920),'#111827')
        frame.paste(fitted,((1080-fitted.width)//2,(1920-fitted.height)//2))
        output=io.BytesIO();frame.save(output,format='PNG')
    return output.getvalue()


def prepare_detail(executor, source, directory, runner=None):
    handoff=source.get('shopping_handoff') or {};record=executor.record
    if (record.get('context') or {}).get('shopping_automation') is not True or handoff.get('shot_role')!='product_detail':
        raise ValueError('원본 상세 처리 범위가 아닙니다.')
    detail=handoff.get('detail_source') or {};review=detail.get('review') or {}
    path=Path(detail.get('local_file','')).resolve()
    root=(executor.workspace/'output/codex-local-console').resolve()
    if not path.is_relative_to(root) or not path.is_file():raise ValueError('검수된 상품 원본 파일이 필요합니다.')
    raw=path.read_bytes();sha=hashlib.sha256(raw).hexdigest()
    if detail.get('sha256')!=sha or review.get('source_sha256')!=sha or review.get('status')!='approved' or detail.get('product_fingerprint')!=handoff.get('product_fingerprint'):
        raise ValueError('상품·옵션에 묶인 실제 원본 검수가 다릅니다.')
    with Image.open(io.BytesIO(raw)) as image:image.load();size=image.size
    if runner is None:
        runner=detail_runner()
        runner.cancel_check=executor.check_cancel
    from worker.generation_validation import validated_stage
    context={'image_prompt':handoff['image_prompt'],'source_size':size,'source_sha256':sha,'_local_image_paths':[str(path)]}
    feedback=None
    for attempt in range(3):
        executor.check_cancel()
        executor.phase(record['id'],'working','검수된 상품 원본에서 상세 구도를 준비합니다.')
        if feedback:context['previous_rejected_crop']=feedback
        proposal=validated_stage(lambda name,ctx,task:runner._stage('shopping-detail-'+record['id'],name,ctx,task),
            f'shopping_detail_crop_{record["attempt"]}_{attempt}',context,
            'Inspect the attached actual product photograph. Return {box:{x:int,y:int,width:int,height:int},evidence:string}. '
            'Choose ONE source-pixel crop for the requested garment detail. Coordinates are original pixels, never percentages. '
            'Keep the complete named garment feature readable; exclude ALL face fragments (lips, chin, jaw, nose, eyes, hair) and source corner logos/text. '
            'Only minimum lower-neck/arm skin may remain where necessary to show the garment. Prefer a portrait 9:16 region INSIDE the photograph, but do not cut the requested feature to force that ratio. '
            'The program will contain-resize with neutral padding; no generation, expansion, inpainting, retouching or new fabric information is allowed.',
            lambda v:crop_box(v,size))
        box=crop_box(proposal,size);rendered=frame_bytes(raw,box)
        output=directory/f'product-detail-{attempt+1}.png';output.write_bytes(rendered)
        # Vision attachments use the existing allowlisted console directory.
        # The registered original stays in this request's isolated attempt.
        reviewed=root/('shopping-detail-'+record['id'])/str(record['attempt'])
        reviewed.mkdir(parents=True,exist_ok=True)
        review_file=reviewed/output.name;review_file.write_bytes(rendered)
        executor.check_cancel()
        check=runner._stage('shopping-detail-'+record['id'],f'shopping_detail_crop_review_{record["attempt"]}_{attempt}',
            {**context,'box':box,'_local_image_paths':[str(path),str(review_file)]},
            'Compare attached ORIGINAL and actual CROPPED output pixels. Return {passed:boolean,issues:[string],evidence:string}. '
            'Check the requested garment feature is complete/readable, no facial fragment or corner logo/text remains, no feature is hidden in the lower subtitle area, and original garment color/seams/folds remain a proportional crop. '
            'Neutral padding/resizing are allowed and add no new source detail. Do not certify measured fit, microscopic fabric, AI generation, audio or final video.')
        if type(check.get('passed')) is not bool or not isinstance(check.get('issues'),list) or not isinstance(check.get('evidence'),str) or not check['evidence'].strip() or check['passed'] and check['issues']:
            raise ValueError('상품 상세 실제 출력 검수 근거가 필요합니다.')
        receipt={'contract':'shopping_source_detail/v1','request_id':record['id'],'attempt':record['attempt'],
            'source_sha256':sha,'source_box':box,'sha256':hashlib.sha256(rendered).hexdigest(),
            'product_fingerprint':handoff['product_fingerprint'],'generation_tool':'source_photo_crop','review':check}
        (directory/f'product-detail-review-{attempt+1}.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf-8')
        if check['passed']:
            # Reconstruct from the immutable original immediately before registration.
            if path.read_bytes()!=raw or frame_bytes(raw,box)!=output.read_bytes():raise ValueError('상품 상세 원본·크롭 픽셀이 변경됐습니다.')
            return output,{'sha256':receipt['sha256'],'width':1080,'height':1920,'file_size':len(rendered),'mime_type':'image/png',
                'generation_tool':'source_photo_crop','source_detail':receipt,
                'review_notes':check['evidence']+' · 검수된 원본 상품 사진의 크롭·비례 리사이즈이며 새 AI 이미지 생성이 아닙니다.'}
        feedback={'box':box,'review':check}
    raise ValueError('상품 원본 상세 구도의 실제 검토를 통과하지 못했습니다. 원본과 후보를 보존했습니다.')

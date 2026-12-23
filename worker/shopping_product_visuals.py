"""Source-first product storyboards and unchanged-photo framing, shopping only."""
import copy
import hashlib
import io
import json
from pathlib import Path
from PIL import Image, ImageOps

CONTRACT='shopping_product_visual_plan/v1'
MOVES=('push_in','pull_out','pan_left','pan_right','pan_up','pan_down')
DIRECTIVE=('Use the attached SELLER PRODUCT ORIGINALS as the primary visual assets. '
 'Build a product-specific promotional sequence: a readable hero, source-visible details, supported use/option information, and a closing product view. '
 'Never require a synthetic model, eyes-only animation, a fixed number of AI videos, or one unchanged still per scene. '
 'Use source_photo_motion for source-preserving editorial camera reveals; label it as photo animation, NOT AI footage or a real demonstration. '
 'The source_photo_motion executor keeps the complete selected source plane visible from the FIRST frame and provides only a bounded 1.00–1.06 camera accent. Its executable data is camera.kind; video_prompt is not a synthetic scene specification for this engine. Do not promise an initially hidden host/device, an offscreen reveal, a large crop-to-wide move or object motion. Introduce new details/context by cutting to another reviewed source shot. '
 'Use Flow only when a separately justified source-supported action benefits the message. Multiple AI cuts are allowed; do not invent hidden product views, features or performance. '
 'Preserve every spoken word and recording when revising an existing project. Screen labels are separate editable text, not baked into source imagery. ')

def source_first(request):
 settings=(request.get('web_brief') or {}).get('shopping_automation')
 return isinstance(settings,dict) and settings.get('source_strategy')=='product_originals'

def validate_plan(value,candidates,count,video_count=None):
 shots=value.get('shots') if isinstance(value,dict) else None
 if not isinstance(shots,list) or len(shots)!=count:raise ValueError('상품별 원본 컷 수가 기획과 다릅니다.')
 approved={c['id']:c for c in candidates};result=[]
 for i,s in enumerate(shots,1):
  candidate_id=s.get('candidate_id');box=s.get('box') or {}
  if type(candidate_id) is not int or candidate_id not in approved:
   raise ValueError(f'shots[{i-1}].candidate_id must be one INTEGER from {list(approved)}; received {candidate_id!r}. This is the source photo ID, not a new shot ID. Preserve valid boxes; do not invent a source.')
  c=approved[candidate_id]
  if not isinstance(s.get('source_evidence'),str) or not s['source_evidence'].strip():raise ValueError(f'shots[{i-1}].source_evidence must be one nonempty STRING describing the actual visible source, never an array of reference IDs.')
  with Image.open(c['local_file']) as image:w,h=image.size
  if any(type(box.get(k)) is not int for k in ('x','y','width','height')):raise ValueError('상품 원본 정수 크롭이 필요합니다.')
  x,y,bw,bh=(box[k] for k in ('x','y','width','height'))
  if min(x,y)<0 or min(bw,bh)<128 or x+bw>w or y+bh>h:raise ValueError('상품 구도가 원본 범위를 벗어났습니다.')
  subject=c.get('studio_subject_box')
  if subject and i in (1,count) and bw*bh>subject['width']*subject['height']*1.8:
   raise ValueError(f'shots[{i-1}] retains excessive empty studio margins. Use the measured studio_subject_box as a framing hint, preserve the complete hero and inspect actual edges; do not shrink the product under a generic title.')
  if subject and i in (1,count) and not (x<=subject['x'] and y<=subject['y'] and x+bw>=subject['x']+subject['width'] and y+bh>=subject['y']+subject['height']):
   raise ValueError(f'shots[{i-1}] cuts the measured complete hero envelope. Preserve the full product and its edge clearance; use another source for a detail.')
  if 1<i<count:
   for fx,fy,fw,fh in c.get('detail_face_exclusions',[]):
    overlaps=x<fx+fw and x+bw>fx and y<fy+fh and y+bh>fy
    coherent_portrait=x<=fx and y<=fy and x+bw>=fx+fw and y+bh>=fy+fh
    if overlaps and not coherent_portrait:
     raise ValueError(f'shots[{i-1}].box partially intersects the measured face {(fx,fy,fw,fh)}. Either crop below y={fy+fh} OR include the WHOLE face region as a coherent ORIGINAL source portrait. Do not cut lips/chin or sacrifice the garment neckline/shoulder just to exclude a complete source face. Preserve the named garment feature and source-visible sleeve margins.')
  camera=s.get('camera') or {}
  if camera.get('kind') not in MOVES or type(s.get('ai_video')) is not bool:raise ValueError('상품 카메라·영상 유형이 필요합니다.')
  if s['ai_video'] and (not str(s.get('video_prompt','')).strip() or not str(s.get('action_evidence','')).strip()):raise ValueError('AI 상품 영상은 실제 원본이 뒷받침하는 동작 근거가 필요합니다.')
  result.append({**copy.deepcopy(s),'scene_number':i,'scene_id':'product_'+str(i),'source_sha256':c['sha256'],
   'source_box':box,'source':copy.deepcopy(c),'camera':{'kind':camera['kind']},'label':str(s.get('label',''))[:100]})
  if subject:
   scale=min(1080/bw,1920/bh)
   result[-1]['framing_metrics']={'method':'neutral_studio_envelope_not_segmentation','source_sha256':c['sha256'],
       'subject_width_fraction':round(subject['width']*scale/1080,4),'subject_height_fraction':round(subject['height']*scale/1920,4),
       'actual_pixel_review_required':True}
 if video_count is not None and sum(s['ai_video'] for s in result)!=video_count:raise ValueError('지정한 AI 생성 영상 수와 원본 계획이 다릅니다.')
 return {'contract':CONTRACT,'strategy':'product_originals','shots':result,'quality_notes':value.get('quality_notes',[])}

def prepare_plan(report,candidates,runner,identity,request):
 settings=request['web_brief']['shopping_automation'];count=settings.get('image_count') or max(4,min(24,round(settings['target_seconds']/6)),settings.get('video_scene_count') or 0)
 candidates=copy.deepcopy(candidates)
 apparel=(report.get('shopping_video_plan') or {}).get('apparel_kind') in ('tops','outerwear')
 for candidate in candidates:
  with Image.open(candidate['local_file']) as original:candidate['width'],candidate['height']=original.size
  if not apparel and not request['web_brief'].get('existing_scenes'):
   from worker.shopping_editorial import studio_subject_box
   candidate['studio_subject_box']=studio_subject_box(candidate['local_file'])
  if apparel:
   import cv2
   pixels=cv2.imread(candidate['local_file']);detector=cv2.CascadeClassifier(cv2.data.haarcascades+'haarcascade_frontalface_default.xml')
   faces=detector.detectMultiScale(cv2.cvtColor(pixels,cv2.COLOR_BGR2GRAY),scaleFactor=1.1,minNeighbors=4,minSize=(70,70))
   candidate['detail_face_exclusions']=[[max(0,int(x-w*.1)),max(0,int(y-h*.15)),min(candidate['width']-max(0,int(x-w*.1)),int(w*1.2)),min(candidate['height']-max(0,int(y-h*.15)),int(h*1.55))] for x,y,w,h in faces]
 context={'product':report['product'],'source_photos':candidates,'scene_count':count,'explicit_ai_video_count':settings.get('video_scene_count'),
  'locked_scenes':request['web_brief'].get('existing_scenes'),'actual_visual_feedback':request['web_brief'].get('visual_feedback'),
  'allowed_candidate_ids':[c['id'] for c in candidates],
  'strict_field_types':{'candidate_id':'INTEGER from allowed_candidate_ids, never a shot identifier','source_evidence':'one nonempty STRING of actual source observations, never an array','ai_video':'BOOLEAN'},
  'apparel_detail_face_exclusions_required':apparel,
  'requested_format':settings.get('format'),'target_seconds':settings['target_seconds'],'camera_kinds':list(MOVES),
  '_local_image_paths':[c['local_file'] for c in candidates]}
 from worker.generation_validation import validated_stage
 from worker.shopping_editorial import concise_profile,concise_policy
 task=(DIRECTIVE+concise_profile(request)+
  ' Inspect ALL attached actual photos. Return {shots:[{candidate_id:INTEGER,box:{x:INTEGER,y:INTEGER,width:INTEGER,height:INTEGER},label:STRING,source_evidence:STRING,camera:{kind:STRING},ai_video:BOOLEAN,video_prompt:STRING,action_evidence:STRING}],quality_notes:[STRING]}. '
  'candidate_id MUST exactly equal an integer in allowed_candidate_ids (e.g. 1). It is NOT a new shot ID; never use source-1-hero or similar names. source_evidence MUST be one plain string of actual observations, not an array of IDs. '
  'Exactly scene_count shots in narrative order. Each source photo includes its EXACT original-pixel width and height; use these dimensions, never the attachment display size or guessed dimensions. Every integer crop must remain inside its original photo. Favor different relevant source photos; when one source is available use its genuinely visible details. '
  'The hero is the ACTUAL ITEM FOR SALE, not an accompanying laptop/phone/monitor, packaging or another brand logo. For a stand/accessory, tightly frame its complete feet/arc/contact structure, allowing the HOST DEVICE to be intentionally partial when needed; do not insist on preserving a whole laptop at the cost of a tiny stand. Start with the sales item itself dominating the product area; reserve the wider device/desk setup for the closing context. '
  'For an accessory opening, exclude the host device logo COMPLETELY with a source-supported rectangular crop when possible; never leave a chopped logo at the top of the source plane. Keep the whole sales-item arch and both feet. A physically wide stand should fill the available WIDTH without stretching to fill portrait height; the remaining clean area is for editable hook/subtitle text. '
  'For clothing specifications, exact-source camera reveals usually preserve seams better than synthetic cloth motion. For electronics/cosmetics use only visible controls/package/surface, never a fabricated test. '
  'No face replacement, synthetic wearing requirement, stitched collage, tiny unreadable crop, or invented rear view. For apparel, prefer product-only details with no face fragments. If the complete neckline/shoulder cannot survive that crop, retain the WHOLE original face as a coherent source portrait rather than cutting the garment or leaving isolated lips/chin. The supplied detail_face_exclusions must be wholly outside or wholly inside each detail crop, never partially cut. For cosmetics a source-supported face/lip detail can be appropriate. Select AI cuts from supported visual purpose, not a quota; honor explicit_ai_video_count only when grounded. '
  'When locked_scenes are supplied, preserve their order, narration and feature purpose; no new script is requested. Leave enough margin around every intended feature for the planned small camera move. ')
 accepted={}
 def verify(value):
  plan=validate_plan(value,candidates,count,settings.get('video_scene_count'));previews=[]
  if concise_profile(request) and not request['web_brief'].get('existing_scenes'):
   plan['editorial_profile']='concise_source/v1'
   plan['concise_edit']=concise_policy(request)
  for shot in plan['shots']:
   raw=Path(shot['source']['local_file']).read_bytes()
   if hashlib.sha256(raw).hexdigest()!=shot['source_sha256']:raise ValueError('기획 중 상품 원본이 변경되었습니다.')
   framed=frame_original(raw,shot['source_box']);sha=hashlib.sha256(framed).hexdigest()
   preview=Path(candidates[0]['local_file']).parent/(f"planned-{shot['scene_number']}-{sha}.png");preview.write_bytes(framed);previews.append(str(preview))
   shot['framed_sha256']=sha
  review=runner._stage('shopping-'+identity,'shopping_detail_original_storyboard_review',{'product':report['product'],'shots':plan['shots'],'locked_scenes':context['locked_scenes'],'apparel_detail_face_exclusions_required':apparel,
   'camera_execution':{'complete_framed_source_retained':True,'source_plane_safe_inset':.88,'maximum_zoom':1.06},
   '_local_image_paths':[c['local_file'] for c in candidates]+previews},
   'Independently inspect the attached original photographs followed by every framed promotional shot in order. Return {passed:boolean,evidence:string,issues:[string],quality_notes:[string]}. '
   'Verify every intended source-visible feature and selected color remains readable, full named seams/edges are not cut, no synthetic detail/face replacement, no invalid claims, varied motivated framing and camera clearance. '
   'Use camera_execution: this photo renderer insets and retains the COMPLETE framed source throughout its 1.00–1.06 camera accent. Do not invent future edge clipping from a static preview when the actual source crop is complete. For a physically wide accessory, judge sales-item WIDTH and readable shape, not an impossible requirement to fill portrait height. Clean hook/subtitle space is allowed; real excessive seller margins and a tiny sales item still fail. This is source planning before new narration exists; review locked narration only when actually supplied. '
   'For a new concise_source/v1 plan, inspect the actual portrait previews: the first hero must be immediately recognizable and fill the available product area, with essential edges intact; reject excessive empty seller margins, a tiny hero under a large title, or consecutive shots that reveal no new feature. A detail must really exist in the original. Do not invent a mask or tighten a pale/lifestyle image from a speculative pixel envelope. '
   'Identify the exact sales item from product.name. Reject an opening dominated by a host laptop/phone/monitor or its logo while the actual stand/accessory is a small subordinate detail. A host device can be intentionally partial; keep the complete sales product, its feet and contact geometry. Require a closer source-supported product-first opening and leave the full desk/device view for context later. '
   'For locked narration check each shot actually shows that same feature. For apparel, reject isolated partial facial fragments, including lips/chin, but a coherent WHOLE source-face portrait is valid for any shot when needed to retain the complete neckline or shoulder. Do not demand a face-free crop that necessarily cuts the named garment feature. A source-supported cosmetics face/lip detail can be appropriate. A partial source needs truthful limits. Fail uncertain or unsuitable crops with specific scene numbers and source-pixel corrections. ')
  if review.get('passed') is not True or not str(review.get('evidence','')).strip():raise ValueError('상품 원본 기획 구도 재검토 필요: '+json.dumps(review,ensure_ascii=False))
  for shot in plan['shots']:shot['frame_review']={**review,'source_sha256':shot['source_sha256'],'framed_sha256':shot['framed_sha256']}
  accepted['plan']=plan
 validated_stage(lambda name,ctx,task:runner._stage('shopping-'+identity,name,ctx,task),'shopping_detail_original_storyboard',context,task,verify)
 plan=accepted['plan'];plan['product_fingerprint']=report['input_fingerprint']
 report['shopping_product_visual_plan']=plan
 report['shopping_shot_scope']={'contract':'shopping_shot_scope/v1','image_count':count}
 report['automatic_media']={'product_views':{},'referenced_image_paths':list(dict.fromkeys(s['source']['local_file'] for s in plan['shots'])),'quality_notes':plan['quality_notes']}
 return plan

def frame_original(raw,box):
 with Image.open(io.BytesIO(raw)) as original:
  x,y,w,h=(box[k] for k in ('x','y','width','height'))
  if min(x,y)<0 or min(w,h)<128 or x+w>original.width or y+h>original.height:raise ValueError('원본 구도 범위가 다릅니다.')
  part=original.convert('RGB').crop((x,y,x+w,y+h));fitted=ImageOps.contain(part,(1080,1920),Image.Resampling.LANCZOS)
  frame=Image.new('RGB',(1080,1920),'#f4f3ef');frame.paste(fitted,((1080-fitted.width)//2,(1920-fitted.height)//2))
  b=io.BytesIO();frame.save(b,format='PNG');return b.getvalue()

def prepare_original(executor,source,directory,runner=None):
 handoff=source['shopping_handoff'];shot=handoff['product_original'];c=shot['source'];p=Path(c['local_file']).resolve()
 if (executor.record.get('context') or {}).get('shopping_automation') is not True:raise ValueError('상품 원본 처리 범위가 다릅니다.')
 from worker.shopping_reference_paths import reference_path
 p=reference_path(p,executor.workspace,source.get('source_job_id'))
 raw=p.read_bytes();sha=hashlib.sha256(raw).hexdigest()
 if sha!=shot['source_sha256'] or not shot.get('source_evidence'):raise ValueError('상품 원본 검토·해시가 다릅니다.')
 framed=frame_original(raw,shot['source_box']);target=directory/'product-original.png';target.write_bytes(framed)
 bound_review=shot.get('frame_review') or {}
 if (bound_review.get('passed') is True and bound_review.get('source_sha256')==sha
     and bound_review.get('framed_sha256')==hashlib.sha256(framed).hexdigest()):
  review=bound_review
 else:
  if runner is None:
   from worker.shopping_detail_source import detail_runner
   runner=detail_runner()
  review=runner._stage('shopping-'+executor.record['id'],'shopping_detail_original_frame_review',{'shot':shot,'_local_image_paths':[str(p),str(target)]},
   'Compare the two actual attached images: seller original and framed source crop. Return {passed:boolean,evidence:string,quality_notes:[string]}. '
   'Verify exact source-visible selected product/color, readable intended feature, no cut essential feature, no new/invented pixels in product, no claimed try-on or demonstration. This is unchanged-photo framing, not native image generation. ')
 if review.get('passed') is not True or not str(review.get('evidence','')).strip():raise ValueError('상품 원본 구도 검토 실패: '+json.dumps(review,ensure_ascii=False))
 if p.read_bytes()!=raw or frame_original(raw,shot['source_box'])!=target.read_bytes():raise ValueError('원본 사진이 구도 검토 중 변경되었습니다.')
 receipt={'contract':CONTRACT,'source_sha256':sha,'source_box':shot['source_box'],'camera':shot['camera'],'review':review,'sha256':hashlib.sha256(framed).hexdigest()}
 (directory/'product-original-review.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf8')
 return target,{'sha256':receipt['sha256'],'width':1080,'height':1920,'file_size':len(framed),'mime_type':'image/png',
  'generation_tool':'source_photo_crop','source_detail':receipt,'review_notes':review['evidence']+' · 상품 원본 사진 구도 가공, AI 이미지 생성 아님.'}

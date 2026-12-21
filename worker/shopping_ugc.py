"""Shopping-only observational UGC; AI presentation is never a customer review."""
import copy
import json
import re
from pathlib import Path

CATALOG=json.loads((Path(__file__).resolve().parents[1]/'auth-web/lib/shoppingUgcCatalog.json').read_text(encoding='utf8'))
DIRECTIVE=('REVIEW-STYLE UGC: This is an AI product presenter, NOT a real buyer testimonial. '
    'Follow the frozen ugc direction for casual Korean speech, category-specific presenter/use shots and motivated edits. '
    'Speak as an observer showing source-visible product details; no fabricated ownership, purchase, duration of use, '
    'satisfaction, endorsements, ratings, efficacy, tactile experience or measured performance. '
    'No talking-head-only slideshow. Show readable product evidence between presenter shots. '
    'AI wearing/usage imagery is illustrative and must retain the exact selected product and identity. '
    'Use restrained stationary hand/gaze gestures supported by actual prepared sources. For a small palm presentation, prepare a relaxed palm facing three-quarter toward the camera with naturally separated readable fingertips; keep the forearm fixed and use only a short wrist tilt of at most 5 degrees, then return. Never extend the arm toward a border. The generic eyes-only '
    'apparel preference does not replace the requested UGC gestures: use full-motion identity/product review. '
    'Put AI 연출 · 상품 소개 in screen_text as nonspoken editable disclosure; keep it separate from the cover headline. '
    'Do not describe direction, disclosure, speaker labels or metadata in spoken text. No music/SFX or paid voice review. ')

def direction(fmt,category):
    if fmt!='ugc_review':return None
    return {'contract':CATALOG['contract'],**copy.deepcopy(CATALOG['profiles'].get(category,CATALOG['profiles']['default'])),
            **{k:CATALOG[k] for k in ('speech','editing','motion','disclosure')},'verified_personal_experience':False}

def tailor_assets(report,plan):
    ugc=report['shopping_video_plan'].get('ugc')
    if not ugc:return
    if plan['selection']['background_id']=='auto':
        from worker.shopping_asset_library import LIBRARY
        plan['background']=copy.deepcopy(next(b for b in LIBRARY['backgrounds'] if b['id']=='living-warm' and b['status']=='ready'))
    for i,shot in enumerate(plan.get('planned_shots',[])):
        if shot['role']=='on_model_front':
            shot['direction']=('Same approved adult identity and exact source-bound garment in the selected everyday room. '
                'Stationary front medium shot, hands fully visible beside the torso and clear of the garment details. '
                'Reserve at least 10 percent of the frame width between every fingertip and the side edges across the entire planned gesture, including its furthest endpoint. '
                'Compose the resting hand inward enough for that full motion envelope; do not start an outward gesture with fingers already near the border. '
                'Repose BOTH arms, do not copy the reference arm pose: bend both elbows and hold both complete hands at lower-chest/upper-abdomen height, around 55–65 percent of image height. All fingertips and their motion envelope must remain above 75 percent, with the bottom 25 percent completely hand-free. Keep the quiet hand beside the upper abdomen, not hanging near the lower-right provider-mark/caption corner. '
                'Frame only the source-supported upper garment; if the seller hem is tucked/occluded, end the frame above it and never invent an untucked hem, garment length or back view. '
                'The person and shirt must continue naturally beyond the BOTTOM IMAGE EDGE; never terminate the torso inside the picture as a floating rectangular cutout with floor beneath it. '
                'Use an open-palm presentation three-quarter toward the camera with naturally separated readable fingers. Keep upper arm/forearm stationary and perform only one small wrist tilt of at most 5 degrees, return to the exact starting position and hold; never reach outward toward a frame edge or change finger spacing. No walking, body turn, pulling/stretching '
                'fabric, talking lips without synchronized speech, or eyes-only substitute. AI wearing example, not a measured fit.')
        shot['ugc_beat']='question' if i==0 else 'selection_tip' if i==len(plan['planned_shots'])-1 else 'product_observation'
    plan['ugc_direction']=copy.deepcopy(ugc)

def validate_output(index,value,report,scope=None):
    plan=(report or {}).get('shopping_video_plan') or {}
    if plan.get('format')!='ugc_review':return
    if index==0:
        scenes=value.get('scenes',[])
        forbidden=re.compile(r'내돈내산|광고\s*(?:아니|아님)|(?:제가|나는|저는|내가).{0,18}(?:구매했|샀|써\s*봤|써봤|사용해\s*봤|사용해봤|재구매|효과를?\s*봤)|(?:일주일|한\s*달|[0-9]+\s*(?:일|주|개월)).{0,12}(?:써|사용|착용)|I\s+(?:bought|purchased|tested|have\s+used)|my\s+(?:honest\s+)?review',re.I)
        for scene in scenes:
            for block in scene.get('spoken_blocks',[]):
                if forbidden.search(block.get('text','')):raise ValueError('UGC 소개에 확인되지 않은 개인 구매·사용 경험을 넣지 마세요.')
        labels=[t for s in scenes for t in s.get('screen_text',[])]
        if not any(CATALOG['disclosure'] in t for t in labels):raise ValueError('UGC AI 소개 표시는 낭독 제외 screen_text로 남기세요.')
    elif index==2 and report.get('shopping_asset_plan') and (scope or {}).get('video_scene_count')!=0:
        chosen=[s for s in value.get('selections',[]) if s.get('selected')]
        if not chosen:raise ValueError('UGC 인물 소개에는 상품을 가리지 않는 짧은 실제 동작 영상이 필요합니다.')
        if all(re.search(r'eyes.only|눈동자만|안구만',s.get('video_prompt',''),re.I) for s in chosen):raise ValueError('UGC 소개 동작을 눈동자만 움직이는 영상으로 대체하지 마세요.')

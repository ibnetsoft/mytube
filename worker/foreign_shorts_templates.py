"""One executable template catalog shared by the web and source-video worker."""
import json,math,re
from pathlib import Path
from worker.foreign_shorts_source import SourceError
CATALOG=json.loads((Path(__file__).resolve().parents[1]/'auth-web/lib/foreignShortsTemplates.json').read_text(encoding='utf-8'))
TEMPLATES={t['id']:t for t in CATALOG}
STYLE_KEYS=('template_id','narration','original_audio','layout','framing','caption_mode')

def style(value):
    result={k:value.get(k) for k in STYLE_KEYS}
    if result['template_id'] not in TEMPLATES or result['narration'] not in ('on','off') or result['original_audio'] not in ('keep','duck','mute') or result['layout'] not in ('portrait','square','square_panel') or result['framing'] not in ('contain','center_crop') or result['caption_mode'] not in ('context','translate','none'):raise SourceError('확정 템플릿·소리·화면 설정을 확인하세요.')
    if result['narration']=='off' and result['original_audio']=='duck' or result['narration']=='on' and result['caption_mode']=='translate':raise SourceError('내레이션·원음·번역 자막 조합을 확인하세요.')
    return result

def validate_recommendation(value,source):
    if not isinstance(value,dict) or value.get('template_id') not in TEMPLATES or type(value.get('confidence')) not in (float,int) or not math.isfinite(value['confidence']) or not 0<=value['confidence']<=1:raise SourceError('영상 추천 형식을 확인하세요.')
    for field in ('reasons','quality_notes'):
        if not isinstance(value.get(field),list) or not 1<=len(value[field])<=12 or any(not isinstance(v,str) or len(v)>1000 for v in value[field]):raise SourceError('실제 추천 근거와 한계를 기록하세요.')
    value['suggested_style']=style(value.get('suggested_style') or {})
    if value['suggested_style']['template_id']!=value['template_id']:raise SourceError('추천과 템플릿 설정이 다릅니다.')
    if not isinstance(value.get('alternatives'),list) or len(value['alternatives'])>3 or any(a.get('template_id') not in TEMPLATES or not isinstance(a.get('reason'),str) for a in value['alternatives']):raise SourceError('대안 템플릿을 확인하세요.')
    value={k:value[k] for k in ('template_id','confidence','reasons','suggested_style','alternatives','quality_notes')}
    value['video_id']=source['id'];value['source_sha256']=source['sha256']
    value['channel_id']=source.get('channel_id') if re.fullmatch(r'UC[A-Za-z0-9_-]{22}',source.get('channel_id') or '') else None
    value['channel_title']=source.get('channel_title') or ''
    return value

def validate_edit_plan(plan,source,settings):
    selected=style(settings);template=TEMPLATES[selected['template_id']]
    if not isinstance(plan,dict) or not isinstance(plan.get('title'),str) or not plan['title'].strip() or not isinstance(plan.get('quality_notes'),list) or any(not isinstance(n,str) for n in plan['quality_notes']):raise SourceError('편집 계획과 검토 메모를 확인하세요.')
    scenes=plan.get('scenes')
    if not isinstance(scenes,list) or not 1<=len(scenes)<=30:raise SourceError('편집 구간은 1~30개입니다.')
    previous=0;total=0
    for s in scenes:
        a,b=s.get('source_start'),s.get('source_end');text=s.get('text')
        if type(a) not in (int,float) or type(b) not in (int,float) or not math.isfinite(a+b) or a<previous or not a+.25<=b<=source['duration']+.01:raise SourceError('원본 구간의 순서·길이를 확인하세요.')
        if not isinstance(s.get('reason'),str) or not s['reason'].strip() or not isinstance(text,str):raise SourceError('구간의 실제 사건과 편집 이유를 기록하세요.')
        s['text']=text=text.strip();needed=selected['narration']=='on' or selected['caption_mode']=='translate'
        if len(text)>500 or needed and not text:raise SourceError('선택한 음성·자막 방식의 실제 문장이 필요합니다.')
        if text and (settings['language']=='ko' and not re.search('[가-힣]',text) or settings['language']=='ja' and not re.search(r'[ぁ-ゟ゠-ヿ一-鿿]',text)):raise SourceError('선택한 언어로 설명·자막을 작성하세요.')
        if selected['narration']=='off' and selected['caption_mode']=='context' and len(text)>template['max_caption_chars']:raise SourceError('이 템플릿의 상황 자막을 짧게 줄이세요.')
        if selected['caption_mode']=='translate':
            ca,cb=s.get('caption_start'),s.get('caption_end')
            if type(ca) not in (int,float) or type(cb) not in (int,float) or not a<=ca<cb<=b:raise SourceError('번역 자막을 원래 발화 시점에 연결하세요.')
        total+=b-a;previous=b
    if selected['narration']=='off' and total>settings['target_seconds']+.05:raise SourceError('원본 사건 구간이 목표 길이를 초과합니다.')
    if selected['narration']=='on' and sum(len(s['text']) for s in scenes)>settings['target_seconds']*(7 if settings['language']=='ja' else 5):raise SourceError('목표 길이에 맞게 내레이션을 줄이세요.')
    return plan

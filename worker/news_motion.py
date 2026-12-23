"""Moving documentary backgrounds, bounded data overlays and objective pacing repair."""
import math,re
from worker.foreign_shorts_source import SourceError
PROFILE='motion_overlay_v1'
def enabled(plan):return plan.get('presentation')==PROFILE
def maximum(asset):return 4 if asset['kind']=='image' else 7
def overlay_data(plan,scene,asset,shot,duration=None):
    overlay=shot.get('overlay')
    if not overlay:return None
    by={a['id']:a for a in plan['media_catalog']};chart=by.get(overlay.get('asset_id'))
    if asset['kind']!='video' or asset.get('authorship') or not chart or chart.get('authorship')!='source_bound_infographic/v1' or chart.get('chart_scene')!=scene+1:raise SourceError('반투명 정보는 해당 장면의 검증된 도식과 실제 동영상 위에만 배치하세요.')
    start=overlay.get('start');span=overlay.get('duration');rows=overlay.get('rows',list(range(len(chart['chart_spec']['rows']))))
    if type(start) not in (int,float) or not math.isfinite(start) or not .3<=start<=2 or type(span) not in (int,float) or not math.isfinite(span) or not 2<=span<=6 or duration is not None and start+span>duration-.15:raise SourceError('정보 노출은 2~6초, 시작·끝에 전환 여유를 두세요.')
    if overlay.get('layout','left') not in ('left','right','top') or not isinstance(rows,list) or not 1<=len(rows)<=2 or any(type(i) is not int or not 0<=i<len(chart['chart_spec']['rows']) for i in rows) or len(set(rows))!=len(rows):raise SourceError('한 화면에는 근거 있는 정보 1~2개만 배치하세요.')
    measurement=overlay.get('measurement')
    if measurement:
        spec=chart['chart_spec'];name=measurement.get('subject','');norm=lambda x:re.sub(r'[^가-힣a-z0-9]','',x.lower())
        if spec['kind']!='dimensions' or len(norm(name))<4 or norm(name) not in norm(asset.get('description','')) or norm(name) not in norm(spec['title']+' '+plan['scenes'][scene]['text']):raise SourceError('길이선은 공표 제원의 실제 대상 함정에만 연결하세요. 다른 배의 길이처럼 표시할 수 없습니다.')
        keys=measurement.get('keyframes',[])
        if len(keys)!=3:raise SourceError('선수·선미 위치를 시작·중간·끝 실제 화면에서 지정하세요.')
        for key in keys:
            points=[key.get('bow'),key.get('stern')]
            if any(not isinstance(p,list) or len(p)!=2 or any(type(v) not in (int,float) or not math.isfinite(v) for v in p) or not .02<=p[0]<=.98 or not .2<=p[1]<=.72 for p in points):raise SourceError('잘린 선체나 화면 밖에 길이선을 그릴 수 없습니다.')
            if abs(points[0][0]-points[1][0])<.3 or abs(points[0][1]-points[1][1])>.18:raise SourceError('길이 설명은 선수·선미가 모두 보이는 측면 구도를 선택하세요.')
    return chart
def validate(plan,visuals,total):
    by={a['id']:a for a in plan['media_catalog']};video=photo=information=ceremony=0;measures=dimensions=0;long=[]
    for i,scene in enumerate(visuals):
        for n,s in enumerate(scene['shots']):
            a=by[s['asset_id']]
            if a.get('authorship')=='source_bound_infographic/v1':raise SourceError('독립 그래픽 화면 대신 실제 동영상 위에 반투명 정보를 배치하세요.')
            if s['duration']>maximum(a)+.001:long.append(f'{i+1}.{n+1} {s["duration"]:.2f}초')
            if a['kind']=='video':video+=s['duration']
            else:photo+=s['duration']
            if a.get('coverage')=='ceremony':ceremony+=s['duration']
            chart=overlay_data(plan,i,a,s,s['duration'])
            if chart:information+=s['overlay']['duration'];measures+=bool(s['overlay'].get('measurement'));dimensions+=chart['chart_spec']['kind']=='dimensions'
    if long:raise SourceError('긴 정지·단일 구간 자동 재편집 필요: '+', '.join(long))
    if video/total<.85-1e-6 or photo/total>.15+1e-6:raise SourceError(f'관련 동영상이 {video:.2f}/{total:.2f}초입니다. 동영상 85% 이상·사진 15% 이하로 재선정하세요.')
    if not .25-1e-6<=information/total<=.60+1e-6 or ceremony/total>.1001:raise SourceError('정보 노출 25~60%·진수식 10% 이하로 실제 동영상을 구성하세요.')
    if plan.get('analysis',{}).get('visual_subject_kind')=='naval' and any(a.get('chart_spec',{}).get('kind')=='dimensions' for a in by.values()) and not dimensions:raise SourceError('공개 제원을 실제 동영상 위의 수치 도식으로 연결하세요. 전체 측면이 확인되면 선수·선미 길이선을 사용하세요.')
    return {'version':PROFILE,'video_seconds':video,'photo_seconds':photo,'overlay_seconds':information,'ceremony_seconds':ceremony,'long_static_shots':long,'measurement_shots':measures,'dimension_shots':dimensions,'needs_repair':False}

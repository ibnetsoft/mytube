"""Fit reviewed choices to integer frames without changing subjects, starts or speech."""
import copy,math
import numpy as np
from scipy.optimize import Bounds,LinearConstraint,milp
from scipy.sparse import coo_matrix
from worker.foreign_shorts_source import SourceError

def fit(plan,timeline,total,fps=30,transition=.3):
    from worker.news_media_render import shot_schedule
    from worker.news_motion import enabled,maximum,overlay_data
    motion=enabled(plan)
    if len(plan['scenes'])!=len(plan.get('visual_edit',[])) or len(timeline)!=len(plan['scenes']):raise SourceError('시간 보정에 모든 장면의 실제 시계와 선택 컷이 필요합니다.')
    assets={a['id']:a for a in plan['media_catalog']};chosen=[];groups=[];previous=0
    for i,edit in enumerate(plan['visual_edit']):
        if edit.get('scene')!=i+1 or not 1<=len(edit.get('shots',[]))<=(12 if motion else 5):raise SourceError(f'장면 {i+1}의 선택 컷이 필요합니다.')
        stop=round((timeline[i+1]['start'] if i+1<len(timeline) else total)*fps);length=stop-previous;previous=stop
        weights=[s.get('weight',1) for s in edit['shots']]
        if any(type(w) not in (int,float) or not math.isfinite(w) or not 0<w<=10 for w in weights):raise SourceError('시간 보정할 컷의 상대 선호도를 확인하세요.')
        group=[]
        for j,shot in enumerate(edit['shots']):
            a=assets.get(shot.get('asset_id'));start=shot.get('start')
            if not a or type(start) not in (int,float) or not math.isfinite(start) or start<0:raise SourceError('시간 보정은 기존 자료와 검토한 시작점만 사용합니다.')
            handle=transition if i<len(plan['scenes'])-1 or j<len(edit['shots'])-1 else 0
            cap=maximum(a) if motion else 16;minimum=2
            safe=plan.get('_source_safe_caps',{}).get(f'{i+1}:{j+1}')
            if safe:
                if safe.get('asset_id')!=a['id'] or safe.get('start')!=start:raise SourceError('검수를 통과한 다른 컷의 원본·시작점을 유지하세요.')
                cap=min(cap,safe['frames']/fps)
            if motion and shot.get('overlay'):
                overlay_data(plan,i,a,shot);minimum=max(minimum,shot['overlay']['start']+2+.2)
            if a['kind']=='video':
                window=next((w for w in a.get('sampled_windows',[]) if w['start']==start),None)
                if not window:raise SourceError(f'장면 {i+1} 컷 {j+1}: 검토한 촬영 구간이 없습니다.')
                cap=min(cap,a['duration']-start-handle,window['end']-start-handle)
            elif start!=0:raise SourceError('사진은 검토한 원본 전체를 사용하세요.')
            group.append(len(chosen));chosen.append({'scene':i,'shot':j,'asset':a,'start':start,'cap':cap,'minimum':minimum,'overlay':shot.get('overlay'),'handle':handle,'desired':length*weights[j]/sum(weights)})
        groups.append((group,length))
    # A chosen source interval cannot trespass into another chosen interval, in any scene.
    for n,item in enumerate(chosen):
        same=[x for k,x in enumerate(chosen) if k!=n and x['asset']['sha256']==item['asset']['sha256']]
        if item['asset']['kind']=='image' and same or any(x['start']==item['start'] for x in same):raise SourceError('같은 사진 또는 원본 시작점이 중복 선택됐습니다. 다른 실제 구도를 선택하세요.')
        later=[x['start'] for x in same if x['start']>item['start']]
        if later:item['cap']=min(item['cap'],min(later)-item['start']-item['handle'])
    count=len(chosen);rows=[];cols=[];values=[];low=[];high=[]
    def constraint(coefficients,lower,upper):
        row=len(low);low.append(lower);high.append(upper)
        for col,value in coefficients.items():rows.append(row);cols.append(col);values.append(value)
    caps=[math.floor(x['cap']*fps+1e-7) for x in chosen]
    floors=[math.ceil(x['minimum']*fps-1e-7) for x in chosen]
    for ids,length in groups:
        maximum_frames=sum(caps[k] for k in ids)
        if maximum_frames<length or length<sum(floors[k] for k in ids):raise SourceError(f"장면 {chosen[ids[0]]['scene']+1}: 선택 구간 최대 {maximum_frames/fps:.2f}초, 필요한 길이 {length/fps:.2f}초. 다른 검토 구간·사진·해당 장면 그래픽을 선택하세요.")
        constraint({k:1 for k in ids},length,length)
        for k in ids:
            for other in ids:
                if k!=other:constraint({k:1,other:-4},-np.inf,0)
    for k,item in enumerate(chosen):constraint({k:1,count+k:-1,count*2+k:1},item['desired'],item['desired'])
    frames=round(total*fps);graphics={k:1 for k,x in enumerate(chosen) if x['asset'].get('authorship')=='source_bound_infographic/v1'};ceremony={k:1 for k,x in enumerate(chosen) if x['asset'].get('coverage')=='ceremony'}
    span_items=[k for k,x in enumerate(chosen) if motion and x['overlay']];span_count=len(span_items)
    if motion:
        video={k:1 for k,x in enumerate(chosen) if x['asset']['kind']=='video' and not x['asset'].get('authorship')}
        constraint(video,math.ceil(total*fps*.85),np.inf)
        if not span_items:raise SourceError('실제 동영상 위에 해당 장면의 정보 오버레이를 배치하세요.')
        for n,k in enumerate(span_items):
            span=count*3+n;plus=count*3+span_count+n;minus=count*3+span_count*2+n;o=chosen[k]['overlay']
            constraint({k:1,span:-1},math.ceil((o['start']+.2)*fps-1e-7),np.inf)
            constraint({span:1,plus:-1,minus:1},o['duration']*fps,o['duration']*fps)
        constraint({count*3+n:1 for n in range(span_count)},math.ceil(total*fps*.25),math.floor(total*fps*.60))
    else:constraint(graphics,math.ceil(total*fps*.25),math.floor(total*fps*.60))
    if ceremony:constraint(ceremony,0,math.floor(total*fps*.10))
    if any(cap<2*fps for cap in caps):raise SourceError('선택 구간 사이에 2초와 전환 여유를 확보할 수 없습니다. 중복·인접 시작점을 다시 선택하세요.')
    matrix=coo_matrix((values,(rows,cols)),shape=(len(low),count*3+span_count*3)).tocsc()
    objective=np.r_[np.zeros(count),np.ones(count*2),np.zeros(span_count),np.full(span_count*2,8)]
    integral=np.r_[np.ones(count),np.zeros(count*2),np.ones(span_count),np.zeros(span_count*2)]
    lower=np.r_[floors,np.zeros(count*2),np.full(span_count,2*fps),np.zeros(span_count*2)]
    upper=np.r_[caps,np.full(count*2,np.inf),np.full(span_count,6*fps),np.full(span_count*2,np.inf)]
    result=milp(objective,integrality=integral,bounds=Bounds(lower,upper),constraints=LinearConstraint(matrix,low,high),options={'time_limit':5,'mip_rel_gap':.001})
    if result.x is None:raise SourceError('선택 컷으로 장면 길이·그래프 25~60%·진수식 10%·중복 금지를 동시에 맞출 수 없습니다. 선택을 바꾸거나 녹음 전 대본을 재구성하세요.')
    fitted=copy.deepcopy(plan);allocated=[int(round(x)) for x in result.x[:count]]
    for ids,_ in groups:
        largest=max(allocated[k] for k in ids)
        for k in ids:
            item=chosen[k];fitted['visual_edit'][item['scene']]['shots'][item['shot']]['weight']=2*allocated[k]/largest
    for n,k in enumerate(span_items):
        item=chosen[k];fitted['visual_edit'][item['scene']]['shots'][item['shot']]['overlay']['duration']=int(round(result.x[count*3+n]))/fps
    # This independent production validator remains authoritative after the solver.
    shot_schedule(fitted,timeline,total,fps,transition,subject_mode=True,explainer_mode=True)
    return fitted

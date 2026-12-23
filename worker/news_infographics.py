"""Source-bound animated charts, not third-party artwork or invented scores."""
import json,re,math
from urllib.parse import urlsplit
from pathlib import Path
from PIL import Image,ImageDraw
from worker.foreign_shorts_source import SourceError,digest
from worker.political_news_plan import fingerprint
from worker.news_fonts import font

CONTRACT=Path(__file__).resolve().parents[1]/'docs/NEWS_EXPLAINER_CONTRACT.md'
LICENSE='AIR-Studio-original'
def validate_spec(spec,sources):
    by={s['id']:s for s in sources}
    if not isinstance(spec,dict) or spec.get('kind') not in ('bars','lengths','dimensions','process') or not isinstance(spec.get('title'),str) or not 1<=len(spec['title'])<=44:raise SourceError('인포그래픽 유형·제목을 확인하세요.')
    rows=spec.get('rows',[])
    if not 2<=len(rows)<=4:raise SourceError('인포그래픽은 근거가 있는 2~4개 항목이 필요합니다.')
    if spec['kind']=='dimensions' and (len(rows)!=2 or spec.get('unit')!='m'):raise SourceError('치수 도식은 같은 m 단위의 길이·폭 두 항목이 필요합니다.')
    if spec['kind']=='dimensions' and any(len(str(r.get('label','')))>8 for r in rows):raise SourceError('치수 도식의 항목 이름을 짧게 쓰세요.')
    if len(spec.get('note',''))>90:raise SourceError('인포그래픽 주석이 너무 깁니다.')
    if spec['kind']!='process' and (not isinstance(spec.get('unit'),str) or not 1<=len(spec['unit'])<=12):raise SourceError('그래프 단위가 필요합니다.')
    for row in rows:
        if not isinstance(row.get('label'),str) or not 1<=len(row['label'])<=24:raise SourceError('비교 항목 이름을 확인하세요.')
        source=by.get(row.get('source_id'));quote=row.get('quote','')
        if not source or not isinstance(quote,str) or not 12<=len(quote)<=600 or re.sub(r'\s','',quote) not in re.sub(r'\s','',source['text']):raise SourceError('그래프 데이터의 실제 원문 근거가 필요합니다.')
        if spec['kind']=='process':
            if not isinstance(row.get('value'),str) or not 1<=len(row['value'])<=38:raise SourceError('설명 도식 항목을 확인하세요.')
        else:
            value=row.get('value')
            if type(value) not in (int,float) or not math.isfinite(value) or value<=0:raise SourceError('유효한 그래프 수치가 필요합니다.')
            numeric=lambda n:bool(re.search(r'(?<![\d.])'+re.escape(f'{n:g}')+r'(?![\d.])',quote.replace(',','')))
            conversion=row.get('calculation')
            if conversion:
                if not isinstance(conversion,dict) or conversion.get('conversion')!='ft_to_m' or spec['unit']!='m' or type(conversion.get('input')) not in (int,float) or not math.isfinite(conversion['input']) or type(conversion.get('digits')) is not int or not 0<=conversion['digits']<=2 or not numeric(conversion['input']) or not re.search(r'\bfeet\b|\bft\b|피트',quote,re.I) or not re.search(r'피트|feet|\bft\b',spec.get('note',''),re.I) or abs(value-round(conversion['input']*.3048,conversion['digits']))>1e-8:raise SourceError('그래프의 원문 단위 환산·반올림 근거가 다릅니다.')
            elif not numeric(value):raise SourceError('그래프 수치가 인용 원문에 없습니다. 임의 점수·비율을 만들지 마세요.')
    return spec

def validate_analysis(plan,sources):
    analysis=plan.get('analysis',{});ids={s['id'] for s in sources}
    if not isinstance(analysis.get('question'),str) or len(analysis['question'])<10 or not isinstance(analysis.get('payoff'),str) or len(analysis['payoff'])<15:raise SourceError('기사 밖에서 답할 질문과 시청자가 얻을 결론이 필요합니다.')
    comparisons=analysis.get('comparisons',[])
    if not isinstance(comparisons,list) or len(comparisons)<2 or any(not c.get('basis') or not c.get('source_ids') or not set(c['source_ids'])<=ids for c in comparisons):raise SourceError('기존 기준·관련 외부 사례와 비교할 근거가 필요합니다.')
    specs=[s['infographic'] for s in plan['scenes'] if s.get('infographic')]
    if len(specs)<2 or not any(s.get('kind') in ('bars','lengths','dimensions') for s in specs):raise SourceError('수치 그래프와 설명 도식을 실제 영상에 교차 배치해야 합니다.')
    for spec in specs:validate_spec(spec,sources)

def frame(spec,progress):
    im=Image.new('RGB',(1920,1080),'#07131f');d=ImageDraw.Draw(im);colors=['#42e2d4','#5a9bff','#ffb858','#b19bff']
    for x in range(80,1880,80):d.line((x,290,x,730),fill='#112839',width=1)
    d.text((82,215),spec['title'],font=font(55,'ko'),fill='white')
    rows=spec['rows'];step=138 if len(rows)<=3 else 108;y0=345
    if spec['kind']=='dimensions':
        length,beam=[float(r['value']) for r in rows];scale=min(1080/length,300/beam);target=length*scale;w=target*progress;h=beam*scale
        d.rounded_rectangle((420,440,420+max(1,w),440+h),radius=min(30,max(1,w/2)),fill='#16475a',outline=colors[0],width=5)
        d.line((420,385,420+target,385),fill=colors[0],width=4);d.line((1555,440,1555,440+h),fill=colors[1],width=4)
        d.text((650,305),f"{rows[0]['label']} {length:g}m",font=font(54,'ko'),fill=colors[0]);d.text((1575,450),rows[1]['label'],font=font(36,'ko'),fill=colors[1]);d.text((1575,505),f'{beam:g}m',font=font(46,'ko'),fill=colors[1])
        d.text((430,690),'공개 제원에 따른 비례 도식',font=font(29,'ko'),fill='#b6cddd')
    elif spec['kind']!='process':
        highest=max(float(r['value']) for r in rows);axis=math.ceil(highest/20)*20
        x0=500;width=1120
        for tick in range(5):
            x=x0+width*tick/4;d.line((x,310,x,730),fill='#254054',width=2);d.text((x-12,735),f'{axis*tick/4:g}',font=font(26,'ko'),fill='#a4b9cb')
        for i,row in enumerate(rows):
            y=y0+i*step;d.text((82,y+6),row['label'],font=font(43,'ko'),fill='#e1edf5');w=width*float(row['value'])/axis*progress
            if w>2:d.rounded_rectangle((x0,y,x0+w,y+65),radius=8,fill=colors[i])
            # Fixed exact labels remain readable while bars grow.
            d.text((1640,y+2),f"{row['value']:g}",font=font(53,'ko'),fill=colors[i])
        d.text((1750,735),spec['unit'],font=font(30,'ko'),fill='#b6cddd')
    else:
        for i,row in enumerate(rows):
            y=y0+i*step;d.rounded_rectangle((82,y,1820,y+105),radius=15,fill='#122c3e');d.rectangle((82,y,92,y+105),fill=colors[i]);d.text((118,y+13),row['label'],font=font(35,'ko'),fill=colors[i]);d.text((650,y+21),row['value'],font=font(39,'ko'),fill='white')
            if i<len(rows)-1:d.line((180,y+108,180,y+step-6),fill=colors[i],width=max(1,round(6*progress)))
    # Subtitles occupy the area below the plotting field.
    note=spec.get('note','')
    if re.search(r'운용\s*절차.*나타내지',note):note=''
    if note:d.text((82,780),note,font=font(29,'ko'),fill='#c0d1df')
    return im

def author_assets(plan,sources,directory,run,check=lambda:None):
    home=Path(directory)/'infographics';home.mkdir(exist_ok=True);result=[]
    for i,scene in enumerate(plan['scenes']):
        spec=scene.get('infographic')
        if not spec:continue
        validate_spec(spec,sources);binding=fingerprint({'spec':spec,'sources':[(s['id'],s['page_sha256']) for s in sources],'version':1});folder=home/binding[:16];folder.mkdir(exist_ok=True);out=folder/'chart.mp4'
        if not out.exists():
            for n in range(31):
                check();progress=1-(1-n/30)**3;frame(spec,progress).save(folder/f'frame-{n:03d}.png')
            run(['-y','-v','error','-framerate','30','-i',str(folder/'frame-%03d.png'),'-vf','tpad=stop_mode=clone:stop_duration=14','-t','15','-an','-c:v','libx264','-threads','4','-preset','veryfast','-crf','18','-pix_fmt','yuv420p',str(out)],timeout=300)
        source=next(s for s in sources if s['id']==spec['rows'][0]['source_id']);spec_json=json.dumps(spec,ensure_ascii=False,sort_keys=True,separators=(',',':'))
        cited=[s for s in sources if s['id'] in {r['source_id'] for r in spec['rows']}]
        credit='자체 제작 · '+' / '.join(urlsplit(s['url']).hostname.replace('www.','')+' '+(s.get('published_at') or '작성일 미확인') for s in cited)
        result.append({'id':digest(out)[:16],'sha256':digest(out),'file':str(out.resolve()),'kind':'video','url':'air-studio://infographics/'+binding,'page_url':source['url'],'page_sha256':source['page_sha256'],'policy_url':'air-studio:original-graphic/v1','policy_sha256':digest(CONTRACT),'license':LICENSE,'authorship':'source_bound_infographic/v1','authored_spec_json':spec_json,'authored_spec_sha256':fingerprint(spec),'chart_scene':i+1,'chart_spec':spec,'source_id':source['id'],'credit':credit,'description':'Animated source-verified data graphic. '+spec_json,'depiction':'data_graphic','date':'','coverage':'infographic'})
    return result

"""Transparent information on continuously playing real footage, not a dark slide."""
import math,re
from PIL import Image,ImageDraw
from worker.news_fonts import font
from worker.political_news_render import wrap
from worker.news_caption_numbers import screen_text

def display_value(row,overlay,kind,unit):
    value=str(row['value'])+(unit if kind!='process' else '')
    date=(overlay.get('_source_dates',{}).get(row.get('source_id')) or '')
    year=re.match(r'^(\d{4})-',date)
    if year:
        value=re.sub(r'지난해\s*(\d{1,2})월',lambda m:f'{int(year[1])-1}-{int(m[1]):02d}',value)
        match=re.fullmatch(r'(\d{1,2})월\s*(\d{1,2})일',value)
        if match:value=f'{year[1]}-{int(match[1]):02d}-{int(match[2]):02d}'
    return screen_text(value)

def display_title(spec,overlay):
    ids={row.get('source_id') for row in spec['rows']}
    if len(ids)!=1:return spec['title']
    source=overlay.get('_source_titles',{}).get(next(iter(ids)),'');story=overlay.get('_story_text','');normalize=lambda s:re.sub(r'[^가-힣a-z0-9]','',s.lower())
    names=[name for name in re.findall(r"[‘“'\"]([^’”'\"]{2,35})[’”'\"]",source) if normalize(name) in normalize(story)]
    names=list(dict.fromkeys(names))
    return names[0]+' · '+spec['title'] if len(names)==1 and normalize(names[0]) not in normalize(spec['title']) else spec['title']

def wrap_words(draw,text,face,width):
    lines=[];line=''
    for word in text.split():
        candidate=(line+' '+word).strip()
        if line and draw.textlength(candidate,font=face)>width:lines.append(line);line=''
        if draw.textlength(word,font=face)>width:
            parts=wrap(draw,word,face,width)
            if line:lines.append(line);line=''
            lines.extend(parts[:-1]);line=parts[-1]
        else:line=(line+' '+word).strip()
    if line:lines.append(line)
    return lines

def layer(spec,overlay,time):
    im=Image.new('RGBA',(1920,1080));start=overlay['start'];span=overlay['duration'];elapsed=time-start
    if not 0<=elapsed<span:return im
    alpha=min(1,elapsed/.2,(span-elapsed)/.2);d=ImageDraw.Draw(im);colors=['#42e2d4','#74adff'];measurement=overlay.get('measurement')
    if measurement:
        fraction=min(1,max(0,time/overlay['_cut_duration']));k=min(1,int(fraction*2));f=fraction*2-k;keys=measurement['keyframes'];points=[]
        for key in ('bow','stern'):points.append(tuple((keys[k][key][j]*(1-f)+keys[k+1][key][j]*f)*(1920 if j==0 else 1080) for j in (0,1)))
        a,b=points;d.line((a,b),fill='#42e2d4',width=7)
        for x,y in points:d.line((x,y-20,x,y+20),fill='#42e2d4',width=5)
        label=f"길이 {spec['rows'][0]['value']:g}m";face=font(66,'ko');box=d.textbbox((0,0),label,font=face);x=(a[0]+b[0])/2-(box[2]-box[0])/2;y=min(a[1],b[1])-100
        d.rounded_rectangle((x-24,y-8,x+box[2]+24,y+85),radius=16,fill=(3,18,28,165));d.text((x,y),label,font=face,fill='white',stroke_width=1,stroke_fill='#07131f')
        d.rounded_rectangle((70,220,1050,310),radius=12,fill=(3,18,28,150));d.text((92,232),'공표 제원 · 영상 실측이 아닌 길이 설명',font=font(43,'ko'),fill='white')
        d.text((92,330),f"폭 {spec['rows'][1]['value']:g}m · {measurement['subject']}",font=font(43,'ko'),fill='white',stroke_width=2,stroke_fill='#07131f')
    elif overlay.get('layout')=='top':
        x=90;width=1740;rows=overlay.get('rows',list(range(min(2,len(spec['rows'])))));columns=len(rows);column_width=(width-80)/columns;heading=wrap_words(d,display_title(spec,overlay),font(47,'ko'),width-60)[:2];body_y=246+len(heading)*56+(40 if spec['kind']=='dimensions' else 0)
        values=[wrap_words(d,display_value(spec['rows'][r],overlay,spec['kind'],spec.get('unit','')),font(52,'ko'),column_width-40)[:2] for r in rows]
        bottom=body_y+60+max(len(v) for v in values)*60+(28 if spec['kind']=='dimensions' else 0)+55
        d.rounded_rectangle((x,220,x+width,bottom),radius=18,fill=(3,18,28,155),outline=(96,202,213,170),width=2)
        for n,title in enumerate(heading):d.text((x+30,238+n*56),title,font=font(47,'ko'),fill='white')
        if spec['kind']=='dimensions':d.text((x+30,body_y-40),'공표 제원 · 비례 도식 (실측 아님)',font=font(32,'ko'),fill='#bfe6e9')
        for n,(r,lines) in enumerate(zip(rows,values)):
            left=x+35+n*column_width;d.text((left,body_y),spec['rows'][r]['label'],font=font(40,'ko'),fill=colors[n])
            for j,value in enumerate(lines):d.text((left,body_y+52+j*60),value,font=font(52,'ko'),fill='white')
            if spec['kind']=='dimensions':
                y=body_y+58+max(len(v) for v in values)*60;track=column_width-45;extent=track*float(spec['rows'][r]['value'])/max(float(row['value']) for row in spec['rows'])*min(1,elapsed/.8)
                d.rounded_rectangle((left,y,left+track,y+12),radius=4,fill=(0,0,0,210));d.line((left,y+6,left+extent,y+6),fill=colors[n],width=7)
        credit=overlay.get('_credit','출처: 기사 원문').replace(' 작성일 미확인','');d.text((x+30,bottom-40),credit[:110],font=font(25,'ko'),fill='#d0e0e9')
    elif spec['kind']=='dimensions':
        x=990 if overlay.get('layout')=='right' else 70;rows=overlay.get('rows',[0,1]);bottom=470+len(rows)*130
        d.rounded_rectangle((x,220,x+860,bottom),radius=20,fill=(3,18,28,175),outline=(96,202,213,170),width=2)
        for n,title in enumerate(wrap_words(d,display_title(spec,overlay),font(47,'ko'),796)[:2]):d.text((x+30,240+n*54),title,font=font(47,'ko'),fill='white')
        d.text((x+30,354),'공표 제원 · 비례 도식 (실측 아님)',font=font(32,'ko'),fill='#bfe6e9')
        largest=max(float(r['value']) for r in spec['rows'])
        for index,row_index in enumerate(rows):
            row=spec['rows'][row_index];y=410+index*130;d.text((x+30,y),f"{row['label']} {float(row['value']):g}m",font=font(56,'ko'),fill='white')
            extent=760*float(row['value'])/largest*min(1,elapsed/.8)
            d.rounded_rectangle((x+35,y+76,x+795,y+88),radius=5,fill=(0,0,0,210));d.line((x+35,y+82,x+35+extent,y+82),fill=colors[index],width=7)
        credit=overlay.get('_credit','출처: 기사 원문').replace(' 작성일 미확인','')
        for n,line in enumerate(wrap(d,credit,font(25,'ko'),800)[:2]):d.text((x+30,bottom-64+n*29),line,font=font(25,'ko'),fill='#d0e0e9')
    else:
        x=990 if overlay.get('layout')=='right' else 70;width=860
        y=220;rows=overlay.get('rows',list(range(min(2,len(spec['rows'])))));lines=[];face=font(52,'ko')
        for index in rows:
            row=spec['rows'][index];value=display_value(row,overlay,spec['kind'],spec.get('unit',''))
            lines.append((row['label'],wrap_words(d,value,face,width-70)[:2]))
        full_title=display_title(spec,overlay);subject=full_title[:-len(' · '+spec['title'])] if full_title!=spec['title'] else None
        title_lines=wrap_words(d,spec['title'],font(47,'ko'),width-64)[:2];height=40+(48 if subject else 0)+len(title_lines)*56+sum(58+len(v)*60+20 for _,v in lines)+80
        d.rounded_rectangle((x,y,x+width,min(790,y+height)),radius=20,fill=(3,18,28,155),outline=(96,202,213,170),width=2)
        if subject:d.text((x+30,y+18),subject,font=font(40,'ko'),fill='#bfe6e9');y+=48
        for title in title_lines:d.text((x+30,y+18),title,font=font(47,'ko'),fill='white');y+=56
        y+=30
        for index,(label,values) in enumerate(lines):
            d.text((x+30,y),label,font=font(40,'ko'),fill=colors[index]);y+=54
            for value in values:d.text((x+30,y),value,font=face,fill='white');y+=60
            y+=15
        credit=overlay.get('_credit','출처: 기사 원문').replace(' 작성일 미확인','')
        for n,line in enumerate(wrap(d,credit,font(25,'ko'),width-60)[:2]):d.text((x+30,min(y,716)+n*29),line,font=font(25,'ko'),fill='#d0e0e9')
    if alpha<1:im.putalpha(im.getchannel('A').point(lambda x:round(x*alpha)))
    return im

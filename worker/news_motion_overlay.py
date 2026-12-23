"""Transparent information on continuously playing real footage, not a dark slide."""
import math
from PIL import Image,ImageDraw
from worker.news_fonts import font
from worker.political_news_render import wrap
from worker.news_caption_numbers import screen_text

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
    else:
        x=990 if overlay.get('layout')=='right' else 70;width=860
        if overlay.get('layout')=='top':x=90;width=1740
        y=220;rows=overlay.get('rows',list(range(min(2,len(spec['rows'])))));lines=[];face=font(52,'ko')
        for index in rows:
            row=spec['rows'][index];value=str(row['value'])+(spec.get('unit','') if spec['kind']!='process' else '')
            lines.append((row['label'],wrap(d,screen_text(value),face,width-70)[:2]))
        title_lines=wrap(d,spec['title'],font(47,'ko'),width-64)[:2];height=40+len(title_lines)*56+sum(58+len(v)*60+20 for _,v in lines)+80+(22*len(lines) if spec['kind']=='dimensions' else 0)
        d.rounded_rectangle((x,y,x+width,min(790,y+height)),radius=20,fill=(3,18,28,155),outline=(96,202,213,170),width=2)
        for title in title_lines:d.text((x+30,y+18),title,font=font(47,'ko'),fill='white');y+=56
        y+=30
        for index,(label,values) in enumerate(lines):
            d.text((x+30,y),label,font=font(40,'ko'),fill=colors[index]);y+=54
            for value in values:d.text((x+30,y),value,font=face,fill='white');y+=60
            if spec['kind']=='dimensions':
                row=spec['rows'][rows[index]];largest=max(float(r['value']) for r in spec['rows']);extent=(width-80)*float(row['value'])/largest*min(1,elapsed/.8)
                d.line((x+35,y+2,x+35+extent,y+2),fill=colors[index],width=6)
                for end in (x+35,x+35+extent):d.line((end,y-8,end,y+12),fill=colors[index],width=3)
                y+=22
            y+=15
        credit=('공표 제원 · 비례 도식 / ' if spec['kind']=='dimensions' else '')+overlay.get('_credit','출처: 기사 원문')
        for n,line in enumerate(wrap(d,credit,font(25,'ko'),width-60)[:2]):d.text((x+30,min(y,716)+n*29),line,font=font(25,'ko'),fill='#d0e0e9')
    if alpha<1:im.putalpha(im.getchannel('A').point(lambda x:round(x*alpha)))
    return im

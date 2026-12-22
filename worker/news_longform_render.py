"""Native 16:9 source graphics and readable captions, reusing the news assembly pipeline."""
from urllib.parse import urlsplit
from PIL import Image,ImageDraw
from worker.political_news_render import wrap,render as render_news
from worker.news_fonts import font as news_font,font_directory
from worker.foreign_shorts_render import write_subtitles
from worker.foreign_shorts_source import SourceError

CHAPTERS_KO=['도입','배경과 핵심','무엇이 달라졌나','영향과 쟁점','확인할 점','정리']
CHAPTERS_JA=['はじめに','背景と要点','何が変わったか','影響と論点','確認すべき点','まとめ']


def graphic_image(scene,settings,path,visible=3,with_video=False,sources=None,index=0):
    if with_video: raise SourceError('뉴스 롱폼의 정보 그래픽 전용 설정을 확인하세요.')
    font=lambda size:news_font(size,settings['language'])
    im=Image.new('RGB',(1920,1080),'#0b1220');d=ImageDraw.Draw(im)
    d.rectangle((0,0,1920,10),fill='#38cbd8')
    chapters=CHAPTERS_JA if settings['language']=='ja' else CHAPTERS_KO
    chapter=scene.get('chapter',0);label=chapters[chapter] if type(chapter) is int and 0<=chapter<=5 else ''
    d.text((96,56),'NEWS EXPLAINED  /  '+settings['as_of']+'  /  '+label,font=font(28),fill='#90dbe4')
    for size in (60,56,52,48):
        lines=wrap(d,scene['headline'],font(size),1700)
        if len(lines)<=2:break
    if len(lines)>2:raise SourceError('뉴스 제목이 가로 화면을 넘습니다.')
    for n,line in enumerate(lines):d.text((96,125+n*74),line,font=font(size),fill='white')
    top=310;point_font=font(38)
    for n,point in enumerate(scene['points'][:visible]):
        lines=wrap(d,point,point_font,1500)
        if len(lines)>2:raise SourceError('뉴스 그래픽 설명이 화면을 넘습니다.')
        height=34+len(lines)*50
        if top+height>790:raise SourceError('뉴스 그래픽 항목이 자막 영역과 겹칩니다.')
        d.rounded_rectangle((96,top,1824,top+height),radius=18,fill='#17263a')
        if scene['graphic']=='timeline':
            d.line((146,top+15,146,top+height-15),fill='#38cbd8',width=4)
            d.ellipse((134,top+29,158,top+53),fill='#38cbd8')
        elif scene['graphic']=='compare':
            d.rectangle((120,top+15,130,top+height-15),fill='#38cbd8' if n%2==0 else '#b6a1f0')
            d.text((145,top+18),str(n+1).zfill(2),font=font(30),fill='#38cbd8' if n%2==0 else '#b6a1f0')
        else:d.text((125,top+18),str(n+1).zfill(2),font=font(30),fill='#38cbd8')
        for j,line in enumerate(lines):d.text((220,top+12+j*50),line,font=point_font,fill='#edf2f7')
        top+=height+18
    ids={c['source_id'] for c in scene['citations']}
    credit=' / '.join(urlsplit(s['url']).hostname+' '+(s.get('published_at') or ('掲載日不明' if settings['language']=='ja' else '작성일 미확인')) for s in sources or [] if s['id'] in ids)
    for j,line in enumerate(wrap(d,('出典: ' if settings['language']=='ja' else '출처: ')+credit,font(23),1700)[:2]):d.text((96,985+j*30),line,font=font(23),fill='#a9b7c8')
    d.text((1700,60),f'{index+1:03d}',font=font(28),fill='#90a5be');im.save(path)


def subtitles(path,timeline,language):
    # Reuse punctuation handling and exact recording timestamps with landscape geometry.
    write_subtitles(path,timeline,language,height=1080,width=1920,line_chars=38,font_size=42,margin_v=110)


def render(plan,sources,settings,voice,audio,media,directory,run,check=lambda:None):
    if settings.get('visual_mode')=='media_first':
        from worker.news_media_render import render as render_media
        return render_media(plan,sources,settings,voice,audio,media,directory,run,check)
    if settings.get('contract')!='news_longform/v1' or settings.get('visual_mode')!='graphics' or settings.get('output_format')!={'version':1,'mode':'longform','aspect_ratio':'16:9'}:
        raise SourceError('뉴스 롱폼의 가로 16:9 제작 설정을 확인하세요.')
    return render_news(plan,sources,settings,voice,audio,{},directory,run,check,graphic=graphic_image,subtitles=subtitles,max_seconds=5400,fonts_directory=font_directory()[0])

"""Review actual source pixels and choose short, narration-bound full-screen shots."""
import json,math,re
from pathlib import Path
from PIL import Image,ImageDraw
from worker.news_fonts import font
from worker.foreign_shorts_source import SourceError,digest
from worker.political_news_plan import fingerprint

def prepare_edit(job,plan,assets,directory,runner,run):
    home=Path(directory)/'media';cached=home/'edit.json'
    binding=fingerprint({'plan':plan,'assets':assets})
    if cached.exists():
        r=json.loads(cached.read_text(encoding='utf-8'))
        if r['binding']!=binding:raise SourceError('자료화면 편집 검토의 대본·원본 연결이 변경됐습니다.')
        return {**plan,'media_catalog':r['catalog'],'visual_edit':r['scenes']}
    rows=[];catalog=[]
    for a in assets:
        job.check();a=dict(a)
        if digest(a['file'])!=a['sha256']:raise SourceError('자료화면 원본 해시가 다릅니다.')
        samples=[]
        if a['kind']=='video':
            out,_=run(['-v','error','-i',a['file'],'-map','0:v:0','-an','-progress','pipe:1','-nostats','-f','null','-'],timeout=300)
            times=re.findall(rb'out_time_us=(\d+)',out);a['duration']=int(times[-1])/1000000 if times else 0
            if not 3<a['duration']<1200:continue
            for i,at in enumerate([a['duration']*.1,a['duration']*.5,a['duration']*.85]):
                p=home/(a['id']+f'-sample-{i}.jpg');run(['-y','-v','error','-ss',str(at),'-i',a['file'],'-frames:v','1','-vf','scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2',str(p)]);samples.append(p)
        else:
            with Image.open(a['file']) as im:
                if im.width<1000 or im.height<600:continue
            samples=[Path(a['file'])]*3;a['duration']=None
        a['full_decode_passed']=True;catalog.append(a);rows.append((a,samples))
    sheets=[]
    for page in range(math.ceil(len(rows)/4)):
        im=Image.new('RGB',(1920,4*410),'#101720');d=ImageDraw.Draw(im)
        for i,(a,samples) in enumerate(rows[page*4:page*4+4]):
            y=i*410;d.text((12,y+5),a['id']+' / '+a['kind']+' / '+str(round(a['duration'],1) if a['duration'] else 'PHOTO'),font=font(25,'ko'),fill='white')
            for col,p in enumerate(samples):
                with Image.open(p) as frame:
                    frame=frame.convert('RGB');frame.thumbnail((640,360));im.paste(frame,(col*640+(640-frame.width)//2,y+45+(360-frame.height)//2))
        attach=Path(__file__).resolve().parents[1]/'output/codex-local-console/news-media'/job.row['id'];attach.mkdir(parents=True,exist_ok=True)
        p=attach/f'contact-{page+1}.jpg';im.save(p,quality=90);sheets.append(str(p.resolve()))
    context={'article_sources':job.row['sources'],'narration_plan':plan,'assets':[{k:v for k,v in a.items() if k!='file'} for a in catalog],'_local_image_paths':sheets,'target_seconds':job.row['settings']['target_seconds']}
    review=runner._stage('news-media-'+job.row['id'],'video_toon_foreign_news_media_selection',context,
        'Review the attached ACTUAL sampled frames and photos. Select appropriate media for each supplied narration scene. '
        'Return {assets:[{id:string,usable:boolean,observation:string}],scenes:[{scene:integer,shots:[{asset_id:string,start:number,reason:string}]}],quality_notes:[string]}. '
        'Do not rewrite narration. Each scene needs 3-5 deliberately chosen shots, each roughly 5-10 seconds at normal speed; source start plus 10 seconds must fit each video. '
        'For a photo start must be 0. Never use a logo plate, unrelated nebula, press presenter, unreadable chart or false event/date. '
        'Use scientific visualization for the actual process it depicts; archival spacecraft photos are context, not current discovery footage. '
        'Use the actual spacecraft photography in a small number of relevant mission/instrument shots when available; combine wide views, process animations and details. '
        'Prefer meaningful continuous passages over repeatedly resetting a clip. Adjacent identical asset IDs are forbidden. '
        'Show the discovery visually in the first shot. Select the relevant filament, tail, ribbon and clouds during their explanations. '
        'No bullet-slide fallback. This sampled review is not a full-motion or audio approval.')
    observed={a.get('id'):a for a in review.get('assets',[]) if isinstance(a,dict)}
    approved={a['id']:a for a in catalog if observed.get(a['id'],{}).get('usable') is True and observed[a['id']].get('observation')}
    scenes=review.get('scenes',[])
    # The model may label the ordered source array with zero-based indexes.
    # Map only a complete, unambiguous sequence; retain the raw review unchanged.
    if [s.get('scene') for s in scenes]==list(range(len(plan['scenes']))):scenes=[{**s,'scene':i+1} for i,s in enumerate(scenes)]
    if len(scenes)!=len(plan['scenes']):raise SourceError('모든 내레이션 장면에 자료화면 편집 구성이 필요합니다.')
    used=set()
    for i,s in enumerate(scenes):
        shots=s.get('shots',[])
        if s.get('scene')!=i+1 or not 3<=len(shots)<=5:raise SourceError('장면별 자료화면 3~5컷을 확인하세요.')
        previous=None
        for shot in shots:
            a=approved.get(shot.get('asset_id'));start=shot.get('start')
            if not a or type(start) not in (int,float) or not math.isfinite(start) or start<0 or not shot.get('reason') or a['id']==previous:raise SourceError('자료화면 선택·검토·전환 구성이 유효하지 않습니다.')
            if a['kind']=='video' and start+10>a['duration'] or a['kind']=='image' and start!=0:raise SourceError('자료화면의 실제 길이 안에서 구간을 선택하세요.')
            previous=a['id'];used.add(a['id'])
    if len(used)<4:raise SourceError('서로 다른 관련 자료화면이 부족합니다. 설명 카드로 대체하지 않습니다.')
    selected=[{**a,'sampled_review':observed[a['id']]} for a in catalog if a['id'] in used]
    cached.write_text(json.dumps({'binding':binding,'catalog':selected,'scenes':scenes,'review':review},ensure_ascii=False,indent=2),encoding='utf-8')
    return {**plan,'media_catalog':selected,'visual_edit':scenes}

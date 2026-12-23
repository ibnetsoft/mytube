"""Observe the actual news subject before writing narration for it."""
import json,re
from pathlib import Path
from PIL import Image,ImageDraw
from worker.foreign_shorts_source import SourceError,digest
from worker.news_fonts import font
from worker.political_news_plan import fingerprint

def prepare_brief(job,sources,assets,directory,runner,run):
    if not assets:raise SourceError('실제 보도 대상 자료가 필요합니다.')
    home=Path(directory)/'media';cache=home/'subject-brief.json'
    binding=fingerprint({'sources':sources,'assets':assets,'settings_hash':job.row['settings_hash']})
    if cache.exists():
        old=json.loads(cache.read_text(encoding='utf-8'))
        if old['binding']==binding:return old['review']
        if job.row['settings'].get('automation')!='news_auto_v1' or job.row.get('project_id'):raise SourceError('보도 대상 사전 검토의 원본 연결이 변경됐습니다.')
        (home/('subject-brief-history-'+old['binding'][:16]+'.json')).write_text(json.dumps(old,ensure_ascii=False,indent=2),encoding='utf-8')
    attach=Path('G:/WorkData/TestOutputs/AIRStudioNews')/job.row['id']/'attachments';attach.mkdir(parents=True,exist_ok=True)
    images=[]
    for a in assets:
        job.check()
        if digest(a['file'])!=a['sha256']:raise SourceError('보도 대상 원본 해시가 다릅니다.')
        sheet=Image.new('RGB',(1920,3*410),'#101720');draw=ImageDraw.Draw(sheet)
        if a['kind']=='video':
            out,_=run(['-v','error','-i',a['file'],'-map','0:v:0','-an','-progress','pipe:1','-nostats','-f','null','-'],timeout=300)
            values=re.findall(rb'out_time_us=(\d+)',out);duration=int(values[-1])/1000000 if values else 0
            if duration<3:raise SourceError('보도 대상 영상의 실제 길이를 확인하세요.')
            for n,fraction in enumerate([.01,.05,.1,.18,.27,.4,.53,.7,.88]):
                at=duration*fraction;p=home/(a['id']+f'-subject-{n}.jpg')
                run(['-y','-v','error','-ss',str(at),'-i',a['file'],'-frames:v','1','-vf','scale=640:360',str(p)])
                x=n%3*640;y=n//3*410;draw.text((x+5,y+4),f"{a['id']} / {at:.1f}s",font=font(23,'ko'),fill='white')
                with Image.open(p) as im:sheet.paste(im.convert('RGB'),(x,y+40))
        else:
            with Image.open(a['file']) as im:im=im.convert('RGB');im.thumbnail((1920,1080));sheet.paste(im,(0,40))
        p=attach/(a['id']+'-subject.jpg');sheet.save(p,quality=90);images.append(str(p.resolve()))
    context={'sources':sources,'settings':job.row['settings'],'assets':[{k:v for k,v in a.items() if k!='file'} for a in assets],'_local_image_paths':images}
    review=runner._stage('news-subject-'+job.row['id'],'video_toon_foreign_news_subject_brief',context,
        'Inspect these ACTUAL source frames before narration is written. Return {usable:boolean,subject:string,observations:[string],asset_labels:[{id:string,label:string,coverage:"underway"|"documentary"}],available_events:[{asset_id:string,event:string,date:string,visible_subjects:[string]}],avoid:[string],quality_notes:[string]}. '
        'asset_labels are short accurate Korean screen labels (<=32 characters), naming the actual vessel/person/event and sister/baseline status when relevant. Never label a related vessel as the current reported vessel. '
        'Only mark coverage=underway when a video actually shows a vessel moving at sea with source-event support; do not infer trials or weapon operation. Ceremony classification cannot be overridden. '
        'Find the exact news subject, not merely a city or institution nearby. Distinguish the current reported event from archival development/launch/meeting footage, with the true supplied date. '
        'Describe only visible subjects/actions and metadata. Do not infer hidden hardware, classified details, weapon construction/operation, current capability from pictures, personal motives or quotations. '
        'Identify what can be shown directly and what cannot. Do not approve generic skyline/office filler or another weapon/ship as the reported subject. This is sampled pixel review, not full-motion/audio review.')
    if review.get('usable') is not True or not review.get('subject') or not isinstance(review.get('observations'),list):raise SourceError('기사의 실제 대상과 연결할 수 있는 자료화면이 부족합니다.')
    cache.write_text(json.dumps({'binding':binding,'review':review},ensure_ascii=False,indent=2),encoding='utf-8');return review

"""Review actual source pixels and choose short, narration-bound full-screen shots."""
import json,math,re
from pathlib import Path
from PIL import Image,ImageDraw
from worker.news_fonts import font
from worker.foreign_shorts_source import SourceError,digest
from worker.political_news_plan import fingerprint

def motion_windows(ranges,duration):
    """Bound the review budget across the whole source, not just its opening."""
    if len(ranges)>24:ranges=[ranges[round(i*(len(ranges)-1)/23)] for i in range(24)]
    count=min(16,max(1,math.ceil(duration/6)))
    starts=[.4+i*max(0,duration-8.1)/max(1,count-1) for i in range(count)]
    return ranges+[(round(start,3),round(min(duration-.2,start+7.5),3)) for start in starts if duration-start>3.3]

def prepare_edit(job,plan,assets,directory,runner,run):
    home=Path(directory)/'media';cached=home/'edit.json'
    subject=job.row['settings'].get('edit_profile') in ('subject_news_v1','explainer_news_v1')
    smooth=job.row['settings'].get('edit_profile') in ('smooth_news_v1','subject_news_v1','explainer_news_v1')
    motion=job.row['settings'].get('presentation')=='motion_overlay_v1'
    binding=fingerprint({'plan':plan,'assets':assets,**({'edit_profile':job.row['settings']['edit_profile']} if smooth else {})})
    if cached.exists():
        r=json.loads(cached.read_text(encoding='utf-8'))
        if r['binding']==binding:return {**plan,'media_catalog':r['catalog'],'visual_edit':r['scenes'],'quality_notes':list(dict.fromkeys(plan.get('quality_notes',[])+r.get('review',{}).get('quality_notes',[])))}
        if job.row['settings'].get('automation')!='news_auto_v1' or job.row.get('project_id'):raise SourceError('자료화면 편집 검토의 대본·원본 연결이 변경됐습니다.')
        (home/('edit-history-'+r['binding'][:16]+'.json')).write_text(json.dumps(r,ensure_ascii=False,indent=2),encoding='utf-8')
    rows=[];catalog=[];window_rows=[]
    for a in assets:
        job.check();a=dict(a)
        if digest(a['file'])!=a['sha256']:raise SourceError('자료화면 원본 해시가 다릅니다.')
        samples=[]
        if a['kind']=='video':
            out,_=run(['-v','error','-i',a['file'],'-map','0:v:0','-an','-progress','pipe:1','-nostats','-f','null','-'],timeout=300)
            times=re.findall(rb'out_time_us=(\d+)',out);a['duration']=int(times[-1])/1000000 if times else 0
            if not 3<a['duration']<1200:continue
            if smooth:
                _,err=run(['-i',a['file'],'-vf',"select='gt(scene,0.3)',showinfo",'-an','-f','null','-'],timeout=300)
                cuts=sorted(set([0]+[float(t) for t in re.findall(rb'pts_time:([0-9.]+)',err)]+[a['duration']]))
                if a.get('authorship')=='source_bound_infographic/v1':cuts=[-.4,a['duration']+.4]
                ranges=[(round(start+.4,3),round(end-.4,3)) for start,end in zip(cuts,cuts[1:]) if end-start>=(3.3 if motion else 4.8)]
                if job.row['settings'].get('automation')=='news_auto_v1' and a.get('authorship')!='source_bound_infographic/v1':
                    # Alternatives inside long takes let the selected-clock review remove a bad pan.
                    stride=6 if motion else 8
                    ranges=motion_windows(ranges,a['duration']) if motion else ranges[:8]+[(round(.4+k*stride,3),min(a['duration']-.2,.4+k*stride+8.5)) for k in range(min(10,math.ceil(a['duration']/stride))) if a['duration']-(.4+k*stride)>3.3]
                windows=[]
                for start,end in sorted(set(ranges)):
                    # One candidate per continuous camera shot avoids recycling a view.
                    end=min(end,start+15);samples=[]
                    for j,at in enumerate([start,(start+end)/2,end-.1]):
                        p=home/(a['id']+f'-window-{len(windows)}-{j}.jpg')
                        run(['-y','-v','error','-ss',str(at),'-i',a['file'],'-frames:v','1','-vf','scale=640:360',str(p)]);samples.append(p)
                    windows.append({'start':start,'end':end});window_rows.append((a['id'],start,end,samples))
                a['sampled_windows']=windows
            samples=[]
            moments=[a['duration']*v for v in ([.03,.16,.3,.52,.68,.94] if smooth else [.1,.5,.85])]
            for i,at in enumerate(moments):
                p=home/(a['id']+f'-sample-{i}.jpg');run(['-y','-v','error','-ss',str(at),'-i',a['file'],'-frames:v','1','-vf','scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2',str(p)]);samples.append(p)
        else:
            with Image.open(a['file']) as im:
                if im.width<1000 or im.height<600:continue
            samples=[Path(a['file'])]*(6 if smooth else 3);a['duration']=None
        a['full_decode_passed']=True;catalog.append(a);rows.append((a,samples))
    sheets=[]
    per_page=2 if smooth else 4;row_height=780 if smooth else 410
    for page in range(math.ceil(len(rows)/per_page)):
        im=Image.new('RGB',(1920,per_page*row_height),'#101720');d=ImageDraw.Draw(im)
        for i,(a,samples) in enumerate(rows[page*per_page:page*per_page+per_page]):
            y=i*row_height;d.text((12,y+5),a['id']+' / '+a['kind']+' / '+str(round(a['duration'],1) if a['duration'] else 'PHOTO'),font=font(25,'ko'),fill='white')
            for col,p in enumerate(samples):
                with Image.open(p) as frame:
                    frame=frame.convert('RGB');frame.thumbnail((640,360));im.paste(frame,((col%3)*640+(640-frame.width)//2,y+45+(col//3)*365+(360-frame.height)//2))
        attach=Path('G:/WorkData/TestOutputs/AIRStudioNews')/job.row['id']/'attachments';attach.mkdir(parents=True,exist_ok=True)
        p=attach/f'contact-{page+1}.jpg';im.save(p,quality=90);sheets.append(str(p.resolve()))
    if smooth:
        for page in range(math.ceil(len(window_rows)/5)):
            im=Image.new('RGB',(1920,5*410),'#101720');d=ImageDraw.Draw(im)
            for i,(asset_id,start,end,samples) in enumerate(window_rows[page*5:page*5+5]):
                d.text((12,i*410+5),f'{asset_id}  START {start}  END {end}  MAX {end-start-.3:.2f}s + transition',font=font(25,'ko'),fill='white')
                for col,p in enumerate(samples):
                    with Image.open(p) as frame:im.paste(frame.convert('RGB'),(col*640,i*410+45))
            p=attach/f'windows-{page+1}.jpg';im.save(p,quality=90);sheets.append(str(p.resolve()))
    context={'article_sources':job.row['sources'],'narration_plan':{k:v for k,v in plan.items() if k not in ('media_catalog','visual_edit')},'assets':[{k:v for k,v in a.items() if k!='file'} for a in catalog],'_local_image_paths':sheets,'target_seconds':job.row['settings']['target_seconds'],'edit_profile':job.row['settings'].get('edit_profile')}
    total_chars=sum(len(s['text']) for s in plan['scenes'])
    context['estimated_scene_clock']=[{'scene':i+1,'seconds':round(job.row['settings']['target_seconds']*len(s['text'])/total_chars,3),'minimum_shots':math.ceil(job.row['settings']['target_seconds']*len(s['text'])/total_chars/16),'preferred_shots':math.ceil(job.row['settings']['target_seconds']*len(s['text'])/total_chars/7)} for i,s in enumerate(plan['scenes'])]
    task=('Inspect attached ACTUAL source frames, candidate-window sheets and photos. Each window shows its actual START/MIDDLE/END frames. Return {assets:[{id:string,usable:boolean,observation:string}],scenes:[{scene:integer,shots:[{asset_id:string,start:number,weight:number,reason:string}]}],quality_notes:[string]}. '
        'Do not rewrite narration. Each roughly 20-second narration scene needs 2 or 3 shots, preferably 3 if a chosen window is short; weight .5-2 controls relative duration within the scene. '
        'For VIDEO start MUST equal an exact supplied sampled_windows.start. Its resulting duration (scene duration times weight / sum weights) plus .3 seconds MUST fit sampled_windows.end-start. Budget using narration character proportions, not always equal 20-second scenes. '
        'Select different real compositions: assembly dome, flags, entrance, skyline and contextual office district. Never imply archive footage is the current debate or vote. '
        'All dates remain archive dates. EXCLUDE banner-dominated Constitution Day shots and flower-only closeups. A distant banner in an otherwise broad building exterior is archival context with its true date, but prefer flag, dome, entrance, river, aerial and distinct skyline views. No historical vote tally, named politician or unrelated company. '
        'No adjacent same asset ID, INCLUDING across scene boundaries. Every photo at most ONCE. Every sampled video window at most ONCE. Never repeat a composition from a different window. '
        'At most 10 uses of one source video in this 2-minute film. Use at least 4 distinct supplied assets. Metadata timecodes may be inaccurate: actual candidate-window PIXELS and exact supplied start/end take precedence. '
        'Choose shots grounded in the actual frames and metadata, and explain each selection. Photo start 0. No presenter, logo plate, bullet slideshow or false event/date. This is sampled pixel review, not full motion/audio approval.')
    if subject:
        context['actual_media_subject_brief']=getattr(job,'media_subject_brief',None)
        task=('Inspect the attached ACTUAL window START/MIDDLE/END frames and supplied source identities. Return {assets:[{id:string,usable:boolean,observation:string}],scenes:[{scene:integer,shots:[{asset_id:string,start:number,weight:number,relation:"direct_subject"|"same_subject_archive",narration_anchor:string,visible_subject:string,composition:string,reason:string}]}],quality_notes:[string]}. '
            'Every shot must show the EXACT narrated subject or the historical development event explicitly being discussed. narration_anchor is an exact contiguous passage of at least 4 characters from that scene text. visible_subject describes the actual visible object/person/action. '
            'The actual subject must remain visibly framed throughout START/MIDDLE/END. Reject a pan where the vessel exits and only trees, shore or empty water remain, even when the filename is relevant. '
            'composition is a unique concrete camera-view description; do not recycle the same composition under another timecode. A different filename or time interval does not make generic footage relevant. No generic city, building or unrelated ship/equipment/meeting filler. '
            'Same source file in adjacent shots IS allowed when different actual continuous camera windows show distinct relevant views. Each window and photo at most ONCE globally. No arbitrary source-file quota: relevance and actual different camera takes matter. '
            'Use roughly 2-4 shots per ~20-second scene, with weight .5-2 controlling relative time. VIDEO start MUST equal supplied sampled_windows.start, and the estimated shot duration plus .3s transition must fit that window; reserve about 10% headroom. Estimate scene clocks from narration character proportions. '
            'Prefer actual whole-subject views, name/hull-number detail, equipment closeups, historically grounded ceremony actions and participants, followed by a different useful view. Do not identify a sensor/device beyond source evidence. '
            'OPEN with the actual full news subject, never a banner, name board or logo. Keep individual people in narration order: when naming different people in one sentence, provide separate corresponding shots rather than showing one person throughout the list. Reserve wide views for the opening before allocating detail shots. '
            'Current handover and archival launch are DIFFERENT events: a 2025 launch ceremony cannot illustrate a claim that the visible people are signing a 2026 handover. Ceremony/related people belong in the passage explicitly describing that earlier launch milestone, and the true date/event must stay visible. '
            'A real official speaking at the relevant historical event is documentary source footage, not a synthetic presenter; original audio is muted and never presented as the new narration speaker. '
            'No weapon design/operation tutorial, fictitious firing, invented current trial footage, presenter segment, logo plate or bullet-slide substitution. Preserve narration. This is sampled image review, not full motion/audio approval.')
    if job.row['settings'].get('edit_profile')=='explainer_news_v1':
        task=task.replace('"direct_subject"|"same_subject_archive"','"direct_subject"|"same_subject_archive"|"comparison_subject"|"data_explanation"')
        task+=(' EXPLAINER EDIT: Interleave actual footage and original source-bound animated infographic clips; 25-60% infographic screen time. Use at least one quantitative chart. Use each chart only in its chart_scene. For authored graphics use relation=data_explanation and a real narration anchor; these are labeled data graphics, not documentary footage. '
            'For real sister-ship or baseline comparison footage use relation=comparison_subject when it matches the narrated class/comparison; label the true vessel and date. Include actual underway footage, equipment details and purposeful wide views, not a ceremony reel. Ceremony imagery at most 10% of total duration. '
            'Open with an actual subject/class or explicitly labeled narrated baseline underway view, then the central data puzzle. Prefer roughly 3-8 seconds per real clip and 6-10 seconds per readable graphic. Use estimated_scene_clock.seconds and minimum_shots to calculate actual relative weights; one shot cannot fill a scene longer than its window. Return every scene with 1-5 shots and no empty placeholder. Reserve timing headroom: aim below 7% ceremony in the estimated clock. No slate/contact-info frames. Original chart clips start at 0 so their data animation is visible. '
            'Keep comparison footage and current news distinct; DDG-995 is the sister ship, NOT DDG-996. Do not treat 2016 Sejong footage as a current event. Do not use panels as a claimed image of sonar or hidden equipment. ')
    if motion:
        context['presentation']='motion_overlay_v1'
        context['estimated_scene_clock']=[{'scene':i+1,'seconds':round(job.row['settings']['target_seconds']*len(s['text'])/total_chars,3),'minimum_shots':math.ceil(job.row['settings']['target_seconds']*len(s['text'])/total_chars/7),'preferred_shots':math.ceil(job.row['settings']['target_seconds']*len(s['text'])/total_chars/5)} for i,s in enumerate(plan['scenes'])]
        task=('Inspect ACTUAL source camera-window sheets and metadata. Return {assets:[{id:string,usable:boolean,observation:string}],scenes:[{scene:integer,shots:[{asset_id:string,start:number,weight:number,relation:"direct_subject"|"same_subject_archive"|"comparison_subject",narration_anchor:string,visible_subject:string,composition:string,reason:string,overlay?:{asset_id:string,start:number,duration:number,layout:"left"|"right"|"top",rows:[integer],measurement?:{subject:string,keyframes:[{bow:[number,number],stern:[number,number]},{bow:[number,number],stern:[number,number]},{bow:[number,number],stern:[number,number]}]}}}]}],quality_notes:[string]}. '
        'This is MOVING FOOTAGE WITH TRANSLUCENT INFO, not full-screen chart clips. Every base asset_id MUST be real documentary video or a real photo, NEVER an authored chart. Charts are optional overlay.asset_id data only; use the chart assigned to that scene. '
        'Use 3-5 purposeful different camera takes per ~20s scene, up to 12 when needed. Actual video at least 85% of total duration; photos at most 15%, each <=4 seconds. Each video cut 2-7 seconds. Relative weight .5-2; the fitter adjusts exact frames. Every source interval plus .3s transition must fit its reviewed window and never overlap/reuse another selected interval. Keep true subject identities and archive dates, ceremony <=10%. '
        'An overlay appears .3-2 seconds after the cut starts for 2-6 seconds, ends at least .2 seconds before the cut ends. Select 1-2 zero-based spec rows. Total overlay exposure 25-60% of the film, typically 7-10 placements lasting 4-5.5 seconds each. Video must continue behind the panel. Prefer a left/right panel over empty sky, or a compact top layout, keeping actual equipment visible. '
        'For the dimensions explanation prefer a real whole-side view of the EXACT ship named in the chart, not a different-length baseline ship. If no verified whole-side window exists, retain the dimensions overlay without measurement: it renders an explicitly labeled proportional published-spec diagram over relevant video. Never invent hull endpoints. When a verified whole-side view exists, add measurement with that actual subject name and approximate normalized bow/stern points at start/middle/end, all within x .02-.98 and y .2-.72; show the full hull with width >=.3 of screen and little vertical slope. A separate stage recalibrates and verifies these on exact selected frames. The line labels the published specification, not a physical measurement inferred from pixels; do not draw beam as side-view height. '
        'A correctly labeled sister/baseline vessel can illustrate its actual class comparison, never impersonate the current ship/event. Equipment interior/POV B-roll is useful when the source identifies that exact equipment and meaningful controls/rotor/cockpit are visible; do not reject solely because the whole aircraft cannot be seen from its cockpit. Do not use empty sea/trees or generic unrelated ships. Keep full narration unchanged and use exact contiguous anchors >=4 characters. '
        'visible_subject is also the on-screen archive identity: use <=32 Korean characters starting with the actual source-proven vessel/person name, then the visible view/action. reason and composition are audit text, not screen instructions. '
        'Choose enough diverse moving camera windows; do not fill gaps with a 10-second photo or standalone slide. If a chosen window is short, provide another relevant camera view. No raw interval/photo reuse; no synthetic presenter or unlicensed broadcaster copying. Original soundtrack is muted.')
    if not smooth:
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
    else:review=runner._stage('news-media-'+job.row['id'],'video_toon_foreign_news_media_selection',context,task)
    for attempt in range(3 if smooth else 1):
        if attempt:review=runner._stage('news-media-'+job.row['id'],'video_toon_foreign_news_media_selection_repair_'+str(attempt),context,task)
        try:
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
                if s.get('scene')!=i+1 or not (1 if smooth else 3)<=len(shots)<=(12 if motion else 5):raise SourceError('장면별 자료화면 컷 구성을 확인하세요.')
                previous=None
                for shot in shots:
                    a=approved.get(shot.get('asset_id'));start=shot.get('start')
                    if not a or type(start) not in (int,float) or not math.isfinite(start) or start<0 or not shot.get('reason') or not subject and a['id']==previous:raise SourceError('자료화면 선택·검토·전환 구성이 유효하지 않습니다.')
                    if a['kind']=='video' and (start+(0 if smooth else 10)>a['duration'] or smooth and not any(w['start']==start for w in a['sampled_windows'])) or a['kind']=='image' and start!=0:raise SourceError('실제 검토한 자료화면 구간을 선택하세요.')
                    previous=a['id'];used.add(a['id'])
            if len(used)<(1 if subject else 4):raise SourceError('서로 다른 관련 자료화면이 부족합니다. 설명 카드로 대체하지 않습니다.')
            if smooth:
                from worker.news_media_render import shot_schedule
                total_chars=sum(len(s['text']) for s in plan['scenes']);clock=0;estimated=[]
                for s in plan['scenes']:estimated.append({'start':clock});clock+=job.row['settings']['target_seconds']*len(s['text'])/total_chars
                if job.row['settings'].get('automation')=='news_auto_v1':
                    from worker.news_edit_timing import fit
                    scenes=fit({**plan,'media_catalog':list(approved.values()),'visual_edit':scenes},estimated,job.row['settings']['target_seconds'])['visual_edit']
                shot_schedule({**plan,'media_catalog':list(approved.values()),'visual_edit':scenes},estimated,job.row['settings']['target_seconds'],subject_mode=subject,explainer_mode=job.row['settings'].get('edit_profile')=='explainer_news_v1')
            break
        except SourceError as exc:
            job.media_edit_gap=review.get('quality_notes',[])
            if not smooth or attempt==2:raise
            context['repair_feedback']=str(exc)+' Use shorter fitting windows or adjust shot weights; preserve all narration and avoid rejected views. Reserve at least 12% source duration headroom beyond estimated shot length.'
            context['proposed_edit_for_repair']=review
    selected=[{**a,'sampled_review':observed[a['id']]} for a in catalog if a['id'] in (approved if job.row['settings'].get('automation')=='news_auto_v1' else used)]
    cached.write_text(json.dumps({'binding':binding,'catalog':selected,'scenes':scenes,'review':review},ensure_ascii=False,indent=2),encoding='utf-8')
    return {**plan,'media_catalog':selected,'visual_edit':scenes,'quality_notes':list(dict.fromkeys(plan.get('quality_notes',[])+review.get('quality_notes',[])))}

"""Selected-clock and final-pixel reviews with bounded, source-frozen cut repair."""
import json,math
from pathlib import Path
from PIL import Image,ImageDraw
import numpy as np
from worker.news_fonts import font
from worker.news_media_render import shot_schedule
from worker.political_news_plan import fingerprint
from worker.foreign_shorts_source import SourceError,digest

def schedule(plan,voice,total):return shot_schedule(plan,voice['timeline'],total,subject_mode=True,explainer_mode=True)

def frames(plan,voice,total,directory,run,output=None):
    home=Path(directory);home.mkdir(parents=True,exist_ok=True);items,visuals=schedule(plan,voice,total);images=[];manifest=[];clock=0
    for scene,a,s,i,n in items:
        brand=None
        if not output:
            from worker.news_media_render import overlay as brand_layer
            brand_path=home/f'brand-{i+1}-{n+1}.png';brand_layer(brand_path,scene,a,plan.get('_review_settings',{}),i,title=i==0,shot=s)
            with Image.open(brand_path) as im:brand=im.convert('RGBA').copy()
        at_values=[.02,.1667,.3333,.5,.6667,.8333,.985] if a.get('authorship')!='source_bound_infographic/v1' else [.02,.12,.5,.985]
        sheet=Image.new('RGB',(1920,3*400),'#101720');draw=ImageDraw.Draw(sheet);previous_raw=None;deltas=[]
        for j,relative in enumerate(at_values):
            offset=max(.35 if output and clock>0 else .02,s['duration']*relative)
            t=(clock if output else s['start'])+offset
            file=home/f's{i+1}-c{n+1}-{j}.jpg'
            if output or a['kind']=='video':run(['-y','-v','error','-ss',str(t),'-i',str(output or a['file']),'-frames:v','1','-vf','scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2',str(file)])
            else:
                with Image.open(a['file']) as im:im.convert('RGB').resize((640,360)).save(file)
            if not output and a['kind']=='video' and not a.get('authorship'):
                with Image.open(file) as frame:raw=np.asarray(frame.convert('RGB').resize((160,90)),dtype=np.float32)
                if previous_raw is not None:deltas.append(float(np.mean(np.abs(raw-previous_raw))))
                previous_raw=raw
            if not output:
                with Image.open(file) as frame:composite=frame.convert('RGBA').resize((1920,1080))
                if s.get('overlay'):
                    from worker.news_motion_overlay import layer
                    chart=next(c for c in plan['media_catalog'] if c['id']==s['overlay']['asset_id']);info={**s['overlay'],'_cut_duration':s['duration'],'_credit':chart['credit'],'_source_dates':plan.get('_review_source_dates',{})}
                    composite=Image.alpha_composite(composite,layer(chart['chart_spec'],info,offset))
                composite=Image.alpha_composite(composite,brand);composite.convert('RGB').resize((640,360)).save(file)
            x=j%3*640;y=j//3*400;draw.text((x+5,y+3),f'S{i+1}.{n+1} / {t:.2f}s',font=font(24,'ko'),fill='white')
            with Image.open(file) as im:sheet.paste(im.convert('RGB'),(x,y+38))
            manifest.append({'scene':i+1,'shot':n+1,'asset_id':a['id'],'source_sha256':a['sha256'],'time':t,'sample_sha256':digest(file),'source_motion_delta':deltas[-1] if deltas else None})
        path=home/f'scene-{i+1}-cut-{n+1}.jpg';sheet.save(path,quality=88);images.append(str(path.resolve()));clock+=s['duration']
    return images,manifest,visuals

def review(job,plan,voice,total,directory,runner,run,output=None,attempt=0):
    home=Path(directory);binding=fingerprint({'plan':plan,'audio':voice['audio_sha256'],'timeline':voice['timeline'],'duration':total,'output':digest(output) if output else None,'preview_renderer':digest(Path(__file__)),'brand_renderer':digest(Path(__file__).with_name('news_media_render.py')),'information_renderer':digest(Path(__file__).with_name('news_motion_overlay.py'))});cache=home/f'review-{binding[:16]}.json'
    if cache.exists():
        saved=json.loads(cache.read_text(encoding='utf-8'))
        if saved['binding']!=binding:raise SourceError('자동 검수의 실제 파일 연결이 변경됐습니다.')
        return saved['review']
    preview={**plan,'_review_settings':job.row.get('settings',{'language':'ko','font_scale':1.5,'edit_profile':'explainer_news_v1'}),'_review_source_dates':{s['id']:s.get('published_at') for s in job.row['sources']}}
    images,manifest,visuals=frames(preview,voice,total,home/binding[:16],run,output)
    result=runner._stage('news-auto-visual-'+job.row['id'],'video_toon_foreign_news_'+('final' if output else 'selected')+'_review_'+str(attempt),{'sources':job.row['sources'],'plan':plan,'timeline':voice['timeline'],'actual_duration':total,'visuals':visuals,'frame_manifest':manifest,'_local_image_paths':images},
        'Review the ACTUAL attached sampled pixels of each exact selected cut on the recorded narration clock. Return {usable:boolean,bad_shots:[{scene:integer,shot:integer,reason:string}],quality_notes:[string]}. '
        'Reject a shot if any samples lose the actual narrated subject to trees/empty water/shore, show an unrelated subject, misidentify a sister/baseline vessel/person/date, present future capability as current evidence, or contain illegible/overlapping essential data. Check all samples, not only first/last. '
        'Compare with exact scene narration and source identities. A panel cannot prove hidden sonar; labeled archives/comparison footage are allowed in their actual context. Check source date/name labels, numeric dates and readable graphs when reviewing final output pixels. '
        'The first .3 seconds are an intentional short dissolve; charts animate toward their final value during the first second, then hold. Judge settled data against its labels and later samples, not an intentionally growing intermediate bar. '+
        ('For motion_overlay_v1, long static holds, photos >4s, video >7s, standalone dark graphics, a nonmoving background during information, or an arrow not aligned to the actual named ship bow/stern are repair-triggering defects, not notes-only. Check that the panel is truly translucent, does not hide the described equipment, and every length line is a published-spec illustration on the correct ship, not a pixel measurement or a different class. Flag repeated near-identical compositions in bad_shots so they are reselected. ' if plan.get('presentation')=='motion_overlay_v1' else 'Only actual blocking visual defects belong in bad_shots. Put taste/pacing limitations in quality_notes; ')+
        'Do not reject merely because the soundtrack is not supplied. Do not claim human listening, complete motion review or independent reporting. If usable=true, bad_shots must be empty.')
    if not isinstance(result,dict) or type(result.get('usable')) is not bool or not isinstance(result.get('bad_shots'),list) or not isinstance(result.get('quality_notes'),list):raise SourceError('자동 컷 검수 결과 형식을 확인하세요.')
    if result['bad_shots']:result['usable']=False
    if plan.get('presentation')=='motion_overlay_v1' and not output:
        groups={}
        for sample in manifest:
            if sample['source_motion_delta'] is not None:groups.setdefault((sample['scene'],sample['shot']),[]).append(sample['source_motion_delta'])
        for (scene,shot),values in groups.items():
            if max(values)<.15:result['bad_shots'].append({'scene':scene,'shot':shot,'reason':'원본 동영상 표본이 사실상 정지해 있습니다. 실제 움직이는 관련 구간으로 재선정하세요.'});result['usable']=False
    result.update(method='actual_selected_frames/v1',audio_sha256=voice['audio_sha256'],duration=total,sample_manifest_hash=fingerprint(manifest),sample_count=len(manifest),full_motion_review=False,human_listening=False)
    home.mkdir(parents=True,exist_ok=True);cache.write_text(json.dumps({'binding':binding,'review':result},ensure_ascii=False,indent=2),encoding='utf-8');return result

def repair(job,plan,voice,total,feedback,directory,runner,attempt):
    candidate_images=sorted((Path(directory)/'attachments').glob('windows-*.jpg'))
    context={'sources':job.row['sources'],'plan':plan,'audio_sha256':voice['audio_sha256'],'actual_timeline':voice['timeline'],'actual_duration':total,'repair_feedback':feedback,'_local_image_paths':[str(p.resolve()) for p in candidate_images]}
    proposal=runner._stage('news-auto-visual-'+job.row['id'],'video_toon_foreign_news_clock_repair_'+str(attempt),context,
        'Repair the cut edit on the ACTUAL recorded clock. Return {scenes:[{scene:integer,shots:[{asset_id:string,start:number,weight:number,relation:string,narration_anchor:string,visible_subject:string,composition:string,reason:string,overlay?:object}]}]}. '
        'Preserve all narration, source catalog, infographics, chronology and footage rights. Change bad shots and invalid durations only as needed; retain other proven compositions. Use ONLY existing media_catalog IDs and exact sampled_windows.start values. Each actual duration plus .3s transition must fit the given window. '
        'The visible_subject field is rendered as the large archive identity: keep it <=32 Korean characters, starting with the actual source-proven vessel/person name. reason and composition are audit text only; editing them cannot fix a bad pan, internal camera cut or repeated view. Change the actual asset/start/timing for those defects. top and left both use a compact left panel; choose right to move information away from a left-side subject. '
        'Weights .5-2; 1-12 shots per scene; motion_overlay_v1 uses 2-7s video and <=4s photos, >=85% actual moving video and <=15% photos. No source time interval reuse including transition handles. Distinct camera windows in one source file are allowed. Choose visibly framed subjects throughout, not empty pans. '
        'For legacy standalone charts retain 25-60% chart footage. For motion_overlay_v1 NEVER use a chart as a base shot: preserve the overlay schema in the supplied edit (asset_id of the scene chart, start .3-2, duration 2-6, layout left/right/top, rows 1-2 indexes, optional measurement subject/keyframes). Count info exposure 25-60%; keep motion behind it. Prefer a published-length annotation on a verified whole-side view of the exact ship. If suitable endpoints are unavailable, retain the dimensions overlay WITHOUT measurement: the renderer draws an explicitly labeled published-spec proportional diagram, never a false hull measurement. Ceremony at most 10%. Keep true archive/ship/equipment labels. No new footage, facts, fake approvals or narration changes.')
    candidate={**plan,'visual_edit':proposal.get('scenes',[])}
    if len(candidate['visual_edit'])!=len(plan['scenes']):raise SourceError('자동 재편집의 모든 장면이 필요합니다.')
    return candidate

def draft_binding(job,plan,voice,total):
    return fingerprint({'sources':job.row.get('sources',[]),'scenes':plan.get('scenes',[]),'catalog':plan.get('media_catalog'),'audio':voice['audio_sha256'],'timeline':voice['timeline'],'duration':total})

def recover_draft(job,plan,voice,total,directory):
    """Resume only this recording's unapproved, automatically proposed cut edit."""
    home=Path(directory);binding=draft_binding(job,plan,voice,total);cache=home/'qa'/'repair-draft.json'
    if cache.exists():
        saved=json.loads(cache.read_text(encoding='utf-8'))
        if saved.get('binding')==binding:return {**plan,'visual_edit':saved['edit']}
    requests=home/'review_requests'
    for request in sorted(requests.glob('news-auto-visual-'+job.row['id']+'.video_toon_foreign_news_clock_repair_*.input.json'),key=lambda p:p.stat().st_mtime,reverse=True):
        context=json.loads(request.read_text(encoding='utf-8'))
        context_audio=context.get('audio_sha256') or context.get('repair_feedback',{}).get('audio_sha256')
        if context_audio!=voice['audio_sha256']:continue
        if context.get('actual_timeline')!=voice['timeline'] or context.get('actual_duration')!=total or context.get('sources')!=job.row.get('sources',[]):continue
        prior=context.get('plan',{})
        if prior.get('scenes')!=plan['scenes'] or prior.get('media_catalog')!=plan.get('media_catalog'):continue
        responses=sorted(request.parent.glob(request.name.replace('.input.json','.attempt-*.response.json')),key=lambda p:p.stat().st_mtime,reverse=True)
        for response in responses:
            proposal=json.loads(response.read_text(encoding='utf-8'));edit=proposal.get('scenes')
            if isinstance(edit,list) and len(edit)==len(plan['scenes']):
                cache.parent.mkdir(parents=True,exist_ok=True);cache.write_text(json.dumps({'binding':binding,'edit':edit,'recovered_from':response.name,'approved':False},ensure_ascii=False,indent=2),encoding='utf-8')
                return {**plan,'visual_edit':edit}
    return plan

def select_reviewed(job,plan,voice,total,directory,runner,run,feedback=None):
    from worker.news_edit_timing import fit
    current=recover_draft(job,plan,voice,total,directory) if not feedback else plan;last=feedback
    for attempt in range(6):
        job.check()
        try:
            if last:
                current=repair(job,current,voice,total,last,directory,runner,attempt)
                cache=Path(directory)/'qa'/'repair-draft.json';cache.parent.mkdir(parents=True,exist_ok=True);cache.write_text(json.dumps({'binding':draft_binding(job,current,voice,total),'edit':current['visual_edit'],'approved':False},ensure_ascii=False,indent=2),encoding='utf-8')
            current=fit(current,voice['timeline'],total)
            if current.get('presentation')=='motion_overlay_v1':
                from worker.news_motion_anchors import calibrate
                current=calibrate(job,current,voice,total,directory,runner,run)
            checked=review(job,current,voice,total,Path(directory)/'qa'/'selected',runner,run,attempt=attempt)
            if checked['usable']:
                version=job.bridge(directory,'visual_edit',edit=current['visual_edit'],review=checked)
                (Path(directory)/'qa'/'selected-edit.json').write_text(json.dumps({'edit':current['visual_edit'],'review':checked,'version':version['revision'],'edit_hash':version['edit_hash']},ensure_ascii=False,indent=2),encoding='utf-8')
                return current,version
            last=checked
        except SourceError as exc:last={'error':str(exc)}
    raise SourceError('자동 컷 보정을 완료하지 못했습니다. 확정 대본·녹음과 검토 결과를 보존했습니다: '+str(last)[:400])

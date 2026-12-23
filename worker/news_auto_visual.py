"""Selected-clock and final-pixel reviews with bounded, source-frozen cut repair."""
import json,math
from pathlib import Path
from PIL import Image,ImageDraw
from worker.news_fonts import font
from worker.news_media_render import shot_schedule
from worker.political_news_plan import fingerprint
from worker.foreign_shorts_source import SourceError,digest

def schedule(plan,voice,total):return shot_schedule(plan,voice['timeline'],total,subject_mode=True,explainer_mode=True)

def frames(plan,voice,total,directory,run,output=None):
    home=Path(directory);home.mkdir(parents=True,exist_ok=True);items,visuals=schedule(plan,voice,total);images=[];manifest=[];clock=0
    for scene,a,s,i,n in items:
        at_values=[.02,.1667,.3333,.5,.6667,.8333,.985] if a.get('authorship')!='source_bound_infographic/v1' else [.02,.12,.5,.985]
        sheet=Image.new('RGB',(1920,3*400),'#101720');draw=ImageDraw.Draw(sheet)
        for j,relative in enumerate(at_values):
            offset=max(.35 if output and clock>0 else .02,s['duration']*relative)
            t=(clock if output else s['start'])+offset
            file=home/f's{i+1}-c{n+1}-{j}.jpg'
            if output or a['kind']=='video':run(['-y','-v','error','-ss',str(t),'-i',str(output or a['file']),'-frames:v','1','-vf','scale=640:360',str(file)])
            else:
                with Image.open(a['file']) as im:im.convert('RGB').resize((640,360)).save(file)
            x=j%3*640;y=j//3*400;draw.text((x+5,y+3),f'S{i+1}.{n+1} / {t:.2f}s',font=font(24,'ko'),fill='white')
            with Image.open(file) as im:sheet.paste(im.convert('RGB'),(x,y+38))
            manifest.append({'scene':i+1,'shot':n+1,'asset_id':a['id'],'source_sha256':a['sha256'],'time':t,'sample_sha256':digest(file)})
        path=home/f'scene-{i+1}-cut-{n+1}.jpg';sheet.save(path,quality=88);images.append(str(path.resolve()));clock+=s['duration']
    return images,manifest,visuals

def review(job,plan,voice,total,directory,runner,run,output=None,attempt=0):
    home=Path(directory);binding=fingerprint({'plan':plan,'audio':voice['audio_sha256'],'timeline':voice['timeline'],'duration':total,'output':digest(output) if output else None});cache=home/f'review-{binding[:16]}.json'
    if cache.exists():
        saved=json.loads(cache.read_text(encoding='utf-8'))
        if saved['binding']!=binding:raise SourceError('자동 검수의 실제 파일 연결이 변경됐습니다.')
        return saved['review']
    images,manifest,visuals=frames(plan,voice,total,home/binding[:16],run,output)
    result=runner._stage('news-auto-visual-'+job.row['id'],'video_toon_foreign_news_'+('final' if output else 'selected')+'_review_'+str(attempt),{'sources':job.row['sources'],'plan':plan,'timeline':voice['timeline'],'actual_duration':total,'visuals':visuals,'frame_manifest':manifest,'_local_image_paths':images},
        'Review the ACTUAL attached sampled pixels of each exact selected cut on the recorded narration clock. Return {usable:boolean,bad_shots:[{scene:integer,shot:integer,reason:string}],quality_notes:[string]}. '
        'Reject a shot if any samples lose the actual narrated subject to trees/empty water/shore, show an unrelated subject, misidentify a sister/baseline vessel/person/date, present future capability as current evidence, or contain illegible/overlapping essential data. Check all samples, not only first/last. '
        'Compare with exact scene narration and source identities. A panel cannot prove hidden sonar; labeled archives/comparison footage are allowed in their actual context. Check source date/name labels, numeric dates and readable graphs when reviewing final output pixels. '
        'The first .3 seconds are an intentional short dissolve; charts animate toward their final value during the first second, then hold. Judge settled data against its labels and later samples, not an intentionally growing intermediate bar. '
        'Only actual blocking visual defects belong in bad_shots. Put taste/pacing limitations in quality_notes; do not reject merely because the soundtrack is not supplied. Do not claim human listening, complete motion review or independent reporting. If usable=true, bad_shots must be empty.')
    if not isinstance(result,dict) or type(result.get('usable')) is not bool or not isinstance(result.get('bad_shots'),list) or not isinstance(result.get('quality_notes'),list):raise SourceError('자동 컷 검수 결과 형식을 확인하세요.')
    if result['bad_shots']:result['usable']=False
    result.update(method='actual_selected_frames/v1',audio_sha256=voice['audio_sha256'],duration=total,sample_manifest_hash=fingerprint(manifest),sample_count=len(manifest),full_motion_review=False,human_listening=False)
    home.mkdir(parents=True,exist_ok=True);cache.write_text(json.dumps({'binding':binding,'review':result},ensure_ascii=False,indent=2),encoding='utf-8');return result

def repair(job,plan,voice,total,feedback,directory,runner,attempt):
    candidate_images=sorted((Path(directory)/'attachments').glob('windows-*.jpg'))
    context={'sources':job.row['sources'],'plan':plan,'actual_timeline':voice['timeline'],'actual_duration':total,'repair_feedback':feedback,'_local_image_paths':[str(p.resolve()) for p in candidate_images]}
    proposal=runner._stage('news-auto-visual-'+job.row['id'],'video_toon_foreign_news_clock_repair_'+str(attempt),context,
        'Repair the cut edit on the ACTUAL recorded clock. Return {scenes:[{scene:integer,shots:[{asset_id:string,start:number,weight:number,relation:string,narration_anchor:string,visible_subject:string,composition:string,reason:string}]}]}. '
        'Preserve all narration, source catalog, infographics, chronology and footage rights. Change bad shots and invalid durations only as needed; retain other proven compositions. Use ONLY existing media_catalog IDs and exact sampled_windows.start values. Each actual duration plus .3s transition must fit the given window. '
        'Weights .5-2; 1-5 shots per scene; each shot 2-16 seconds. No source time interval reuse including transition handles. Distinct camera windows in one source file are allowed. Choose visibly framed subjects throughout, not empty pans. '
        'Interleave 25-60% authored graphics with real subjects; ceremony-source at most 10%. Each chart belongs only to chart_scene, relation=data_explanation. Actual comparison/sister/baseline ships must retain true labels. Naval stories need real underway footage. Graphs start 0. No new footage, facts, fake review approvals or narration changes.')
    candidate={**plan,'visual_edit':proposal.get('scenes',[])}
    if len(candidate['visual_edit'])!=len(plan['scenes']):raise SourceError('자동 재편집의 모든 장면이 필요합니다.')
    from worker.news_edit_timing import fit
    return fit(candidate,voice['timeline'],total)

def select_reviewed(job,plan,voice,total,directory,runner,run,feedback=None):
    from worker.news_edit_timing import fit
    current=plan;last=feedback
    for attempt in range(4):
        job.check()
        try:
            if last:current=repair(job,current,voice,total,last,directory,runner,attempt)
            else:current=fit(current,voice['timeline'],total)
            checked=review(job,current,voice,total,Path(directory)/'qa'/'selected',runner,run,attempt=attempt)
            if checked['usable']:
                version=job.bridge(directory,'visual_edit',edit=current['visual_edit'],review=checked)
                (Path(directory)/'qa'/'selected-edit.json').write_text(json.dumps({'edit':current['visual_edit'],'review':checked,'version':version['revision'],'edit_hash':version['edit_hash']},ensure_ascii=False,indent=2),encoding='utf-8')
                return current,version
            last=checked
        except SourceError as exc:last={'error':str(exc)}
    raise SourceError('자동 컷 보정을 완료하지 못했습니다. 확정 대본·녹음과 검토 결과를 보존했습니다: '+str(last)[:400])

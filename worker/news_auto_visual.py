"""Selected-clock and final-pixel reviews with bounded, source-frozen cut repair."""
import copy,json,math,re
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
                    chart=next(c for c in plan['media_catalog'] if c['id']==s['overlay']['asset_id']);info={**s['overlay'],'_cut_duration':s['duration'],'_credit':chart['credit'],'_source_dates':plan.get('_review_source_dates',{}),'_source_titles':plan.get('_review_source_titles',{}),'_story_text':plan.get('title','')+' '+scene['text']}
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
    preview={**plan,'_review_settings':job.row.get('settings',{'language':'ko','font_scale':1.5,'edit_profile':'explainer_news_v1'}),'_review_source_dates':{s['id']:s.get('published_at') for s in job.row['sources']},'_review_source_titles':{s['id']:s.get('title','') for s in job.row['sources']}}
    images,manifest,visuals=frames(preview,voice,total,home/binding[:16],run,output)
    result=runner._stage('news-auto-visual-'+job.row['id'],'video_toon_foreign_news_'+('final' if output else 'selected')+'_review_'+str(attempt),{'sources':job.row['sources'],'plan':plan,'timeline':voice['timeline'],'actual_duration':total,'visuals':visuals,'frame_manifest':manifest,'_local_image_paths':images},
        'Review the ACTUAL attached sampled pixels of each exact selected cut on the recorded narration clock. Return {usable:boolean,bad_shots:[{scene:integer,shot:integer,reason:string,repair_kind:"reselect"|"overlay"|"identity"|"timing"}],quality_notes:[string]}. Use reselect for repeated compositions, unrelated platforms or loss of the actual subject; use overlay/identity/timing only when the existing source view can actually fix the defect. '
        'Reject a shot if any samples lose the actual narrated subject to trees/empty water/shore, show an unrelated subject, misidentify a sister/baseline vessel/person/date, present future capability as current evidence, or contain illegible/overlapping essential data. Check all samples, not only first/last. '
        'Compare with exact scene narration and source identities. A panel cannot prove hidden sonar; labeled archives/comparison footage are allowed in their actual context. Check source date/name labels, numeric dates and readable graphs when reviewing final output pixels. '
        'This is a source-backed explainer, not a claim that every background is direct test evidence. Clearly identified current/sister/baseline vessels actually discussed may provide illustrative comparison context beneath a separately titled data panel. Published-spec proportional bars inside a labeled panel are not hull measurements. Do not reject solely because those two clearly identified vessel names differ; reject unrelated platforms, false attribution of capabilities to the pictured vessel, or inaccurate source identities. '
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

def cut_frames(plan,voice,total):
    result={};previous=0
    for i,scene in enumerate(plan['visual_edit']):
        stop=round((voice['timeline'][i+1]['start'] if i+1<len(voice['timeline']) else total)*30);frames=stop-previous;previous=stop;weights=[s.get('weight',1) for s in scene['shots']];remaining=frames
        for n,weight in enumerate(weights):
            count=remaining if n==len(weights)-1 else round(frames*weight/sum(weights));remaining-=count;result[(i+1,n+1)]=count
    return result

def rejected_choices(job,plan,voice,total,directory):
    """Recover source reselection failures from this recording's actual pixels."""
    home=Path(directory);reports={};rejected={}
    for group in ('selected','output'):
        for cache in (home/'qa'/group).glob('review-*.json'):
            result=json.loads(cache.read_text(encoding='utf-8')).get('review',{})
            if result.get('method')=='actual_selected_frames/v1' and result.get('audio_sha256')==voice['audio_sha256'] and not result.get('usable'):
                reports[result.get('sample_manifest_hash')]=result
    for request in (home/'review_requests').glob('news-auto-visual-'+job.row['id']+'.video_toon_foreign_news_*_review_*.input.json'):
        context=json.loads(request.read_text(encoding='utf-8'));prior=context.get('plan',{})
        if context.get('sources')!=job.row.get('sources',[]) or context.get('timeline')!=voice['timeline'] or context.get('actual_duration')!=total:continue
        if prior.get('scenes')!=plan['scenes'] or prior.get('media_catalog')!=plan.get('media_catalog'):continue
        result=reports.get(fingerprint(context.get('frame_manifest',[])))
        if not result:continue
        for bad in result.get('bad_shots',[]):
            reason=str(bad.get('reason',''))
            kind=bad.get('repair_kind')
            reselection=kind=='reselect' if kind in ('reselect','overlay','identity','timing') else re.search(r'반복|repea|near.identical|관련.{0,20}(?:없|부족)|무관|unrelated',reason,re.I)
            if not reselection:continue
            i,n=bad.get('scene'),bad.get('shot')
            if type(i) is not int or type(n) is not int or not 1<=i<=len(prior.get('visual_edit',[])):continue
            shots=prior['visual_edit'][i-1]['shots']
            if not 1<=n<=len(shots):continue
            s=shots[n-1];key=(i,s['asset_id'],s['start'])
            rejected[key]={'scene':i,'asset_id':s['asset_id'],'start':s['start'],'reason':reason,'sample_manifest_hash':result['sample_manifest_hash']}
    return list(rejected.values())

def validate_reselection(plan,rejected):
    blocked={(x['scene'],x['asset_id'],x['start']):x for x in rejected}
    for target in plan.get('_repair_scope',[]):
        i,n=target['scene'],target['shot'];shot=plan['visual_edit'][i-1]['shots'][n-1]
        bad=blocked.get((i,shot['asset_id'],shot['start']))
        if bad:raise SourceError(f'장면 {i} 컷 {n}: 실제 화면 검수에서 탈락한 원본 시작점으로 되돌릴 수 없습니다. 다른 구도·관련 자료를 선택하거나 해당 컷을 나누세요: '+bad['reason'])

def scoped_candidate(plan,proposal,feedback,voice,total):
    targets={(b['scene'],b['shot']):b for b in feedback.get('bad_shots',[]) if isinstance(b,dict) and type(b.get('scene')) is int and type(b.get('shot')) is int}
    if not targets:
        candidate={**plan,'visual_edit':proposal.get('scenes',[])}
        if len(candidate['visual_edit'])!=len(plan['scenes']):raise SourceError('자동 재편집의 모든 장면이 필요합니다.')
        return candidate
    changes={};companions=0
    if isinstance(proposal.get('repairs'),list):
        for item in proposal['repairs']:
            key=(item.get('scene'),item.get('shot'));replacements=item.get('replacement_shots')
            if key in changes or not all(type(v) is int for v in key) or not 1<=key[0]<=len(plan['visual_edit']) or not 1<=key[1]<=len(plan['visual_edit'][key[0]-1]['shots']) or not isinstance(replacements,list) or not 1<=len(replacements)<=3:raise SourceError('지적한 컷 번호와 대체 컷 1~3개를 확인하세요.')
            if any(not isinstance(s,dict) for s in replacements):raise SourceError('대체 컷의 자료·시간·정보 구성을 확인하세요.')
            if key not in targets:
                companions+=1
                if companions>2 or item.get('companion_rule') not in ('timing','overlay_relocation','source_interval_conflict','ceremony_budget') or len(str(item.get('companion_reason','')))<12:raise SourceError('지적되지 않은 컷의 변경은 시간·패널 이동에 필요한 연결 수정 2곳까지만 허용합니다.')
            changes[key]=replacements
    else:
        scenes=proposal.get('scenes',[])
        if len(scenes)!=len(plan['visual_edit']) or any(len(a.get('shots',[]))!=len(b['shots']) for a,b in zip(scenes,plan['visual_edit'])):raise SourceError('컷 수를 바꿀 때는 repairs와 replacement_shots로 지적한 위치만 수정하세요.')
        changes={key:[scenes[key[0]-1]['shots'][key[1]-1]] for key in targets}
    budgets=cut_frames(plan,voice,total);edits=[];safe={};scope=[]
    for i,scene in enumerate(plan['visual_edit'],1):
        shots=[]
        for n,old in enumerate(scene['shots'],1):
            key=(i,n);replacements=changes.get(key)
            if replacements is not None:
                replacements=copy.deepcopy(replacements);weights=[s.get('weight',1) for s in replacements]
                if any(type(w) not in (int,float) or not math.isfinite(w) or w<=0 for w in weights):raise SourceError('대체 컷의 시간 선호도를 확인하세요.')
                for replacement,w in zip(replacements,weights):
                    replacement['weight']=old.get('weight',1)*w/sum(weights);shots.append(replacement);scope.append({'scene':i,'shot':len(shots),'reason':targets.get(key,{}).get('reason','필요한 연결 수정')})
            else:
                shots.append(copy.deepcopy(old))
                if key in targets:scope.append({'scene':i,'shot':len(shots),'reason':targets[key].get('reason','미해결 검수 지적')})
                else:
                    previous=plan.get('_source_safe_caps',{}).get(f'{i}:{n}')
                    safe[f'{i}:{len(shots)}']=previous or {'asset_id':old.get('asset_id'),'start':old.get('start'),'frames':budgets[key]}
        if not 1<=len(shots)<=12:raise SourceError('장면별 대체 컷은 12개 이내로 구성하세요.')
        edits.append({'scene':i,'shots':shots})
    return {**plan,'visual_edit':edits,'_source_safe_caps':safe,'_repair_scope':scope}

def repair_images(directory,feedback,include_sequence=False):
    """Attach actual failed/sequence pixels bound to this review and recording."""
    if not feedback.get('sample_manifest_hash') or not feedback.get('audio_sha256'):return []
    home=Path(directory)
    for group in ('output','selected'):
        for cache in (home/'qa'/group).glob('review-*.json'):
            saved=json.loads(cache.read_text(encoding='utf-8'));review=saved.get('review',{})
            if any(review.get(k)!=feedback[k] for k in ('sample_manifest_hash','audio_sha256')):continue
            folder=cache.parent/saved['binding'][:16]
            targets={(b['scene'],b['shot']) for b in feedback.get('bad_shots',[]) if isinstance(b,dict) and 'scene' in b and 'shot' in b}
            paths=[folder/f'scene-{i}-cut-{n}.jpg' for i,n in sorted(targets)]
            if include_sequence:paths+=sorted(p for p in folder.glob('scene-*-cut-*.jpg') if p not in paths)
            return [str(p.resolve()) for p in paths if p.is_file()]
    return []

def repair(job,plan,voice,total,feedback,directory,runner,attempt):
    candidate_images=sorted((Path(directory)/'attachments').glob('windows-*.jpg'))
    actual_images=repair_images(directory,feedback)
    reference=feedback
    if not feedback.get('sample_manifest_hash'):
        caches=sorted((Path(directory)/'qa').glob('*/review-*.json'),key=lambda p:p.stat().st_mtime,reverse=True)
        reference=next((r for p in caches if (r:=json.loads(p.read_text(encoding='utf-8')).get('review',{})).get('audio_sha256')==voice['audio_sha256'] and r.get('method')=='actual_selected_frames/v1'),feedback)
    sequence_images=[p for p in repair_images(directory,reference,True) if p not in actual_images]
    context={'sources':job.row['sources'],'plan':plan,'audio_sha256':voice['audio_sha256'],'actual_timeline':voice['timeline'],'actual_duration':total,'repair_feedback':feedback,'blocked_source_choices':rejected_choices(job,plan,voice,total,directory),'actual_failed_cut_images':actual_images,'existing_reviewed_cut_images':sequence_images,'current_cut_frame_budgets':{f'{i}:{n}':v for (i,n),v in cut_frames(plan,voice,total).items()},'_local_image_paths':actual_images+sequence_images+[str(p.resolve()) for p in candidate_images]}
    proposal=runner._stage('news-auto-visual-'+job.row['id'],'video_toon_foreign_news_clock_repair_'+str(attempt),context,
        'Repair the cut edit on the ACTUAL recorded clock. Return {scenes:[{scene:integer,shots:[{asset_id:string,start:number,weight:number,relation:string,narration_anchor:string,visible_subject:string,composition:string,reason:string,overlay?:object}]}]}. '
        'When bad_shots are supplied, instead return {repairs:[{scene:integer,shot:integer,replacement_shots:[shot,...],companion_rule?:string,companion_reason?:string}]}. Edit ONLY the flagged positions. You may split one bad cut into 1-3 replacement camera views with the same combined time budget; all unflagged sources remain unchanged and cannot be extended beyond their reviewed ranges. At most 2 unflagged companion edits are allowed only for a necessary timing, overlay_relocation, source_interval_conflict or ceremony_budget reason. Do not rewrite the whole edit. '
        'Images are ordered: exact actual_failed_cut_images, then existing_reviewed_cut_images showing the last ACTUALLY reviewed sequence, then source window candidates. The current plan may contain an unreviewed proposal in flagged slots; the reviewed reference is not approval of that proposal. Compare replacement candidates against ALL existing camera compositions, including different source files of the same event. For a repeated view, choose a visibly different camera angle, distance or relevant equipment; changing the time within the same view does not fix repetition. A readable chart does not make a repeated background different. '
        'Never restore any blocked_source_choices in that scene: those exact source starts already failed ACTUAL review for repetition or unrelated content. Cosmetic label, duration or panel changes do not clear that rejection. If a photo is too short for the current slot, split that slot into 2-3 feasible views of at least 2 seconds each, or use a necessary timing companion edit; do not fall back to a previously failed choice. '
        'Preserve all narration, source catalog, infographics, chronology and footage rights. Change bad shots and invalid durations only as needed; retain other proven compositions. Use ONLY existing media_catalog IDs and exact sampled_windows.start values. Each actual duration plus .3s transition must fit the given window. '
        'The visible_subject field is rendered as the large archive identity: keep it <=32 Korean characters, starting with the actual source-proven vessel/person name. reason and composition are audit text only; editing them cannot fix a bad pan, internal camera cut or repeated view. Change the actual asset/start/timing for those defects. top is a shallow horizontal rail in the upper image; left/right are compact side panels. Choose the layout that leaves the real subject visible. Word-boundary title wrapping and a separate reported-subject heading are automatic. '
        'Weights .5-2; 1-12 shots per scene; motion_overlay_v1 uses 2-7s video and <=4s photos, >=85% actual moving video and <=15% photos. No source time interval reuse including transition handles. Distinct camera windows in one source file are allowed. Choose visibly framed subjects throughout, not empty pans. '
        'For legacy standalone charts retain 25-60% chart footage. For motion_overlay_v1 NEVER use a chart as a base shot: preserve the overlay schema in the supplied edit (asset_id of the scene chart, start .3-2, duration 2-6, layout left/right/top, rows 1-2 indexes, optional measurement subject/keyframes). Count info exposure 25-60%; keep motion behind it. Prefer a published-length annotation on a verified whole-side view of the exact ship. If suitable endpoints are unavailable, retain the dimensions overlay WITHOUT measurement: the renderer draws an explicitly labeled published-spec proportional diagram, never a false hull measurement. Ceremony at most 10%. Keep true archive/ship/equipment labels. No new footage, facts, fake approvals or narration changes.')
    return scoped_candidate(plan,proposal,feedback,voice,total)

def draft_binding(job,plan,voice,total):
    return fingerprint({'sources':job.row.get('sources',[]),'scenes':plan.get('scenes',[]),'catalog':plan.get('media_catalog'),'audio':voice['audio_sha256'],'timeline':voice['timeline'],'duration':total})

def save_draft(job,plan,voice,total,directory,feedback=None,recovered_from=None):
    cache=Path(directory)/'qa'/'repair-draft.json';cache.parent.mkdir(parents=True,exist_ok=True)
    cache.write_text(json.dumps({'version':'scoped_cut_repair/v1','binding':draft_binding(job,plan,voice,total),'edit':plan['visual_edit'],'safe_caps':plan.get('_source_safe_caps',{}),'scope':plan.get('_repair_scope',[]),'feedback':feedback,'recovered_from':recovered_from,'approved':False},ensure_ascii=False,indent=2),encoding='utf-8')

def recover_draft(job,plan,voice,total,directory):
    """Resume only this recording's unapproved, automatically proposed cut edit."""
    home=Path(directory);binding=draft_binding(job,plan,voice,total);cache=home/'qa'/'repair-draft.json'
    if cache.exists():
        saved=json.loads(cache.read_text(encoding='utf-8'))
        if saved.get('binding')==binding and saved.get('version')=='scoped_cut_repair/v1':return {**plan,'visual_edit':saved['edit'],'_source_safe_caps':saved.get('safe_caps',{}),'_repair_scope':saved.get('scope',[]),'_recovery_feedback':saved.get('feedback')}
    requests=home/'review_requests'
    matching=[]
    for request in sorted(requests.glob('news-auto-visual-'+job.row['id']+'.video_toon_foreign_news_clock_repair_*.input.json'),key=lambda p:p.stat().st_mtime,reverse=True):
        context=json.loads(request.read_text(encoding='utf-8'))
        context_audio=context.get('audio_sha256') or context.get('repair_feedback',{}).get('audio_sha256')
        if context_audio!=voice['audio_sha256']:continue
        if context.get('actual_timeline')!=voice['timeline'] or context.get('actual_duration')!=total or context.get('sources')!=job.row.get('sources',[]):continue
        prior=context.get('plan',{})
        if prior.get('scenes')!=plan['scenes'] or prior.get('media_catalog')!=plan.get('media_catalog'):continue
        matching.append((request,context))
    quality=[(request,context) for request,context in matching if context.get('repair_feedback',{}).get('method')=='actual_selected_frames/v1' and context['repair_feedback'].get('audio_sha256')==voice['audio_sha256'] and context['repair_feedback'].get('bad_shots') and context.get('plan',{}).get('visual_edit')]
    if quality:
        request,context=min(quality,key=lambda item:(len(item[1]['repair_feedback']['bad_shots'])/max(1,sum(len(s['shots']) for s in item[1]['plan']['visual_edit'])),len(item[1]['repair_feedback']['bad_shots']),-item[0].stat().st_mtime))
        recovered={**plan,'visual_edit':context['plan']['visual_edit']};feedback=context['repair_feedback'];save_draft(job,recovered,voice,total,home,feedback,request.name)
        return {**recovered,'_recovery_feedback':feedback}
    for request,context in matching:
        responses=sorted(request.parent.glob(request.name.replace('.input.json','.attempt-*.response.json')),key=lambda p:p.stat().st_mtime,reverse=True)
        for response in responses:
            proposal=json.loads(response.read_text(encoding='utf-8'));edit=proposal.get('scenes')
            if isinstance(edit,list) and len(edit)==len(plan['scenes']):
                save_draft(job,{**plan,'visual_edit':edit},voice,total,home,recovered_from=response.name)
                return {**plan,'visual_edit':edit}
    return plan

def select_reviewed(job,plan,voice,total,directory,runner,run,feedback=None):
    from worker.news_edit_timing import fit
    current=recover_draft(job,plan,voice,total,directory) if not feedback else plan;last=feedback or current.pop('_recovery_feedback',None)
    for attempt in range(6):
        job.check()
        try:
            if last:
                current=repair(job,current,voice,total,last,directory,runner,attempt)
                save_draft(job,current,voice,total,directory)
            current=fit(current,voice['timeline'],total)
            if current.get('presentation')=='motion_overlay_v1':
                validate_reselection(current,rejected_choices(job,current,voice,total,directory))
                from worker.news_motion_anchors import calibrate
                current=calibrate(job,current,voice,total,directory,runner,run)
            checked=review(job,current,voice,total,Path(directory)/'qa'/'selected',runner,run,attempt=attempt)
            if checked['usable']:
                version=job.bridge(directory,'visual_edit',edit=current['visual_edit'],review=checked)
                (Path(directory)/'qa'/'selected-edit.json').write_text(json.dumps({'edit':current['visual_edit'],'review':checked,'version':version['revision'],'edit_hash':version['edit_hash']},ensure_ascii=False,indent=2),encoding='utf-8')
                return current,version
            last=checked;save_draft(job,current,voice,total,directory,checked)
        except SourceError as exc:
            last={'error':str(exc),'bad_shots':current.get('_repair_scope',last.get('bad_shots',[]) if last else [])};save_draft(job,current,voice,total,directory)
    raise SourceError('자동 컷 보정을 완료하지 못했습니다. 확정 대본·녹음과 검토 결과를 보존했습니다: '+str(last)[:400])

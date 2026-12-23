"""Locate the real bow/stern in exact selected frames before drawing a published length."""
import copy,json
from pathlib import Path
from worker.foreign_shorts_source import SourceError,digest
from worker.political_news_plan import fingerprint

def calibrate(job,plan,voice,total,directory,runner,run):
    from worker.news_media_render import shot_schedule
    from worker.news_motion import overlay_data
    items,_=shot_schedule(plan,voice['timeline'],total,subject_mode=True,explainer_mode=True)
    targets=[(a,s,i,n) for _,a,s,i,n in items if s.get('overlay',{}).get('measurement')]
    if not targets:return plan
    binding=fingerprint({'targets':[(a['sha256'],s['start'],s['duration'],s['overlay']['measurement']['subject']) for a,s,_,_ in targets],'audio':voice['audio_sha256']});home=Path(directory)/'qa'/'anchors'/binding[:16];home.mkdir(parents=True,exist_ok=True);cache=home/'anchors.json'
    if cache.exists():result=json.loads(cache.read_text(encoding='utf-8'))['result']
    else:
        paths=[];context=[]
        for a,s,i,n in targets:
            samples=[]
            for j,f in enumerate((0,.5,.985)):
                p=home/f's{i+1}-c{n+1}-{j}.jpg';at=s['start']+s['duration']*f
                run(['-y','-v','error','-ss',str(at),'-i',a['file'],'-frames:v','1','-vf','scale=960:540:force_original_aspect_ratio=decrease,pad=960:540:(ow-iw)/2:(oh-ih)/2',str(p)]);paths.append(str(p.resolve()));samples.append({'time':at,'sha256':digest(p)})
            context.append({'scene':i+1,'shot':n+1,'actual_subject':s['overlay']['measurement']['subject'],'asset_metadata':{k:a.get(k) for k in ('id','description','event_label','date')},'samples':samples})
        result=runner._stage('news-measurement-'+job.row['id'],'video_toon_foreign_news_measurement_anchors',{'targets':context,'_local_image_paths':paths},
            'Inspect these ACTUAL exact selected START/MIDDLE/END frames. Return {anchors:[{scene:integer,shot:integer,subject:string,full_side:boolean,keyframes:[{bow:[x,y],stern:[x,y]},{bow:[x,y],stern:[x,y]},{bow:[x,y],stern:[x,y]}],reason:string}]}. '
            'Locate the visible real bow and stern hull endpoints, normalized to the supplied complete 16:9 canvas including letterbox. Use points at the same consistent hull/waterline level, not the mast top. Full_side true ONLY if BOTH ends of the exact named source ship are visibly inside all three frames. Reject a cropped hull or a different ship; metadata alone is not pixel proof. '
            'This is an annotation of a separately sourced PUBLISHED length, not a physical size estimated from the pixels. Do not invent metric dimensions or claim weapon operation. If not suitable set full_side false and explain so the editor selects another reviewed window.')
        cache.write_text(json.dumps({'binding':binding,'result':result,'method':'exact_source_frames_anchor_review/v1'},ensure_ascii=False,indent=2),encoding='utf-8')
    anchors=result.get('anchors',[])
    if len(anchors)!=len(targets):raise SourceError('길이선의 모든 실제 측면 구도를 확인하세요.')
    edited=copy.deepcopy(plan)
    for a,s,i,n in targets:
        found=next((r for r in anchors if r.get('scene')==i+1 and r.get('shot')==n+1),None)
        if not found or found.get('full_side') is not True or found.get('subject')!=s['overlay']['measurement']['subject']:raise SourceError(f'장면 {i+1} 컷 {n+1}: 선수·선미가 모두 보이는 실제 대상 측면을 다시 선택하세요. '+str((found or {}).get('reason','')))
        shot=edited['visual_edit'][i]['shots'][n];shot['overlay']['measurement']['keyframes']=found['keyframes'];overlay_data(edited,i,a,shot,s['duration'])
    return edited

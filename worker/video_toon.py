"""Versioned video-toon assets -> fixed-camera native AE composition.

The final voice is read for an approximate amplitude-driven mouth, never modified.
No foreground extraction, character travel, generated frames or guessed clean plates.
"""
from __future__ import annotations
import copy
import hashlib
import math
import re
from pathlib import Path

CONTRACT = 'video_toon/v1'
ACTING_CONTRACT = 'video_toon/v2'
VERSION = 'video_toon_ae/v2'
REVIEW_CONTRACT = 'video_toon_actual_sources/v4'
REVIEW_TASK = '''For a video-toon composition the primary source reference is ONLY the background, not the finished character drawing. Compare each actual output with the separately attached ACTUAL registered PNG assets and frozen video_toon scene/lines. Those PNGs intentionally supply characters, expression swaps, mouths, blinks and isolated parts. Verify their identity, clean alpha/underlay, fixed actor rectangle, static background and actual timed state changes; do not label planned character compositing as invented because the background lacks it. For messenger scenes compare output with the exact attached server-rasterized cards and recorded message start times. Review metadata is a binding record, not visual proof: inspect actual pixels. Synthetic technical fixtures establish geometry/timing only, never production anatomy, acting or listening approval. A caption reaching the file's exact end cannot have an after_end image; inspect its last decodable frame and measured file end instead of inventing a frame beyond the file. A one-scene sequence has no outside neighbor boundary; assess its start/end and actual internal changes. Do not claim unseen continuity or phoneme-level accuracy. '''


def attach_review_sources(context,scene,directory,fresh,*,acting_clock=True):
    """Supply actual source pixels, also when a prior rendered cut was recovered."""
    f=scene.get('video_toon')
    if not f:return
    directory=Path(directory)/'video-toon-review-sources';directory.mkdir(parents=True,exist_ok=True)
    cached=scene.setdefault('_video_toon_reference_files',{})
    from ae_scene_production import _download
    for a in [*f['assets'],*f.get('cards',[])]:
        fresh();sha=a['sha256'];path=Path(cached.get(sha,directory/(sha+'.png')))
        if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest()!=sha:
            _download(a['gcs_bucket'],a['gcs_path'],path)
        if hashlib.sha256(path.read_bytes()).hexdigest()!=sha:raise ValueError('Video-toon review source changed')
        cached[sha]=str(path)
        context['_local_image_paths'].append(str(path.resolve()))
        context.setdefault('image_labels',[]).append('ACTUAL video-toon '+str(a.get('role','messenger_card'))+' '+str(a.get('id',sha))+' pose '+str(a.get('pose_asset_id',''))+' SHA '+sha)
    context['video_toon']={k:v for k,v in f.items() if k!='assets'}
    context['video_toon']['source_metadata']=f['assets']
    fps=f.get('fps',scene.get('_video_toon_fps',24));lines={l['index']:l for l in f['lines']}
    event_clock=f['contract']==ACTING_CONTRACT
    def execution(c):
        authored=cue_time(c,lines);frame=math.floor(authored*fps+.5) if event_clock else math.ceil(authored*fps-1e-7)
        return {'pose_asset_id':c['pose_asset_id'],'subtitle_index':c['subtitle_index'],'phase':c.get('phase','start'),'offset_seconds':c.get('offset_seconds',0),'frame':frame,'at_seconds':frame/fps,'authored_seconds':authored}
    context['video_toon']['execution_clock']={'fps':fps,'policy':'nearest_frame' if event_clock else 'legacy_authored_layer_boundary','cues':[{'actor':a['speaker'],**execution(c)} for a in f['scene']['actors'] for c in a['cues']]}
    # The compositor samples an automatic blink separately from acting cues.
    # Bind its frame clock and eligible poses so a silent scene can be verified.
    context['video_toon']['execution_clock']['blink']={
        'policy':'Only the active pose with a reviewed blink layer. Independent of subtitle cues. Frame end excluded.',
        'poses':[a['pose_asset_id'] for a in f['assets'] if a.get('role')=='blink'],
        'frame_ranges':[[math.ceil((t+3.72)*fps),min(math.ceil((t+3.86)*fps),math.ceil(f['duration']*fps))]
                        for t in range(0,math.ceil(f['duration']),4) if t+3.72<f['duration']]}
    context['video_toon']['execution_clock']['speech_samples']=scene.get('_video_toon_speech_samples',[])
    context['video_toon']['stage_camera']=(scene.get('prepared_direction') or {}).get('keys',[])
    context['video_toon_review_contract']=REVIEW_CONTRACT
    context['required_checks']=list(context.get('required_checks',[]))+['video_toon_source_identity','video_toon_isolation']+(['video_toon_acting_clock'] if acting_clock else [])


def review_scope(context,actual_times,requested_times):
    """Each batch proves its own pixels; all requested times must still be reviewed."""
    context['video_toon_sample_scope']={
        'actual_times':list(actual_times),'all_requested_times':list(requested_times),
        'policy':'Inspect only the explicitly supplied actual output timestamps in this batch. Other requested timestamps are reviewed in separate batches, never infer their state or fail this batch because they are absent. For each shown time compare the frozen active pose, speaker, mouth, blink and isolated part with its actual PNG. All batches must pass before the scene passes.'}


def retry_review_shape(runner,job_id,name,context,response):
    """Reinspect actual images once when a positive review has a wrong ID schema."""
    if not isinstance(response,dict):return response
    required=context['required_checks'];checks=response.get('checks',[]) if isinstance(response,dict) else []
    by_id={c.get('id'):c for c in checks if isinstance(c,dict)}
    if (response.get('passed') is not True or response.get('critical_issues')!=[]
        or any(by_id.get(k,{}).get('passed') is not True or not by_id.get(k,{}).get('evidence') for k in required)
        or len(checks)==len(required) and set(by_id)==set(required)):
        return response
    return runner._stage(job_id,name,{**context,'previous_schema_response':response},
        REVIEW_TASK+'Reinspect the attached ACTUAL rendered images and source PNGs. The previous response has an invalid check-ID schema. Return {passed:boolean,repair_scope:direction_only|source_material|uncertain,critical_issues:[],checks:[{id,passed,evidence}]}. Include EXACTLY one check for each required_checks ID and NO additional IDs. Put audio measurements into an existing relevant check, never add narration_preservation. Judge actual supplied pixels and recorded measurements independently; never copy an approval merely to repair JSON. Follow the supplied sample/final review scope and record uncertainty truthfully.')


def review_times(scene,fps):
    f=scene.get('video_toon')
    if not f:return set()
    times={sample['frame']/fps for sample in scene.get('_video_toon_speech_samples',[]) if sample['fps']==fps}
    lines={l['index']:l for l in f['lines']};speakers={a['speaker'] for a in f['scene']['actors']}
    for line in f['lines']:
        if f['scene']['kind']=='messenger' or line['speaker'] in speakers:
            times.update((line['start']-1/fps,line['start']+1/fps,(line['start']+line['end'])/2,line['end']+1/fps))
    for actor in f['scene']['actors']:
        for cue in actor['cues']:
            at=cue_time(cue,lines,fps if f['contract']==ACTING_CONTRACT else None);times.update((at-1/fps,at,at+1/fps))
            if cue.get('gesture_asset_id'):times.update((at+.12,at+.24,at+.48))
    if any(a['role']=='blink' for a in f['assets']) and f['duration']>3.86:times.update((3.7,3.79,3.88))
    return {max(0,min(f['duration']-1/fps,t)) for t in times}


def cue_time(cue,lines,fps=None):
    edge=cue.get('phase','start');offset=cue.get('offset_seconds',0)
    if type(offset) not in (int,float) or not math.isfinite(offset):raise ValueError('Invalid acting cue anchor')
    if edge=='scene_start':
        if cue.get('subtitle_index',False) is not None or not 0<=offset<=45:raise ValueError('Invalid scene-relative acting cue')
        at=offset
    else:
        index=cue.get('subtitle_index')
        if edge not in ('start','end') or type(index) is not int or index not in lines or abs(offset)>10:raise ValueError('Invalid acting cue anchor')
        at=lines[index][edge]+offset
    return math.floor(at*fps+.5)/fps if fps else at


def capture_frame(video,seconds,path,fps,frames):
    """Decode by frame index; record actual showinfo PTS rather than seek labels."""
    import subprocess
    from ae_media_utils import ffmpeg
    index=max(0,min(frames-1,math.floor(seconds*fps+.5)));path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    completed=subprocess.run([ffmpeg(),'-v','info','-y','-i',str(video),'-vf',f'select=eq(n\\,{index}),showinfo','-fps_mode','vfr','-frames:v','1',str(path)],capture_output=True,text=True,encoding='utf-8',errors='replace',check=True)
    values=re.findall(r'pts_time:([-+0-9.eE]+)',completed.stderr)
    if not path.is_file() or not values:raise ValueError('Actual video-toon frame PTS was not decoded')
    pts=float(values[0])
    if not math.isfinite(pts) or abs(pts-index/fps)>1/fps+.0001:raise ValueError('Video-toon decoded presentation clock differs from its frame clock')
    return {'file':str(path.resolve()),'frame_index':index,'pts_seconds':pts,'requested_seconds':seconds,'fps':fps}


def validate(scene, snapshot):
    f = scene.get('video_toon')
    if not isinstance(f, dict) or f.get('contract') not in (CONTRACT,ACTING_CONTRACT):
        raise ValueError('Missing video-toon execution contract')
    duration = scene['end'] - scene['start']
    if not math.isfinite(duration) or abs(f.get('duration', -1)-duration) > .001:
        raise ValueError('Video-toon final voice interval changed')
    if f['contract']==ACTING_CONTRACT and f.get('fps')!=snapshot['motion']['fps']:raise ValueError('Video-toon acting frame rate changed')
    if snapshot['motion'].get('production_method', 'ae') != 'ae' or snapshot['motion']['automation']['mode'] != 'ae_only':
        raise ValueError('Video-toon requires native Adobe AE with immutable voice')
    s = f.get('scene', {})
    if s.get('kind') not in ('stage','messenger') or not isinstance(f.get('assets'),list) or len(f['assets'])>2000:
        raise ValueError('Invalid video-toon scene/assets')
    assets = {a.get('id'):a for a in f['assets']}
    if len(assets)!=len(f['assets']):raise ValueError('Duplicate video-toon asset identity')
    def asset(id,role=None):
        a=assets.get(id)
        if not a or (role and a.get('role')!=role) or not re.fullmatch('[a-f0-9]{64}',a.get('sha256','')) or not a.get('gcs_bucket') or not a.get('gcs_path') or a.get('review',{}).get('sha256')!=a['sha256'] or a['review'].get('passed') is not True or not str(a['review'].get('observations','')).strip():
            raise ValueError('Missing reviewed source-bound video-toon asset: '+str(id))
        return a
    rows=snapshot.get('subtitles',[])
    expected=[]
    for i,r in enumerate(rows):
        if int(r.get('scene_number') or 0)==scene['number']:
            manual=r.get('editor_speaker') or {};speaker=r.get('speaker')
            name=(manual.get('name') if manual.get('text')==r.get('text') else None) or r.get('dialogue_speaker') or (speaker.get('name') if isinstance(speaker,dict) else None) or r.get('speaker_name') or (speaker if isinstance(speaker,str) else None) or r.get('character_name') or ''
            expected.append(dict(index=i,start=max(0,float(r['start'])-scene['start']),end=min(duration,float(r['end'])-scene['start']),speaker=str(name).strip(),text=str(r.get('text') or ''),kind=str(r.get('dialogue_kind') or 'dialogue')))
    if f.get('lines')!=expected:raise ValueError('Video-toon speech, attribution or timing changed')
    lines={l['index']:l for l in f['lines']}
    actors=s.get('actors',[])
    if not isinstance(actors,list) or len(actors)>8:raise ValueError('Invalid actor list')
    if s['kind']=='stage':
        asset(s.get('background_asset_id'),'background')
        if not actors or s.get('messages'):raise ValueError('Stage needs actual character artwork')
    for actor in actors:
        p=asset(actor.get('pose_asset_id'),'pose');r=actor.get('rect')
        if p.get('character')!=actor.get('speaker') or not isinstance(r,list) or len(r)!=4 or any(type(n) not in (int,float) or not math.isfinite(n) for n in r) or r[0]<0 or r[1]<0 or min(r[2:])<=.01 or r[0]+r[2]>1.000001 or r[1]+r[3]>1.000001:raise ValueError('Invalid actor identity/framing')
        seen=set()
        for cue in actor.get('cues',[]):
            index=cue.get('subtitle_index');pose=asset(cue.get('pose_asset_id'),'pose')
            if pose.get('character')!=actor['speaker']:raise ValueError('Invalid source-bound acting cue')
            if 'hidden' in cue and (type(cue['hidden']) is not bool or cue['hidden'] and (cue.get('phase')!='scene_start' or cue.get('gesture_asset_id'))):
                raise ValueError('Invalid layer visibility cue')
            if f['contract']==CONTRACT and (cue.get('phase','start')!='start' or cue.get('offset_seconds',0)!=0):raise ValueError('Acting event clock requires video_toon/v2 worker acknowledgement')
            at=cue_time(cue,lines,snapshot['motion']['fps'] if f['contract']==ACTING_CONTRACT else None)
            frame=math.floor(at*snapshot['motion']['fps']+.5)
            if at<0 or at>=duration or frame in seen:raise ValueError('Acting cues overlap or leave the recorded scene')
            seen.add(frame)
            if cue.get('gesture_asset_id'):
                part=asset(cue['gesture_asset_id'],'part');pivot=part.get('pivot')
                if part.get('pose_asset_id')!=pose['id'] or part.get('clean_underlay') is not True or not isinstance(pivot,list) or len(pivot)!=2 or any(type(v) not in (int,float) or not 0<=v<=1 for v in pivot):raise ValueError('Small gesture requires a genuinely isolated part and clean underlying pose')
    for a in assets.values():
        asset(a['id'])
        if a['role']!='background' and a.get('has_transparency') is not True:raise ValueError('Moving foreground must be transparent')
        if a['role'] in ('mouth_closed','mouth_half','mouth_open','blink','part'):
            p=asset(a.get('pose_asset_id'),'pose')
            if (a.get('width'),a.get('height'))!=(p.get('width'),p.get('height')):raise ValueError('Patch/pose canvas mismatch')
            if a['role']=='part' and a.get('clean_underlay') is not True:raise ValueError('Part has no clean underlay')
    if s['kind']=='messenger':
        if actors or not s.get('messages') or len(s['messages'])>100:raise ValueError('Invalid messenger composition')
        for m in s['messages']:
            line=lines.get(m.get('subtitle_index'))
            if not line or m.get('text')!=line['text'] or m.get('speaker')!=line['speaker'] or m.get('side') not in ('left','right'):raise ValueError('Messenger differs from actual dialogue')
        cards=f.get('cards')
        if not isinstance(cards,list) or not cards or cards[0].get('at')!=0 or len(cards)>101:raise ValueError('Missing rendered messenger cards')
        previous=-1
        for c in cards:
            if type(c.get('at')) not in (int,float) or not previous<c['at']<duration or not re.fullmatch('[a-f0-9]{64}',c.get('sha256','')) or not c.get('gcs_bucket') or not c.get('gcs_path'):raise ValueError('Invalid messenger card clock/hash')
            previous=c['at']
    return f


def mouth_level(pcm, rate, seconds):
    start=max(0,math.floor((seconds-.02)*rate));end=min(len(pcm),math.ceil((seconds+.02)*rate))
    rms=math.sqrt(sum(float(v)*float(v) for v in pcm[start:end])/max(1,end-start))
    return 2 if rms>.06 else 1 if rms>.012 else 0


def speech_samples(f,fps):
    speakers={a['speaker'] for a in f['scene']['actors']}
    targets=[]
    for line in f['lines']:
        if line['speaker'] not in speakers or line.get('kind') in ('narration','thought','screen_only'):continue
        midpoint=(line['start']+line['end'])/2
        candidates=[(i,s) for i,s in enumerate(f['samples'])
                    if line['start']<=s['at']<line['end'] and s['level']>0]
        if not candidates:continue
        i,s=max(candidates,key=lambda x:(x[1]['level'],-abs(x[1]['at']-midpoint)))
        targets.append(dict(index=line['index'],frame=i,fps=fps,level=s['level']))
    return targets


def prepare(scene,snapshot,directory,fresh,download,voice):
    from PIL import Image
    from ae_media_utils import ffmpeg
    import numpy as np
    import subprocess
    f=copy.deepcopy(validate(scene,snapshot));directory=Path(directory);directory.mkdir(parents=True,exist_ok=True)
    for a in [*f['assets'],*f.get('cards',[])]:
        fresh();path=directory/(a['sha256']+'.png')
        if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest()!=a['sha256']:
            download(a,path)
        if hashlib.sha256(path.read_bytes()).hexdigest()!=a['sha256']:raise ValueError('Video-toon pixels changed after submission')
        with Image.open(path) as im:
            im.load()
            if 'width' in a and im.size!=(a['width'],a['height']):raise ValueError('Video-toon canvas changed')
            if a.get('role')=='background' and im.convert('RGBA').getchannel('A').getextrema()[0]!=255:raise ValueError('Background has holes')
            if a.get('role') not in (None,'background'):
                lo,hi=im.convert('RGBA').getchannel('A').getextrema()
                if lo!=0 or hi==0:raise ValueError('Foreground alpha is not isolated')
        a['file']=str(path.resolve())
    fps=snapshot['motion']['fps'];duration=f['duration'];frames=math.ceil(scene['end']*fps-1e-7)-math.ceil(scene['start']*fps-1e-7)
    raw=subprocess.run([ffmpeg(),'-v','error','-ss',str(scene['start']),'-i',str(voice),'-t',str(duration),'-ac','1','-ar','16000','-f','f32le','pipe:1'],capture_output=True,check=True).stdout
    pcm=np.frombuffer(raw,dtype='<f4')
    if abs(len(pcm)/16000-duration)>.12:raise ValueError('Final voice does not cover video-toon scene')
    f['samples']=[dict(at=i/fps,level=mouth_level(pcm,16000,i/fps)) for i in range(frames)]
    # A whispered question can be quiet both at onset and midpoint. Include
    # a frame actually assigned to an open mouth, without dropping boundary checks.
    scene['_video_toon_speech_samples']=speech_samples(f,fps)
    f['renderer']=VERSION
    if f['contract']==ACTING_CONTRACT:
        lines={l['index']:l for l in f['lines']}
        for actor in f['scene']['actors']:
            for cue in actor['cues']:cue['at_seconds']=cue_time(cue,lines,fps)
    fresh();return f


def bind_prepared(prepared,runtime):
    plan=prepared['plan'];out=plan['output'];plan['width']=out['width'];plan['height']=out['height'];plan['video_toon_runtime']=runtime
    return prepared


JSX = r'''
    // All runtime artwork was decoded and SHA-checked on this worker.
    (function(){
      var F=P.video_toon_runtime,A={},D=S.duration;
      for(var ai=0;ai<F.assets.length;ai++)A[F.assets[ai].id]=F.assets[ai];
      for(var oi=source.numLayers;oi>=1;oi--)source.layer(oi).enabled=false;
      source.bgColor=[16/255,23/255,34/255];
      source.layers.addSolid([16/255,23/255,34/255],'toon_backdrop',W,H,1,D);
      function add(target,a,rect,begin,end){
        var ft=app.project.importFile(new ImportOptions(new File(a.file))),l=target.layers.add(ft),tr=l.property('ADBE Transform Group');
        l.inPoint=begin;l.outPoint=end;
        var k=Math.min(rect[2]*target.width/ft.width,rect[3]*target.height/ft.height);
        tr.property('ADBE Position').setValue([(rect[0]+rect[2]/2)*target.width,(rect[1]+rect[3]/2)*target.height]);
        tr.property('ADBE Scale').setValue([k*100,k*100]);return l;
      }
      function hold(prop,t,v){prop.setValueAtTime(t,v);var i=prop.nearestKeyIndex(t);prop.setInterpolationTypeAtKey(i,KeyframeInterpolationType.HOLD,KeyframeInterpolationType.HOLD);}
      function mouthIndex(speaking,level,hasHalf){
        if(!speaking||!level)return 0;
        return hasHalf?level:2;
      }
      function related(p,role){for(var n=0;n<F.assets.length;n++)if(F.assets[n].pose_asset_id===p&&F.assets[n].role===role)return F.assets[n];return null;}
      function line(index){for(var n=0;n<F.lines.length;n++)if(F.lines[n].index===index)return F.lines[n];throw Error('Missing actual dialogue');}
      if(F.scene.kind==='messenger'){
        for(var ci=0;ci<F.cards.length;ci++)add(source,F.cards[ci],[0,0,1,1],F.cards[ci].at,ci+1<F.cards.length?F.cards[ci+1].at:D);
      }else{
        add(source,A[F.scene.background_asset_id],[0,0,1,1],0,D);
        for(var ac=0;ac<F.scene.actors.length;ac++){
          var actor=F.scene.actors[ac],cues=actor.cues.slice();function cueAt(c){return c.at_seconds!==undefined?c.at_seconds:line(c.subtitle_index).start;}cues.sort(function(a,b){return cueAt(a)-cueAt(b);});
          var states=[{at:0,pose_asset_id:actor.pose_asset_id}];
          for(var cq=0;cq<cues.length;cq++){var c=cues[cq],at=cueAt(c);var nextState={at:at,pose_asset_id:c.pose_asset_id,gesture_asset_id:c.gesture_asset_id,hidden:c.hidden===true};if(at===0)states[0]=nextState;else states.push(nextState);}
          // One actor subcomposition preserves actor stacking across every expression.
          var actorComp=app.project.items.addComp('toon_actor_'+actor.id,W,H,1,D,S.fps);
          for(var si=0;si<states.length;si++){
            var state=states[si],begin=state.at,end=si+1<states.length?states[si+1].at:D,pose=state.pose_asset_id;
            if(state.hidden||end<=begin)continue;
            add(actorComp,A[pose],actor.rect,begin,end);
            var mouths=[related(pose,'mouth_closed'),related(pose,'mouth_half'),related(pose,'mouth_open')];
            for(var mo=0;mo<3;mo++)if(mouths[0]&&mouths[2]&&mouths[mo]){
              var ml=add(actorComp,mouths[mo],actor.rect,begin,end),op=ml.property('ADBE Transform Group').property('ADBE Opacity'),last=-1;
              for(var sm=0;sm<F.samples.length;sm++){var t=F.samples[sm].at;if(t<begin||t>=end)continue;var speaking=false;
                for(var li=0;li<F.lines.length;li++){var ln=F.lines[li];if(ln.speaker===actor.speaker&&ln.kind!=='thought'&&ln.kind!=='screen_only'&&ln.kind!=='narration'&&t>=ln.start&&t<ln.end)speaking=true;}
                var val=mouthIndex(speaking,F.samples[sm].level,!!mouths[1])===mo?100:0;if(val!==last){hold(op,t,val);last=val;}
              }
            }
            var blink=related(pose,'blink');if(blink){var bl=add(actorComp,blink,actor.rect,begin,end),bo=bl.property('ADBE Transform Group').property('ADBE Opacity'),lastBlink=-1;
              for(var bi=0;bi<F.samples.length;bi++){var bt=F.samples[bi].at;if(bt<begin||bt>=end)continue;var bv=bt%4>=3.72&&bt%4<3.86?100:0;if(bv!==lastBlink){hold(bo,bt,bv);lastBlink=bv;}}
            }
            var part=state.gesture_asset_id?A[state.gesture_asset_id]:related(pose,'part');
            if(part){var pl=add(actorComp,part,actor.rect,begin,end),tr=pl.property('ADBE Transform Group'),ft=pl.source,sc=Math.min(actor.rect[2]*W/ft.width,actor.rect[3]*H/ft.height),x=actor.rect[0]*W+(actor.rect[2]*W-ft.width*sc)/2,y=actor.rect[1]*H+(actor.rect[3]*H-ft.height*sc)/2;
              tr.property('ADBE Anchor Point').setValue([part.pivot[0]*ft.width,part.pivot[1]*ft.height]);tr.property('ADBE Position').setValue([x+part.pivot[0]*ft.width*sc,y+part.pivot[1]*ft.height*sc]);
              var rot=tr.property('ADBE Rotate Z');rot.setValueAtTime(begin,0);
              if(state.gesture_asset_id)for(var gi=1;gi<=Math.ceil(.48*S.fps);gi++){var elapsed=Math.min(.48,gi/S.fps);if(begin+elapsed>=end)break;rot.setValueAtTime(begin+elapsed,4*Math.sin(elapsed/.48*Math.PI));}
            }
          }
          source.layers.add(actorComp);
        }
      }
    })();
'''


def with_jsx(script,plan):
    if not plan.get('video_toon_runtime'):return script
    script=script.replace('if(footage.width!==W || footage.height!==H) throw new Error("Layer canvas mismatch "+L.id);','')
    script=script.replace('    ownsProject=true;','    ownsProject=true; app.project.workingSpace=""; app.project.linearBlending=false; app.project.linearizeWorkingSpace=false; app.project.bitsPerChannel=8;')
    anchor='    applySceneEffects(source,semanticLayers);'
    if anchor not in script:raise ValueError('AE video-toon insertion point changed')
    return script.replace(anchor,JSX+'\n'+anchor)

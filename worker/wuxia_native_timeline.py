"""Execute the frozen editor schedule: state cuts, ambient patches, editable lettering."""
import copy,json
from pathlib import Path
from PIL import Image
from ambient_loop import digest,prepare_runtime,frame_index

def prepare(timeline,directory,fresh,download,duration,fps,audio=None,*,aspect='16:9'):
 if timeline.get('contract') not in ('wuxia_native_timeline/v1','wuxia_native_timeline/v2','wuxia_native_timeline/v3','wuxia_native_timeline/v4','wuxia_native_timeline/v5','wuxia_native_timeline/v6'):raise ValueError('Invalid wuxia timeline')
 if any(s.get('dialogue_mouths') for s in timeline.get('states',[])) and timeline['contract'] not in ('wuxia_native_timeline/v2','wuxia_native_timeline/v3','wuxia_native_timeline/v4','wuxia_native_timeline/v5','wuxia_native_timeline/v6'):raise ValueError('Mouth patches require the updated native timeline contract')
 result=copy.deepcopy(timeline);directory=Path(directory);directory.mkdir(parents=True,exist_ok=True)
 states=result.get('states') or [];samples=result.get('samples') or []
 from worker.wuxia_generation_gate import assert_sources_usable
 assert_sources_usable(states)
 if not 1<=len(states)<=100 or len(samples)!=__import__('math').ceil(duration*fps):raise ValueError('Wuxia schedule does not match finalized timing')
 if timeline.get('anatomy_required') is True and any((s.get('anatomy_approval') or {}).get('source_sha256')!=s.get('sha256') or (s.get('anatomy_approval') or {}).get('decision')!='passed' for s in states):raise ValueError('Actual source anatomy approval missing or stale')
 if any(s.get('anatomy_hold') for s in states):raise ValueError('Unapproved anatomy source cannot be rendered; regenerate and review')
 ids={s['asset_id'] for s in states}
 if len(ids)!=len(states):raise ValueError('Duplicate wuxia state')
 for i,sample in enumerate(samples):
  if abs(sample['at']-i/fps)>1e-7 or sample['state'] not in ids:raise ValueError('Invalid wuxia output frame clock')
 from wuxia_effects import validate_samples
 validate_samples(timeline)
 from wuxia_transition import validate as validate_transitions
 validate_transitions(timeline)
 from wuxia_motion import validate as validate_motion
 validate_motion(timeline)
 from wuxia_cinematic_runtime import prepare as prepare_cinematic
 prepare_cinematic(result,directory/'cinematic')
 for state in states:
  fresh();path=directory/(state['sha256']+'.png')
  if not path.exists() or digest(path)!=state['sha256']:download(state,path)
  if digest(path)!=state['sha256']:raise ValueError('Wuxia state checksum mismatch')
  with Image.open(path) as image:
   if image.format!='PNG' or getattr(image,'n_frames',1)!=1:raise ValueError('Wuxia source must remain a still PNG')
   if image.width*image.height>16_000_000:raise ValueError('Wuxia source canvas too large')
   state['canvas_size']=list(image.size)
  state['file']=str(path.resolve())
  state['ambient_runtime']=prepare_runtime(path,state.get('ambient_loops',[]),directory/'ambient',fresh,download)
  from wuxia_mouth import prepare as prepare_mouths
  state['mouth_runtime']=prepare_mouths(path,state.get('dialogue_mouths',[]),directory/'mouths',fresh,download,audio)
 from wuxia_state_clip import prepare as prepare_state_clips
 prepare_state_clips(result,directory/'state-clips',fresh,download)
 backdrop=result.get('transition_source')
 if backdrop:
  fresh();path=directory/('transition-'+backdrop['sha256']+'.png')
  if not path.exists() or digest(path)!=backdrop['sha256']:download(backdrop,path)
  if digest(path)!=backdrop['sha256']:raise ValueError('Transition source checksum mismatch')
  with Image.open(path) as image:
   if image.format!='PNG' or getattr(image,'n_frames',1)!=1 or image.width*image.height>16_000_000:raise ValueError('Invalid transition source PNG')
  backdrop['file']=str(path.resolve())
  neighbor=result.get('panel_transition_source')
  if neighbor:
   from ae_media_utils import ref
   from scene_panel_composition import boundary_frame
   asset=neighbor['asset'];meta=asset.get('metadata') or {};bucket,key=ref(asset)
   expected=meta.get('sha256') or meta.get('reviewed_source_sha256') or asset.get('checksum')
   if (bucket,key)!=(backdrop['gcs_bucket'],backdrop['gcs_path']):
    path=directory/('previous-panel-original'+Path(key).suffix)
    fresh();download({'gcs_bucket':bucket,'gcs_path':key},path)
   if expected and digest(path)!=expected:raise ValueError('패널 전환 원화 해시가 바뀌었습니다.')
   fresh()
   panel_frame=boundary_frame(path,neighbor,directory/'transition-panels',fps,last=True,aspect=aspect)
   backdrop.update(file=str(panel_frame.resolve()),panel_frame_sha256=digest(panel_frame))
 result['size']=[1920,1080]
 return result


def bind_prepared(prepared,runtime):
 """The frozen web timeline owns all Wuxia camera/effect execution."""
 plan=prepared['plan'];plan['wuxia_runtime']=runtime
 plan['width'],plan['height']=runtime['size']
 prepared['layers']['original']=Path(runtime['states'][0]['file'])
 plan['camera']=[dict(t=t,x=.5,y=.5,scale=1,rotation=0,opacity=100)for t in (0,1)]
 plan['fit']='cover';plan['effects']=[];plan['lights']=[]
 plan['transition']={'in':'none','out':'none','fraction':0}
 return prepared

def jsx(timeline,duration,fps):
 states=[]
 for state in timeline['states']:
  keys=[];previous=False
  for sample in timeline['samples']:
   active=sample['state']==state['asset_id']
   if active!=previous:keys.append([sample['at'],100 if active else 0]);previous=active
  patches=[]
  expressions=state.get('face_expressions') or ([state['face_expression']] if state.get('face_expression') else [])
  for expression in expressions:
   if digest(Path(expression['file']))!=expression['patch_sha256']:raise ValueError('검수한 얼굴 표정 레이어가 변경되었습니다.')
   patches.append({'file':expression['file'],'keys':[[expression['start_frame']/fps,100],[min(duration,expression['end_frame']/fps),0]],
                   'layer_name':'editor_face_expression'})
  for loop_id,loop in enumerate(state['ambient_runtime']):
   frame_keys=[[] for _ in loop['frames']];previous=None
   for sample in timeline['samples']:
    visible=next((a for a in sample.get('ambient',[]) if a['loop']==loop_id),None)
    current=visible['frame'] if sample['state']==state['asset_id'] and visible else None
    if current is not None and (type(current) is not int or not 0<=current<len(loop['frames'])):raise ValueError('Invalid frozen ambient frame')
    if current!=previous:
     if previous is not None:frame_keys[previous].append([sample['at'],0])
     if current is not None:frame_keys[current].append([sample['at'],100])
     previous=current
   patches.extend({'file':file,'keys':k} for file,k in zip(loop['files'],frame_keys))
  for mouth_id,mouth in enumerate(state.get('mouth_runtime',[])):
   pose_keys={p:[] for p in ('closed','half','open')};previous=None
   for sample in timeline['samples']:
    visible=next((m for m in sample.get('mouths',[]) if m['mouth']==mouth_id),None)
    current=visible['pose'] if sample['state']==state['asset_id'] and visible else None
    if current is not None and current not in pose_keys:raise ValueError('Invalid frozen mouth pose')
    if current!=previous:
     if previous is not None:pose_keys[previous].append([sample['at'],0])
     if current is not None:pose_keys[current].append([sample['at'],100])
     previous=current
   patches.extend({'file':mouth['files'][p],'keys':k} for p,k in pose_keys.items())
  if state.get('editor_face_motion'):
   from editor_face_motion import verified_patches
   patches.extend(verified_patches(state['editor_face_motion']))
  states.append({'file':state['file'],'keys':keys,'patches':patches})
 graphics=[]
 for identity,g in timeline['graphics'].items():
  keys=[]
  for sample in timeline['samples']:
   pose=next((p for p in sample['graphics'] if p['id']==identity),None)
   keys.append([sample['at'],pose['opacity']*100 if pose else 0,pose['scale']*100 if pose else 100,pose['rotation'] if pose else 0])
  graphics.append({**g,'keys':keys})
 data=json.dumps({'states':states,'graphics':graphics,'effect_samples':[{'at':sample['at'],**({'dx':0,'dy':0,'scale':1,'overlays':[]}|sample.get('effects',{}))} for sample in timeline['samples']] if timeline.get('contract') in ('wuxia_native_timeline/v3','wuxia_native_timeline/v4','wuxia_native_timeline/v5','wuxia_native_timeline/v6') else []},ensure_ascii=True,allow_nan=False)
 source_js='''
    var WT='''+data+''';
    function whold(p){for(var k=1;k<=p.numKeys;k++)p.setInterpolationTypeAtKey(k,KeyframeInterpolationType.HOLD,KeyframeInterpolationType.HOLD);}
    function wshape(vertices,closed){var sh=new Shape(),ins=[],outs=[];for(var k=0;k<vertices.length;k++){ins.push([0,0]);outs.push([0,0]);}sh.vertices=vertices;sh.inTangents=ins;sh.outTangents=outs;sh.closed=closed;return sh;}
    var wrig=null;
    if(WT.effect_samples.length){wrig=source.layers.addNull(S.duration);wrig.name='wuxia_art_impact_rig';var rt=wrig.property('ADBE Transform Group');rt.property('ADBE Anchor Point').setValue([W/2,H/2]);rt.property('ADBE Position').setValue([W/2,H/2]);}
    function wimage(d,name){var f=app.project.importFile(new ImportOptions(new File(d.file)));var l=source.layers.add(f);l.name=name;l.outPoint=S.duration;var tr=l.property('ADBE Transform Group'),fit=Math.max(W/f.width,H/f.height)*100;tr.property('ADBE Anchor Point').setValue([f.width/2,f.height/2]);tr.property('ADBE Position').setValue([W/2,H/2]);tr.property('ADBE Scale').setValue([fit,fit]);var op=l.property('Opacity');op.setValueAtTime(0,0);for(var k=0;k<d.keys.length;k++)op.setValueAtTime(d.keys[k][0],d.keys[k][1]);whold(op);if(wrig)l.parent=wrig;return l;}
    semanticLayers.original.enabled=false;
    var authoredDepth=semanticLayers.parallax_background;
    if(authoredDepth){semanticLayers.original.enabled=true;if(wrig){semanticLayers.parallax_background.parent=wrig;semanticLayers.parallax_character.parent=wrig;semanticLayers.parallax_foreground.parent=wrig;}}
    for(var wi=0;wi<WT.states.length;wi++){var ws=WT.states[wi];if(!authoredDepth)wimage(ws,'wuxia_state_'+wi);for(var wp=0;wp<ws.patches.length;wp++)wimage(ws.patches[wp],ws.patches[wp].layer_name||'wuxia_ambient_'+wi+'_'+wp);}
    if(wrig){
      var tr=wrig.property('ADBE Transform Group'),pos=tr.property('ADBE Position'),sca=tr.property('ADBE Scale');
      for(var ei=0;ei<WT.effect_samples.length;ei++){
        var ef=WT.effect_samples[ei];pos.setValueAtTime(ef.at,[W/2+ef.dx*W/1920,H/2+ef.dy*H/1080]);sca.setValueAtTime(ef.at,[ef.scale*100,ef.scale*100]);
        for(var oi=0;oi<ef.overlays.length;oi++){
          var q=ef.overlays[oi],l=source.layers.addShape();l.name='wuxia_impact_vector_'+ei+'_'+oi;l.inPoint=ef.at;l.outPoint=Math.min(S.duration,ef.at+1/S.fps);l.property('Position').setValue([0,0]);
          var c=l.property('Contents').addProperty('ADBE Vector Group').property('Contents');
          if(q.kind==='ellipse'){var el=c.addProperty('ADBE Vector Shape - Ellipse');el.property('ADBE Vector Ellipse Size').setValue([q.rx*2*W/1920,q.ry*2*H/1080]);el.property('ADBE Vector Ellipse Position').setValue([q.cx*W/1920,q.cy*H/1080]);}
          else{var vertices=[];for(var pi=0;pi<q.points.length;pi++)vertices.push([q.points[pi][0]*W/1920,q.points[pi][1]*H/1080]);var sh=wshape(vertices,q.kind==='polygon');c.addProperty('ADBE Vector Shape - Group').property('Path').setValue(sh);}
          var rgb=[parseInt(q.color.substr(1,2),16)/255,parseInt(q.color.substr(3,2),16)/255,parseInt(q.color.substr(5,2),16)/255];
          if(q.kind==='line'||q.stroke){var st=c.addProperty('ADBE Vector Graphic - Stroke');st.property('Color').setValue(rgb);st.property('Stroke Width').setValue((q.width||q.stroke)*W/1920);}else c.addProperty('ADBE Vector Graphic - Fill').property('Color').setValue(rgb);
          l.property('Opacity').setValue(q.opacity*100);l.parent=wrig;
        }
      }whold(pos);whold(sca);
    }
'''
 graphic_js=r'''
    function wpose(l,g,center){var tr=l.property('ADBE Transform Group');tr.property('ADBE Anchor Point').setValue(center);tr.property('ADBE Position').setValue(center);var op=tr.property('ADBE Opacity'),sc=tr.property('ADBE Scale'),rot=tr.property('ADBE Rotate Z');for(var k=0;k<g.keys.length;k++){var a=g.keys[k];op.setValueAtTime(a[0],a[1]);sc.setValueAtTime(a[0],[a[2],a[2]]);rot.setValueAtTime(a[0],a[3]);}whold(op);whold(sc);whold(rot);}
    for(var gi=0;gi<WT.graphics.length;gi++){
      var g=WT.graphics[gi],speech=g.kind==='speech_bubble',c=[g.layout.center[0]*1920,g.layout.center[1]*1080],s=g.style||{};
      if(speech){var bubble=comp.layers.addShape();bubble.name='authored_bubble_'+gi;bubble.property('Position').setValue([0,0]);var group=bubble.property('Contents').addProperty('ADBE Vector Group').property('Contents'),shape=wshape(g.points,true);group.addProperty('ADBE Vector Shape - Group').property('Path').setValue(shape);group.addProperty('ADBE Vector Graphic - Fill').property('Color').setValue([1,.996,.969]);var stroke=group.addProperty('ADBE Vector Graphic - Stroke');stroke.property('Color').setValue([.082,.106,.133]);stroke.property('Stroke Width').setValue(3);if(g.bubble_style==='whisper'){var dash=stroke.property('ADBE Vector Stroke Dashes');dash.addProperty('ADBE Vector Stroke Dash 1').setValue(12);dash.addProperty('ADBE Vector Stroke Gap 1').setValue(8);}wpose(bubble,g,c);}
      var text=comp.layers.addText(g.lines.join('\r'));text.name='authored_'+g.kind+'_'+gi;var prop=text.property('Source Text'),doc=prop.value;doc.font=s.font||'NotoSansKR-Bold';doc.fontSize=g.font_size;doc.applyFill=true;doc.fillColor=s.fill||(speech?[.082,.106,.133]:[1,.949,.792]);doc.applyStroke=!speech;doc.strokeColor=s.stroke||[.082,.125,.165];doc.strokeWidth=s.stroke_width||2;doc.strokeOverFill=false;doc.justification=ParagraphJustification.CENTER_JUSTIFY;doc.autoLeading=false;doc.leading=g.font_size*1.16;prop.setValue(doc);var r=text.sourceRectAtTime(0,false);text.property('Anchor Point').setValue([r.left+r.width/2,r.top+r.height/2]);text.property('Position').setValue(c);
      var tr=text.property('ADBE Transform Group'),op=tr.property('ADBE Opacity'),sc=tr.property('ADBE Scale'),rot=tr.property('ADBE Rotate Z');for(var ki=0;ki<g.keys.length;ki++){var a=g.keys[ki];op.setValueAtTime(a[0],a[1]);sc.setValueAtTime(a[0],[a[2],a[2]]);rot.setValueAtTime(a[0],a[3]);}whold(op);whold(sc);whold(rot);
    }
'''
 from wuxia_transition import jsx as transition_jsx
 from wuxia_motion import jsx as motion_jsx
 from wuxia_cinematic_runtime import jsx as cinematic_jsx
 from wuxia_state_clip import jsx as state_clip_jsx
 source_js+=state_clip_jsx(timeline)
 return source_js,graphic_js+motion_jsx(timeline)+cinematic_jsx(timeline)+transition_jsx(timeline)

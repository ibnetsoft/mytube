"""Script-selected bubble presets; final pixels determine safe, voice-bound placement."""
import copy
import math

CONTRACT = 'speech_bubble_presets/v1'
PRESETS = ('dialogue','rounded','shout','whisper','thought','reaction','narration','electronic')
TASK = '''For every confirmed dialogue span return speech_bubble_plan:{contract:'speech_bubble_presets/v1',cues:[{text,speaker,style,reason}]}. Copy exact dialogue text and speaker. Select style by meaning and delivery, never punctuation alone: dialogue=ordinary oval, rounded=gentle rounded box, shout=raised voice jagged, whisper=quiet dashed oval, thought=cloud inner monologue, reaction=short surprised burst, narration=rectangular caption, electronic=chamfered communication. Confirmed spoken lines cannot use thought/narration. Do not invent thoughts or narration captions. One cue per confirmed span; empty cues for no confirmed dialogue. All placement and timing are provisional until actual footage and finalized recorded subtitles are inspected. Preserve original baked bubbles; do not duplicate them. Offscreen/uncertain speaker or no safe space requires repair, never an arbitrary tail.'''

def validate_script(raw, scene):
    spans=[s for s in scene.get('dialogue_spans',[]) if s['status']=='confirmed']
    value=raw.get('speech_bubble_plan')
    if value is None and not spans:return None
    if not isinstance(value,dict) or value.get('contract')!=CONTRACT or not isinstance(value.get('cues'),list):raise ValueError('Missing script bubble preset decisions')
    cues=value['cues']
    if len(cues)!=len(spans):raise ValueError('Bubble decisions must cover each confirmed dialogue span')
    result=[]
    for cue,span in zip(cues,spans):
        if cue.get('text')!=span['text'] or cue.get('speaker')!=span['speaker'] or cue.get('style') not in PRESETS or cue['style'] in ('thought','narration') or not str(cue.get('reason') or '').strip():raise ValueError('Bubble decision changed dialogue/speaker or has unsupported delivery')
        result.append({k:cue[k] for k in ('text','speaker','style','reason')})
    return {'contract':CONTRACT,'cues':result}

def bind(spec, rows, start, end):
    """Bind exact recorded subtitle text; ambiguous/changed wording stops execution."""
    result=copy.deepcopy(spec);text=''.join(str(r.get('text') or '') for r in rows)
    cursor=0
    for cue in result['cues']:
        quote=cue['text'];at=text.find(quote,cursor)
        if at<0:raise ValueError('Bubble dialogue differs from finalized recorded subtitles')
        offset=0;selected=[]
        for row in rows:
            left=offset;offset+=len(str(row.get('text') or ''))
            if left<at+len(quote) and offset>at:selected.append(row)
        if not selected or any(r.get('dialogue_kind')!='dialogue' for r in selected):raise ValueError('Bubble overlaps unconfirmed/non-dialogue recording')
        for row in selected:
            manual=row.get('editor_speaker') or {}
            speaker=(manual.get('name') if manual.get('text')==row.get('text') else None) or row.get('dialogue_speaker') or (row.get('speaker') or {}).get('name')
            if str(speaker or '').strip()!=cue['speaker']:raise ValueError('Bubble speaker differs from finalized recorded speaker')
        a=max(0,float(selected[0]['start'])-start);b=min(end-start,float(selected[-1]['end'])-start)
        if b-a<.3:raise ValueError('Recorded bubble interval too short')
        cue.update(start_seconds=a,end_seconds=b);cursor=at+len(quote)
    return result

def _nums(values,count):
    return isinstance(values,list) and len(values)==count and all(type(v) in (int,float) and math.isfinite(v) and 0<=v<=1 for v in values)

def validate_layout(response,spec,aspect=16/9):
    if response.get('status')!='ready' or not str(response.get('evidence') or '').strip():raise ValueError('Bubble source layout needs repair')
    items=response.get('bubbles')
    if not isinstance(items,list) or len(items)!=len(spec['cues']):raise ValueError('Bubble layout lost dialogue')
    result=[]
    for item,cue in zip(items,spec['cues']):
        if any(item.get(k)!=cue[k] for k in ('text','speaker','style','start_seconds','end_seconds')):raise ValueError('Bubble layout changed frozen dialogue')
        box=item.get('box');target=item.get('speaker_anchor');protected=item.get('protected_boxes')
        if not _nums(box,4) or not _nums(target,2) or not isinstance(protected,list) or not protected or not all(_nums(p,4) and p[0]<p[2] and p[1]<p[3] for p in protected):raise ValueError('Bubble requires observed face/object protection and speaker anchor')
        x,y,r,b=box
        if not .04<=x<r<=.96 or not .04<=y<b<=.78 or r-x<.12 or b-y<.07:raise ValueError('Bubble outside safe area')
        # Include outline margin; reject overlap, not just the box center.
        if any(x-.015<p[2] and r+.015>p[0] and y-.015<p[3] and b+.015>p[1] for p in protected):raise ValueError('Bubble obscures protected face/object')
        if x<=target[0]<=r and y<=target[1]<=b:raise ValueError('Speaker anchor cannot lie inside bubble')
        if not str(item.get('speaker_evidence') or '').strip():raise ValueError('Speaker identity evidence missing')
        # First boundary intersection from the center toward the observed speaker.
        cx=(x+r)/2;cy=(y+b)/2;dx=target[0]-cx;dy=target[1]-cy
        t=min((r-x)/2/abs(dx) if dx else float('inf'),(b-y)/2/abs(dy) if dy else float('inf'))
        root=[cx+dx*t,cy+dy*t]
        if cue['style'] not in ('thought','narration'):
            # Conservative ellipse boundary length in units of output height.
            length=math.hypot(dx*aspect,dy)
            radius=1/math.sqrt((dx/((r-x)/2))**2+(dy/((b-y)/2))**2)
            if length*(1-radius)>.09*min(1,aspect):raise ValueError('Bubble tail too long; move body beside the speaker, maximum 9% of short canvas edge')
        # The tail corridor must not cross another face or an important object.
        for p in protected:
            if p[0]<=target[0]<=p[2] and p[1]<=target[1]<=p[3]:continue
            for n in range(21):
                q=[root[j]+(target[j]-root[j])*n/20 for j in (0,1)]
                if p[0]-.015<q[0]<p[2]+.015 and p[1]-.015<q[1]<p[3]+.015:raise ValueError('Bubble tail crosses important content')
        result.append({**cue,'box':box,'speaker_anchor':target,'tail_root':root,'protected_boxes':protected,'speaker_evidence':item['speaker_evidence'],**({k:item[k] for k in ('speaker_face_box','speaker_mouth_box') if k in item})})
    for i,c in enumerate(result):
        for d in result[:i]:
            if max(c['start_seconds'],d['start_seconds'])<min(c['end_seconds'],d['end_seconds']):
                a,b=c['box'],d['box']
                if a[0]<b[2] and a[2]>b[0] and a[1]<b[3] and a[3]>b[1]:raise ValueError('Simultaneous bubbles overlap')
    return {'contract':CONTRACT,'bubbles':result,'evidence':response['evidence']}

LAYOUT_TASK = '''Inspect attached ACTUAL rendered footage at each cue start/middle/end. Return {status:'ready'|'needs_repair',evidence:string,bubbles:[{text,speaker,style,start_seconds,end_seconds,box:[left,top,right,bottom],speaker_anchor:[x,y],protected_boxes:[[left,top,right,bottom]],speaker_evidence:string,speaker_face_box:[left,top,right,bottom],speaker_mouth_box:[left,top,right,bottom]}]}. Copy frozen cue fields exactly. Wrap text with no wording changes in AE. Choose negative space and protect ALL faces, essential props, existing text and focal objects across the ENTIRE interval. Coordinates normalized in final output canvas. Anchor tail to visible named speaker cheek boundary (not inside eyes/mouth). Never guess speaker identity, duplicate baked source bubbles or cover faces/objects/subtitles. Union protected regions over all supplied frames. Place the body BESIDE the speaker cheek at a similar height, not high above the head. Tail length may not exceed 9% of the short canvas edge. Also return speaker_face_box and speaker_mouth_box, tightly observed in the FIRST attached frame for that cue; these seed independent per-frame tracking, never guessed coordinates. Body/text/tail will translate together with the tracked cheek. Protect enough negative space for that full movement; if impossible return needs_repair. Do not omit a cue to force approval.'''

def track_layout(video,layout,directory,fps):
    """Measure every displayed frame; move the complete vector bubble with the cheek."""
    from pathlib import Path
    import cv2
    import numpy as np
    from ae_video_tracking import track_video
    result=copy.deepcopy(layout);directory=Path(directory);directory.mkdir(parents=True,exist_ok=True)
    cap=cv2.VideoCapture(str(video));width=cap.get(cv2.CAP_PROP_FRAME_WIDTH);height=cap.get(cv2.CAP_PROP_FRAME_HEIGHT)
    try:
        if width<=0 or height<=0 or abs(cap.get(cv2.CAP_PROP_FPS)-fps)>.01:raise ValueError('Bubble tracking frame rate/canvas differs from final scene')
        for i,cue in enumerate(result['bubbles']):
            face=cue.get('speaker_face_box');mouth=cue.get('speaker_mouth_box')
            if not _nums(face,4) or not _nums(mouth,4) or not face[0]<mouth[0]<mouth[2]<face[2] or not face[1]<mouth[1]<mouth[3]<face[3]:raise ValueError('Bubble tracking requires an observed face and mouth exclusion box')
            seed=math.floor(cue['start_seconds']*fps);cap.set(cv2.CAP_PROP_POS_FRAMES,seed);ok,frame=cap.read()
            if not ok:raise ValueError('Cannot decode bubble tracking seed')
            work=directory/str(i);work.mkdir(exist_ok=True);reference=work/'seed.png';reference.write_bytes(cv2.imencode('.png',frame)[1].tobytes())
            stop=math.ceil(cue['end_seconds']*fps)/fps
            _,speakers,report=track_video(video,reference,[{'speaker':cue['speaker'],'face_box':face,'mouth_box':mouth}],work,stop,seed/fps)
            speaker=speakers[0];measured=speaker['tracking']
            if measured[-1]['at_seconds']+1/fps<cue['end_seconds']-.0001:raise ValueError('Bubble tracking does not cover the entire recorded dialogue')
            origin=[(speaker['mouth_box'][0]+speaker['mouth_box'][2])*width/2,(speaker['mouth_box'][1]+speaker['mouth_box'][3])*height/2]
            anchor=[cue['speaker_anchor'][0]*width,cue['speaker_anchor'][1]*height];keys=[]
            for sample in measured:
                angle=math.radians(sample['rotation']);scale=sample['scale']/100;vx=anchor[0]-origin[0];vy=anchor[1]-origin[1]
                target=[origin[0]+sample['offset'][0]+scale*(vx*math.cos(angle)-vy*math.sin(angle)),origin[1]+sample['offset'][1]+scale*(vx*math.sin(angle)+vy*math.cos(angle))]
                delta=[(target[0]-anchor[0])/width,(target[1]-anchor[1])/height]
                moved={**cue,'box':[v+delta[j%2] for j,v in enumerate(cue['box'])],'speaker_anchor':[cue['speaker_anchor'][j]+delta[j] for j in (0,1)]}
                validate_layout({'status':'ready','evidence':layout['evidence'],'bubbles':[moved]},{'cues':[cue]},width/height)
                keys.append({'at_seconds':sample['at_seconds'],'offset':delta})
            cue.update(tracking=keys,tracking_proof={'method':'forward_backward_optical_flow_per_frame','video_sha256':report['video_sha256'],'fps':fps,'frames_checked':report['frames_checked'],'reference_time':seed/fps})
        # Simultaneous moving bubbles must remain disjoint at every measured time.
        def at(c,t):
            rows=c['tracking'];a=max((r for r in rows if r['at_seconds']<=t),key=lambda r:r['at_seconds'],default=rows[0]);b=min((r for r in rows if r['at_seconds']>=t),key=lambda r:r['at_seconds'],default=rows[-1]);span=b['at_seconds']-a['at_seconds'];f=(t-a['at_seconds'])/span if span else 0
            d=[a['offset'][j]+(b['offset'][j]-a['offset'][j])*f for j in (0,1)];return [v+d[j%2] for j,v in enumerate(c['box'])]
        for i,c in enumerate(result['bubbles']):
            for d in result['bubbles'][:i]:
                lo=max(c['start_seconds'],d['start_seconds']);hi=min(c['end_seconds'],d['end_seconds'])
                for t in sorted({r['at_seconds'] for b in (c,d) for r in b['tracking'] if lo<=r['at_seconds']<hi}):
                    a,b=at(c,t),at(d,t)
                    if a[0]<b[2] and a[2]>b[0] and a[1]<b[3] and a[3]>b[1]:raise ValueError('Moving speech bubbles overlap')
        result['render_version']=2
        return result
    finally:cap.release()

def _same_timed_line(cue, edit):
    return (cue.get('text', '').strip() == edit['text'].strip() and cue.get('speaker') == edit['speaker']
            and max(cue['start_seconds'], edit['recorded_start']) < min(cue['end_seconds'], edit['recorded_end']))


def replace_editor_bubbles(scene, snapshot):
    """Keep the user's geometry and exact recording bounds from the editor."""
    saved = snapshot.get('editor_bubbles')
    timed = scene.get('_editor_timed_bubbles') or []
    if not saved and not timed:
        return []
    if saved is not None and (saved.get('version') != 1 or not isinstance(saved.get('bubbles'), list)):
        raise ValueError('저장된 말풍선 프리셋 버전을 확인해 주세요.')
    manual = [cue for cue in (saved or {}).get('bubbles', []) if not any(_same_timed_line(cue, e) for e in timed)]
    timeline = scene.get('wuxia_timeline') or {}
    plain = lambda value: ''.join(str(value or '').split())
    for sample in timeline.get('samples', []):
        edits = [plain(cue['text']) for cue in manual if cue['start_seconds'] <= sample['at'] < cue['end_seconds']]
        edits.extend(plain(cue['text']) for cue in timed if cue['recorded_start'] <= sample['at'] < cue['recorded_end'])
        if not edits:
            continue
        def keep(pose):
            graphic = (timeline.get('graphics') or {}).get(pose['id']) or {}
            return graphic.get('kind') != 'speech_bubble' or plain(graphic.get('text')) not in edits
        sample['graphics'] = [pose for pose in sample['graphics'] if keep(pose)]
    return manual


def apply(runner,snapshot,scene,visual,directory,fresh,manual=None,typography=None):
    spec=scene.get('speech_bubble_plan') or {'contract':CONTRACT,'cues':[]}
    manual = manual or []
    timed = scene.get('_editor_timed_bubbles') or []
    if not spec.get('cues') and not manual and not typography and not timed:return visual
    from pathlib import Path
    from ae_media_utils import ffmpeg,run
    from ae_scene_production import _render_native, _video_info
    from ae_flat_scene import prepare
    from moviepy import VideoFileClip
    from PIL import Image
    work=directory/'speech-bubbles';work.mkdir(exist_ok=True)
    duration=_video_info(visual)['duration']
    if abs(duration-(scene['end']-scene['start']))>1/snapshot['motion']['fps']+.001:
        raise ValueError('말풍선을 넣을 컷의 프레임 시계가 확정 시간과 다릅니다.')
    render_end=scene['start']+duration
    rows=[r for r in snapshot['subtitles'] if int(r.get('scene_number') or 0)==scene['number']]
    frozen=bind(spec,rows,scene['start'],render_end)
    def was_replaced(cue):
        return any(max(cue['start_seconds'], editor['start_seconds']) < min(cue['end_seconds'], editor['end_seconds'])
                   and (cue['speaker'] == editor['speaker'] or editor['text'].strip() in cue['text'])
                   for editor in manual)
    frozen['cues'] = [cue for cue in frozen['cues'] if not was_replaced(cue)]
    if timed:
        frozen['cues'] = [cue for cue in frozen['cues'] if not any(_same_timed_line(cue, e) for e in timed)]
        frozen['cues'].extend({k: edit[k] for k in ('text','speaker','style','start_seconds','end_seconds')}
                              for edit in timed)
        frozen['cues'].sort(key=lambda cue: cue['start_seconds'])
    layout = {'contract':CONTRACT,'bubbles':[],'render_version':2}
    if frozen['cues']:
        paths=[]
        with VideoFileClip(str(visual),audio=False) as clip:
            for i,c in enumerate(frozen['cues']):
                for n,t in enumerate((math.floor(c['start_seconds']*snapshot['motion']['fps'])/snapshot['motion']['fps'],(c['start_seconds']+c['end_seconds'])/2,c['end_seconds']-1/snapshot['motion']['fps'])):
                    p=work/f'cue-{i}-{n}.png';Image.fromarray(clip.get_frame(max(0,min(t,clip.duration-1/clip.fps)))).save(p);paths.append(str(p.resolve()))
        feedback=None
        for attempt in range(3):
            fresh()
            response=runner._stage('bubble-'+str(scene['number'])+'-'+Path(directory).name,f'bubble_layout_{attempt}',{'_local_image_paths':paths,'scene':scene['text'],'frame_order':'For each frozen cue: first frame at floor(start*fps), middle, last displayed frame; final output coordinates','frozen_bubbles':frozen,'feedback':feedback},LAYOUT_TASK)
            try:
                layout=validate_layout(response,frozen,16/9 if snapshot['motion']['aspect']=='16:9' else 9/16)
                layout=track_layout(visual,layout,work/f'tracking-{attempt}',snapshot['motion']['fps'])
                break
            except ValueError as error:
                feedback=str(error)
                if attempt==2:raise
    layout['bubbles'].extend({**cue,'end_seconds':min(duration,cue['end_seconds'])} for cue in manual)
    identity={'fit':'contain','keys':[{'t':t,'x':.5,'y':.5,'scale':1,'rotation':0,'opacity':100} for t in (0,1)],'effects':[]}
    prepared=prepare(visual,{**scene,'end':render_end,'source_kind':'video'},snapshot['motion'],identity)
    if layout['bubbles']:
        prepared['plan']['speech_bubbles']=layout
    if typography:
        prepared['plan']['editor_typography']=typography
    if snapshot.get('ae_playbook'):
        prepared['plan']['ae_playbook']=snapshot['ae_playbook']
    fresh()
    native=_render_native(prepared,work,duration)
    output=work/'bubbles.mp4'
    run([ffmpeg(),'-v','error','-y','-i',str(native),'-an','-frames:v',str(round(duration*snapshot['motion']['fps'])),'-r',str(snapshot['motion']['fps']),'-c:v','libx264','-pix_fmt','yuv420p',str(output)])
    scene['_bubble_layout']=layout
    return output

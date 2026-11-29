"""Editable, source-reviewed SFX lettering for Pacheon episode 2."""
from __future__ import annotations
import hashlib,json,math
from pathlib import Path
CONTRACT='script_ae_typography/v1'
# SHA of actual still/video execution source, text, contact seconds, requested
# readable seconds, safe normalized box reviewed over the actual exposure.
REVIEWED={
 2:('f00736dec4197a15337b1bfc65a6f82225f4d38da4f0338e10a74a0034ab6ce5','쿠르릉',0,1.2,(.03,.04,.25,.20)),
 84:('1f19433383de8d01b3945247f693c39ec26855f12ab5cde1c345c8f91f744ae2','탁!',0,.8,(.03,.68,.20,.84)),
 106:('22b70d57e7cc68101be0017ee7bb43ea8dd7aa344558d530fa0b4c7f91f6dcb9','퍽!',2.0,.7,(.78,.06,.96,.21)),
 119:('ac9afac377832ab062949c9b4e60c3e05e5173518a6b400b94fadd4f0e96f124','서걱',0,.7,(.04,.04,.25,.20)),
}
def supported(scene):
 d=(scene.get('script_worker_directions') or {}).get('ae_typography_instruction') or {};spec=REVIEWED.get(scene.get('number'))
 return bool(spec and d.get('text')==spec[1] and (d.get('style') or {}).get('font')=='BlackHanSans-Regular' and scene.get('source_kind')==('image' if scene['number']==84 else 'video'))
def prepare(scene,source):
 d=(scene.get('script_worker_directions') or {}).get('ae_typography_instruction') or {}
 if supported(scene):
  expected,text,anchor,length,box=REVIEWED[scene['number']]
 elif d.get('source_sha256') and d.get('anchor',{}).get('resolved') is True and d.get('layout',{}).get('proposal_only') is False:
  expected,text=d['source_sha256'],str(d.get('text') or '').strip()
  anchor=d['anchor'].get('seconds');length=d.get('duration_seconds');layout=d['layout']
  x,y,w,h=(layout.get(k) for k in ('x','y','width','height'))
  if not text or len(text)>80 or '\n' in text or any(type(v) not in (float,int) or not math.isfinite(v) for v in (x,y,w,h,anchor,length)) or min(x,y,anchor)<0 or w<=0 or h<=0 or max(x+w,y+h)>1 or length<=0:
   raise ValueError('효과 글자의 문구, 크기 또는 표시 구간을 확인해 주세요.')
  box=(x,y,x+w,y+h)
 else:return None
 source_sha=hashlib.sha256(Path(source).read_bytes()).hexdigest()
 if source_sha!=expected:raise ValueError('효과 글자 검수 영상·원화가 변경됐습니다.')
 duration=float(scene['end'])-float(scene['start'])
 if not math.isfinite(duration) or anchor+length>duration+1e-6:
  return {'contract':CONTRACT,'source_sha256':source_sha,'scene_number':scene['number'],'skipped':True,'reason':'컷 길이가 짧아 원래 지침에 따라 효과 글자를 생략했습니다.'}
 style=d.get('style') or {}
 if style.get('font')!='BlackHanSans-Regular':raise ValueError('효과 글자의 설치 가능한 글꼴을 확인해 주세요.')
 def rgb(s):
  s=str(s).lstrip('#')
  if len(s)!=6:raise ValueError('Invalid typography color')
  return [int(s[i:i+2],16)/255 for i in (0,2,4)]
 values={name:float(style.get(name,default)) for name,default in [('size_at_1920x1080',130),('stroke_width',5),('rotation',0),('scale_peak',1.1)]}
 bounds={'size_at_1920x1080':(12,240),'stroke_width':(0,16),'rotation':(-22,22),'scale_peak':(1,1.4)}
 if any(not bounds[key][0]<=value<=bounds[key][1] for key,value in values.items()):raise ValueError('효과 글자의 크기·외곽선·회전 범위를 확인해 주세요.')
 return {'contract':CONTRACT,'source_sha256':source_sha,'scene_number':scene['number'],'text':text,'anchor':anchor,'length':length,'box':box,'fill':rgb(style.get('fill','#FFFFFF')),'stroke':rgb(style.get('stroke','#202020')),'font':'BlackHanSans-Regular','font_size':values['size_at_1920x1080'],'stroke_width':values['stroke_width'],'rotation':values['rotation'],'scale_peak':values['scale_peak'],'skipped':False}
def jsx(runtime):
 if runtime.get('skipped'):return ''
 return '''
    var TY=%s, typography=source.layers.addText(TY.text);typography.name="script_ae_editable_typography";
    var doc=typography.property("ADBE Text Properties").property("ADBE Text Document").value;
    doc.font=TY.font;doc.fontSize=TY.font_size*W/1920;doc.applyFill=true;doc.fillColor=TY.fill;
    doc.applyStroke=true;doc.strokeColor=TY.stroke;doc.strokeWidth=TY.stroke_width*W/1920;doc.strokeOverFill=false;
    typography.property("ADBE Text Properties").property("ADBE Text Document").setValue(doc);
    var check=typography.property("ADBE Text Properties").property("ADBE Text Document").value;
    if(check.font!==TY.font)throw new Error("Required Black Han Sans font is unavailable");
    var box=TY.box,rect=typography.sourceRectAtTime(0,false),maxW=(box[2]-box[0])*W-8,maxH=(box[3]-box[1])*H-8;
    var angle=TY.rotation*Math.PI/180,co=Math.abs(Math.cos(angle)),si=Math.abs(Math.sin(angle));
    var fit=Math.min(1,maxW/((co*rect.width+si*rect.height)*TY.scale_peak),maxH/((si*rect.width+co*rect.height)*TY.scale_peak));
    if(fit<.45)throw new Error("Editable lettering does not fit its reviewed safe area");
    if(fit<1){doc.fontSize=doc.fontSize*fit;typography.property("ADBE Text Properties").property("ADBE Text Document").setValue(doc);rect=typography.sourceRectAtTime(0,false);}
    var tr=typography.property("ADBE Transform Group"),pos=[box[0]*W+4,box[1]*H+4+si*rect.width*TY.scale_peak],end=TY.anchor+TY.length;
    tr.property("ADBE Anchor Point").setValue([rect.left,rect.top]);tr.property("ADBE Rotate Z").setValue(TY.rotation);
    var position=tr.property("ADBE Position"),jitter=2*W/1920;
    position.setValueAtTime(TY.anchor,pos);
    position.setValueAtTime(TY.anchor+.04,[pos[0]+jitter,pos[1]]);
    position.setValueAtTime(TY.anchor+.08,[pos[0]-jitter/2,pos[1]]);
    position.setValueAtTime(TY.anchor+.12,[pos[0]+jitter/4,pos[1]]);
    position.setValueAtTime(TY.anchor+.18,pos);linear(position);
    var scale=tr.property("ADBE Scale");scale.setValueAtTime(TY.anchor,[TY.scale_peak*100,TY.scale_peak*100]);scale.setValueAtTime(Math.min(end,TY.anchor+.1),[100,100]);linear(scale);
    var opacity=tr.property("ADBE Opacity");opacity.setValueAtTime(TY.anchor,100);opacity.setValueAtTime(Math.max(TY.anchor,end-.15),100);opacity.setValueAtTime(end,0);linear(opacity);
    typography.inPoint=TY.anchor;typography.outPoint=end;
'''%json.dumps(runtime,ensure_ascii=True)

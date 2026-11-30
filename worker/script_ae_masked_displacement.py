"""Source-bound, restricted existing-art movement for reviewed AE directions."""
from __future__ import annotations
import hashlib,json
from pathlib import Path
from PIL import Image,ImageFilter
CONTRACT='script_ae_masked_displacement/v1'
REVIEWED={
 19:('a3462480f57f652e33e8532b9321ed5e57bbf8b91d757d8aeecc4a5b6c273c8d',(.72,.06,.83,.22),'leaf'),
 34:('40cd26e11f25e1b10176a06a979b601a7ebff7aa166703f82b2d823b312df1d0',(.34,.77,.48,.86),'fog'),
 48:('7aa02c9f3ca032f226958a1a6ec7d83772ad883c1aeb6222ff7851adb8569302',(.12,.72,.29,.82),'grass'),
 58:('2f5db3ab8f87ad1e457a2f72557af678b5775faf3b8454cd3159acc3bd1e020a',(.45,.26,.57,.36),'cloud'),
 101:('8fec1290410eb3ee6daeae18b0a1add9f8543dd26686e238d8142345dc4755a3',(.81,.28,.90,.41),'needles'),
 112:('3fe4ad8ae578edb43a6e70e980bd3512852f80d4c350e2a9b707e9acfc7bcbaf',(.90,.40,.95,.53),'hay'),
 79:('6c648e1f70a9af3bbeb84a201923337c54f8f000cdc862032b319ef91abd4b04',(.46,.54,.515,.75),'fire'),
 116:('12321edd8cb043468591e2c731f24f856573e3059a9482000814bdfde6a534a7',(.40,.39,.50,.75),'fire'),
 117:('9bc6da8223ace8bde846a28e2c5316d1f662231cc8f50eb15c70a94ea8c346c6',(.42,.81,.53,.91),'rope'),
}
def supported(scene):
 d=(scene.get('script_worker_directions') or {}).get('ae_instruction') or {};spec=REVIEWED.get(scene.get('number'))
 expected=(['masked_fire','masked_heat'] if spec and spec[2]=='fire' else ['masked_displacement','masked_flash'] if spec and spec[2]=='cloud' else ['masked_specular','masked_vibration'] if spec and spec[2]=='rope' else ['masked_displacement'])
 return bool(spec and scene.get('source_kind')=='image' and d.get('source_sha256')==spec[0] and [e.get('kind') for e in d.get('effects',[])]==expected)
def prepare(scene,source,directory):
 if not supported(scene):return None
 import numpy as np
 expected,box,kind=REVIEWED[scene['number']];source=Path(source)
 if hashlib.sha256(source.read_bytes()).hexdigest()!=expected:raise ValueError('AE 움직임 영역과 원화 해시가 다릅니다.')
 with Image.open(source) as im:rgb=np.asarray(im.convert('RGB'))
 h,w=rgb.shape[:2];r=rgb[:,:,0].astype('int16');g=rgb[:,:,1].astype('int16');b=rgb[:,:,2].astype('int16')
 area=np.zeros((h,w),dtype=bool);x0,y0,x1,y1=box;area[int(y0*h):int(y1*h),int(x0*w):int(x1*w)]=True
 if kind=='leaf':area &= (g>35)&(g>r*.95)&(g>b*1.05)
 elif kind=='grass':area &= (r>105)&(g>105)&(b>90)&(abs(r-g)<42)
 elif kind=='needles':area &= (r<70)&(g<80)&(b<95)&((b-r)<18)
 elif kind=='hay':area &= (r>100)&(g>75)&(r>g)&(g>b*1.1)
 elif kind=='fire':area &= (r>200)&(g>100)&(b<120)&((r-b)>90)
 elif kind=='fog':area &= (r>100)&(g>85)&(b>85)&(abs(r-g)<25)&(abs(g-b)<25)
 elif kind=='cloud':area &= (r>30)&(b>r+10)&(b<150)
 elif kind=='rope':area &= (r>80)&(g>50)&(r>g*1.15)&(g>b*1.15)
 if int(area.sum())<50:raise ValueError('검수된 AE 움직임 영역을 찾지 못했습니다.')
 alpha=Image.fromarray(area.astype('uint8')*255,'L').filter(ImageFilter.GaussianBlur(1.5))
 rgba=Image.fromarray(rgb.copy(),'RGB').convert('RGBA');rgba.putalpha(alpha)
 out=Path(directory)/'reviewed-region.png';out.parent.mkdir(parents=True,exist_ok=True);rgba.save(out)
 return {'contract':CONTRACT,'source_sha256':expected,'overlay':str(out.resolve()),'overlay_sha256':hashlib.sha256(out.read_bytes()).hexdigest(),'scene_number':scene['number'],'kind':kind,'pixel_count':int(area.sum()),**({'heat_skipped_reason':'불 위에서 인물과 겹치지 않는 안전한 영역을 확정하지 못해 열기 왜곡은 생략했습니다.'} if kind=='fire' else {}),**({'omitted_effect_reason':'원화에서 번개 형상을 확인할 수 없어 번개 점등은 생략했습니다.'} if kind=='cloud' else {})}
def prepare_editor_flame(source,directory,spec,duration,fps,canvas_size=None):
 import math
 import numpy as np
 from PIL import ImageOps
 box=spec.get('box') if isinstance(spec,dict) else None
 if not isinstance(box,list) or len(box)!=4 or not all(type(v) in (int,float) and 0<=v<=1 for v in box):
  raise ValueError('원화에서 작은 불꽃의 범위를 찾지 못했습니다.')
 x0,y0,x1,y1=box
 start,end,strength=(spec.get(k) for k in ('start_seconds','end_seconds','intensity'))
 if not 0<x1-x0<=.25 or not 0<y1-y0<=.35 or not all(type(v) in (int,float) and math.isfinite(v) for v in (start,end,strength)):
  raise ValueError('불꽃만 포함한 좁은 영역과 적용 시간을 적어 주세요.')
 minimum_intervals=2 if spec.get('timed_editor') is True else 3
 if not 0<=start<end<=duration+1e-7 or (end-start)*fps<minimum_intervals-1e-7 or not .05<=strength<=1:
  raise ValueError('불꽃 효과 시간이 확정 컷 길이와 맞지 않습니다.')
 with Image.open(source) as raw:
  image=ImageOps.cover(raw.convert('RGB'), canvas_size) if canvas_size else raw.convert('RGB')
  if canvas_size and image.size!=canvas_size:
   x,y=(image.width-canvas_size[0])//2,(image.height-canvas_size[1])//2
   image=image.crop((x,y,x+canvas_size[0],y+canvas_size[1]))
 w,h=image.size
 rgb=np.asarray(image);r,g,b=(rgb[:,:,i].astype('int16') for i in range(3))
 glow=(r>180)&(g>105)&(r>b+48)&(g>b+20)
 area=np.zeros((h,w),dtype=bool);area[int(y0*h):int(y1*h),int(x0*w):int(x1*w)]=True;area &= glow
 if area.sum()<20:
  raise ValueError('지정한 영역에서 실제 횃불 불꽃을 찾지 못했습니다.')
 rgba=image.convert('RGBA')
 rgba.putalpha(Image.fromarray(area.astype('uint8')*255,'L').filter(ImageFilter.GaussianBlur(.7)))
 directory.mkdir(parents=True,exist_ok=True)
 out=directory/'editor-flame.png';rgba.save(out)
 return {'contract':CONTRACT,'kind':'editor_fire','overlay':str(out.resolve()),
         'source_sha256':hashlib.sha256(Path(source).read_bytes()).hexdigest(),
         'overlay_sha256':hashlib.sha256(out.read_bytes()).hexdigest(),
         **({'start_frame':round(start*fps),'end_frame':round(end*fps)} if spec.get('timed_editor') else {}),
         'start':start/duration,'end':min(1,end/duration),'strength':strength}
def jsx(runtime):
 if hashlib.sha256(Path(runtime['overlay']).read_bytes()).hexdigest()!=runtime['overlay_sha256']:raise ValueError('검수된 AE 움직임 마스크가 변경됐습니다.')
 return '''
    var MOV=%s, movFile=new File(MOV.overlay);if(!movFile.exists)throw new Error("Missing reviewed motion mask");
    var movFootage=app.project.importFile(new ImportOptions(movFile));
    if(movFootage.width!==W||movFootage.height!==H)throw new Error("Motion mask canvas changed");
    var movLayer=source.layers.add(movFootage);movLayer.name="script_ae_reviewed_displacement";movLayer.outPoint=S.duration;
    if(MOV.editor_window){
      movLayer.inPoint=MOV.editor_window.start_frame/S.fps;
      movLayer.outPoint=MOV.editor_window.end_frame/S.fps;
    }
    if(semanticLayers.parallax_foreground){
      var planePosition=semanticLayers.parallax_foreground.property("ADBE Transform Group").property("ADBE Position");
      var overlayPosition=movLayer.property("ADBE Transform Group").property("ADBE Position");
      for(var pk=1;pk<=planePosition.numKeys;pk++)overlayPosition.setValueAtTime(planePosition.keyTime(pk),planePosition.keyValue(pk));
      linear(overlayPosition);
    }
    if(MOV.kind==="editor_fire"){
      movLayer.blendingMode=BlendingMode.SCREEN;
      if(MOV.start_frame!==undefined){MOV.start=MOV.start_frame/(S.duration*S.fps);MOV.end=MOV.end_frame/(S.duration*S.fps);}
      var glowOpacity=movLayer.property("ADBE Transform Group").property("ADBE Opacity"),span=MOV.end-MOV.start;
      for(var i=0;i<=8;i++)key(glowOpacity,MOV.start+span*i/8,(i===0||i===8)?0:(i%%2?24:9)*MOV.strength);
      linear(glowOpacity);
    }
    if(MOV.kind==="fire"){
      movLayer.blendingMode=BlendingMode.SCREEN;
      var fireOpacity=movLayer.property("ADBE Transform Group").property("ADBE Opacity");
      for(var ft=0;ft<S.duration;ft+=.3)fireOpacity.setValueAtTime(ft,(Math.round(ft/.3)%%2)?10:3);
      fireOpacity.setValueAtTime(S.duration,3);linear(fireOpacity);
    }
    var effect=sceneFx(movLayer,"ADBE Turbulent Displace");
    var amount=effect.property("ADBE Turbulent Displace-0002");
    if(MOV.kind==="rope"){
      amount.setValueAtTime(0,0);amount.setValueAtTime(Math.min(.08,S.duration),1);amount.setValueAtTime(Math.min(.25,S.duration),0);linear(amount);
    }else amount.setValue(MOV.kind==="editor_fire"?1.5+3*MOV.strength:2);
    effect.property("ADBE Turbulent Displace-0003").setValue(35);
    key(effect.property("ADBE Turbulent Displace-0006"),0,0);key(effect.property("ADBE Turbulent Displace-0006"),1,180);
    linear(effect.property("ADBE Turbulent Displace-0006"));
'''%json.dumps(runtime,ensure_ascii=True)

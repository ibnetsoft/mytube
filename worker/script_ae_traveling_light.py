"""Source-bound travelling highlights for reviewed script-worker AE directions."""
from __future__ import annotations
import hashlib,json,math
from pathlib import Path
from PIL import Image,ImageDraw
CONTRACT='script_ae_traveling_light/v1'
REVIEWED={
 36:('d92c95598928a62392b435ef166891d35cf92fdb2138e1011e1bc099a7edc118','masked_energy',[(.32,.60),(.46,.60),(.46,.67),(.32,.67)],'x'),
 69:('f1b089eb4d0eaab9b516655674ced62548550b8f8f96e9d9d218b1779568e654','masked_luminance_flow',[(.465,.43),(.535,.43),(.535,.88),(.465,.88)],'y'),
 108:('6f263d3c2cd92fc298212e821d7b373bf9272dcb235a2e9ddb1c54ad807557fa','masked_specular',[(.426,.553),(.591,.702),(.583,.736),(.410,.594)],'x'),
 109:('9fe7163a739648aada62594afdd8f34494dd22a75790fa5500e228a65b7c5717','masked_specular',[(.412,.715),(.965,.567),(.955,.595),(.412,.782)],'x'),
 117:('9bc6da8223ace8bde846a28e2c5316d1f662231cc8f50eb15c70a94ea8c346c6','masked_specular',[(.39,.714),(.60,.725),(.60,.785),(.39,.775)],'x'),
}
def supported(scene):
 d=(scene.get('script_worker_directions') or {}).get('ae_instruction') or {};spec=REVIEWED.get(scene.get('number'))
 expected=['masked_specular','masked_vibration'] if scene.get('number')==117 else [spec[1]] if spec else []
 return bool(spec and scene.get('source_kind')=='image' and d.get('source_sha256')==spec[0] and [e.get('kind') for e in d.get('effects',[])]==expected)
def prepare(scene,source,directory):
 if not supported(scene):return None
 import numpy as np
 expected,kind,polygon,axis=REVIEWED[scene['number']];source=Path(source)
 if hashlib.sha256(source.read_bytes()).hexdigest()!=expected:raise ValueError('AE 빛 흐름과 원화 해시가 다릅니다.')
 with Image.open(source) as im:rgb=np.asarray(im.convert('RGB'))
 h,w=rgb.shape[:2];r=rgb[:,:,0].astype('int16');g=rgb[:,:,1].astype('int16');b=rgb[:,:,2].astype('int16')
 poly=Image.new('L',(w,h));ImageDraw.Draw(poly).polygon([(round(x*w),round(y*h)) for x,y in polygon],fill=255)
 mask=np.asarray(poly)>0
 if kind in ('masked_luminance_flow','masked_energy'):mask &= (g>190)&((g-r)>90)&((g-b)>50)
 elif scene['number']==117:mask &= (r>110)&(g>90)&(b>65)&(np.abs(r-g)<75)
 else:mask &= (r>60)&(g>60)&(b>60)&(np.abs(r-g)<38)&(np.abs(g-b)<48)
 coords=[p[1] if axis=='y' else p[0] for p in polygon];lo,hi=min(coords),max(coords);length=h if axis=='y' else w
 outdir=Path(directory);outdir.mkdir(parents=True,exist_ok=True);overlays=[]
 for i in range(6):
  a=round((lo+(hi-lo)*i/6)*length);bnd=round((lo+(hi-lo)*(i+1)/6)*length)
  band=np.zeros((h,w),dtype=bool)
  if axis=='y':band[a:bnd,:]=True
  else:band[:,a:bnd]=True
  picked=mask&band
  rgba=np.empty((h,w,4),dtype='uint8');rgba[:,:,:3]=rgb;rgba[:,:,3]=picked.astype('uint8')*255
  out=outdir/f'travel-{i}.png';Image.fromarray(rgba,'RGBA').save(out)
  overlays.append({'path':str(out.resolve()),'sha256':hashlib.sha256(out.read_bytes()).hexdigest(),'pixel_count':int(picked.sum())})
 if sum(x['pixel_count'] for x in overlays)<30:raise ValueError('검수된 AE 빛 이동 영역을 찾지 못했습니다.')
 duration=float(scene['end'])-float(scene['start'])
 if not math.isfinite(duration) or duration<=0:raise ValueError('Invalid AE scene duration')
 return {'contract':CONTRACT,'source_sha256':expected,'kind':kind,'scene_number':scene['number'],'overlays':overlays,'duration':duration}
def jsx(runtime):
 for item in runtime['overlays']:
  if hashlib.sha256(Path(item['path']).read_bytes()).hexdigest()!=item['sha256']:raise ValueError('검수된 AE 빛 흐름 마스크가 변경됐습니다.')
 data=json.dumps(runtime,ensure_ascii=True)
 return '''
    var TRAVEL=%s, travelSpan=TRAVEL.kind==="masked_specular"?Math.min(.44,S.duration):S.duration;
    for(var i=0;i<TRAVEL.overlays.length;i++){
      var OVR=TRAVEL.overlays[i],f=new File(OVR.path);if(!f.exists)throw new Error("Missing reviewed travelling-light mask");
      var ft=app.project.importFile(new ImportOptions(f));if(ft.width!==W||ft.height!==H)throw new Error("Travelling-light canvas changed");
      var ly=source.layers.add(ft);ly.name="script_ae_travelling_light_"+i;ly.outPoint=S.duration;ly.blendingMode=BlendingMode.SCREEN;
      var op=ly.property("ADBE Transform Group").property("ADBE Opacity"),center=(i+.5)/TRAVEL.overlays.length*travelSpan,half=Math.min(.12,travelSpan/5);
      op.setValueAtTime(0,0);op.setValueAtTime(Math.max(0,center-half),0);op.setValueAtTime(center,22);op.setValueAtTime(Math.min(S.duration,center+half),0);linear(op);
    }
'''%data

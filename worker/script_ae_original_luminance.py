"""Source-bound AE luminance masks for reviewed Pacheon artwork.

Only exact source images and approved target regions are accepted. No person,
lettering, or unreviewed geometry is generated or moved.
"""
from __future__ import annotations
import hashlib,json,math
from pathlib import Path
from PIL import Image

CONTRACT='script_ae_original_luminance/v1'
# Normalized regions inspected on the exact source pixels. Masks are further
# restricted to pixels with an existing green component inside these regions.
REVIEWED={
 4:('0268b19594844c4bb6941a36369a81538f3097779b1cf98437360304dd077396',[(.28,.24,.70,.80)],1.2),
 6:('4709487e9a919a88b1135b3bdeda7bea80c381c1958d00bb446cf1b7ca0e1898',[(.295,.56,.365,.69),(.64,.56,.73,.69)],.5),
 37:('8c179f6a87e79f0b3d91cf7847bf556ff50a4f1de4c95b93b1e79b986308514f',[(.19,.29,.30,.36),(.69,.29,.80,.36)],1.6),
 73:('c6564e848f9df24017ad36c46b18f2e969eedda95a8e5944df5cc204a00e33bc',[(.325,.24,.385,.35),(.56,.14,.64,.34)],.8),
 84:('1f19433383de8d01b3945247f693c39ec26855f12ab5cde1c345c8f91f744ae2',[(.13,.84,.235,.98)],.16),
}

def supported(scene):
 number=scene.get('number');direction=(scene.get('script_worker_directions') or {}).get('ae_instruction') or {}
 spec=REVIEWED.get(number)
 expected=['masked_flash','short_shake'] if number==84 else ['masked_vapor' if number==73 else 'masked_luminance']
 return bool(spec and scene.get('source_kind')=='image' and direction.get('source_sha256')==spec[0] and
             [x.get('kind') for x in direction.get('effects',[])]==expected)

def prepare(scene,source,directory):
 if not supported(scene):return None
 source=Path(source);expected,regions,period=REVIEWED[scene['number']]
 actual=hashlib.sha256(source.read_bytes()).hexdigest()
 if actual!=expected:raise ValueError('AE 조명 마스크와 원화 해시가 다릅니다.')
 import numpy as np
 with Image.open(source) as im:rgb=np.asarray(im.convert('RGB'))
 h,w=rgb.shape[:2];r=rgb[:,:,0].astype('int16');g=rgb[:,:,1].astype('int16');b=rgb[:,:,2].astype('int16')
 mask=np.zeros((h,w),dtype=bool)
 for x0,y0,x1,y1 in regions:mask[int(y0*h):int(y1*h),int(x0*w):int(x1*w)]=True
 if scene['number']==73:mask &= (r>70)&(g>75)&(b>90)&((b-r)>12)
 elif scene['number']==84:mask &= (r>140)&(g>70)&(b<120)&((r-b)>60)
 else:mask &= (g>45)&(g>r*1.16)&(g>b*1.01)
 if int(mask.sum())<20:raise ValueError('검수된 AE 빛 영역을 원화에서 찾지 못했습니다.')
 rgba=np.empty((h,w,4),dtype='uint8');rgba[:,:,:3]=rgb;rgba[:,:,3]=mask.astype('uint8')*255
 out=Path(directory)/'reviewed-luminance.png';out.parent.mkdir(parents=True,exist_ok=True);Image.fromarray(rgba,'RGBA').save(out)
 duration=float(scene['end'])-float(scene['start'])
 if not math.isfinite(duration) or duration<=0:raise ValueError('Invalid AE scene duration')
 return {'contract':CONTRACT,'source_sha256':actual,'overlay':str(out.resolve()),'overlay_sha256':hashlib.sha256(out.read_bytes()).hexdigest(),'period':period,'scene_number':scene['number'],'duration':duration,'pixel_count':int(mask.sum()),**({'omitted_effect_reason':'가장자리 빈틈을 막기 위해 전체 화면 흔들림은 생략하고 접촉 주변 빛만 사용했습니다.'} if scene['number']==84 else {})}

def jsx(runtime):
 path=Path(runtime['overlay'])
 if hashlib.sha256(path.read_bytes()).hexdigest()!=runtime['overlay_sha256']:raise ValueError('검수된 AE 조명 마스크가 변경됐습니다.')
 data=json.dumps(runtime,ensure_ascii=True)
 return '''
    var LUM=%s, lumFile=new File(LUM.overlay);
    if(!lumFile.exists)throw new Error("Missing reviewed AE luminance mask");
    var lumFootage=app.project.importFile(new ImportOptions(lumFile));
    if(lumFootage.width!==W || lumFootage.height!==H)throw new Error("AE luminance canvas changed");
    var lumLayer=source.layers.add(lumFootage);lumLayer.name="script_ae_reviewed_luminance";
    lumLayer.outPoint=S.duration;lumLayer.blendingMode=BlendingMode.SCREEN;
    var lumOpacity=lumLayer.property("ADBE Transform Group").property("ADBE Opacity");
    if(LUM.scene_number===6 || LUM.scene_number===73 || LUM.scene_number===84){lumOpacity.setValueAtTime(0,18);lumOpacity.setValueAtTime(Math.min(LUM.period,S.duration),0);}
    else {var step=LUM.period/2;for(var t=0;t<S.duration;t+=step)lumOpacity.setValueAtTime(t,Math.round(t/step)%%2?18:0);lumOpacity.setValueAtTime(S.duration,0);}
    linear(lumOpacity);
'''%data

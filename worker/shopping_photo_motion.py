"""Render real camera movement from immutable seller pixels; never AI footage."""
import hashlib,json,math,subprocess
from pathlib import Path

def render_photo_motion(source,directory,spec):
 import imageio_ffmpeg
 from worker.shopping_product_visuals import MOVES
 motion=spec.get('shopping_product_motion') or {};source=Path(source);directory=Path(directory)
 digest=hashlib.sha256(source.read_bytes()).hexdigest()
 if (spec.get('execution_scope')!='shopping_product/v1' or spec.get('provider')!='source_photo_motion'
     or motion.get('source_image_sha256')!=digest or motion.get('engine')!='source_photo_motion'
     or motion.get('ai_video') is not False or motion.get('camera',{}).get('kind') not in MOVES):raise ValueError('원본 사진 영상의 입력·해시·제작 방식이 다릅니다.')
 duration=spec.get('scene_duration')
 if not isinstance(duration,(int,float)) or not math.isfinite(duration) or not .25<=duration<=180:raise ValueError('원본 상품 컷 길이를 확인하세요.')
 frames=math.ceil(duration*24)+1;kind=motion['camera']['kind'];movement_frames=max(1,min(frames-5,48))
 # Smooth authored movement within the source plane, followed by a short reading hold.
 p=f'min(1,max(0,(on-4)/{movement_frames}))';ease=f'({p})*({p})*(3-2*({p}))'
 # The source plane stays inside the viewport over the WHOLE travel envelope.
 # At zoom<=1.06, even an extreme pan retains the centered .88 source plane:
 # [1-1/1.06, 1/1.06] contains [.06,.94]. No named source edge is cropped.
 z=f'1+.06*({ease})' if kind=='push_in' else f'1.06-.06*({ease})' if kind=='pull_out' else '1.06'
 x='(iw-iw/zoom)/2';y='(ih-ih/zoom)/2'
 if kind=='pan_left':x=f'(iw-iw/zoom)*(1-({ease}))'
 if kind=='pan_right':x=f'(iw-iw/zoom)*({ease})'
 if kind=='pan_up':y=f'(ih-ih/zoom)*(1-({ease}))'
 if kind=='pan_down':y=f'(ih-ih/zoom)*({ease})'
 target=directory/'product-photo-motion.mp4'
 vf=f"scale=1900:3378:force_original_aspect_ratio=decrease,pad=2160:3840:(ow-iw)/2:(oh-ih)/2:color=0xf4f3ef,zoompan=z='{z}':x='{x}':y='{y}':d={frames}:s=1080x1920:fps=24,setsar=1"
 command=[imageio_ffmpeg.get_ffmpeg_exe(),'-y','-v','error','-threads','2','-filter_threads','2','-i',str(source),'-vf',vf,'-frames:v',str(frames),'-an','-c:v','libx264','-threads','2','-preset','fast','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart',str(target)]
 subprocess.run(command,check=True,capture_output=True,timeout=180,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
 import cv2,numpy as np
 reader=imageio_ffmpeg.read_frames(str(target),input_params=['-threads','2'],output_params=['-threads','2']);actual_frames=0;first=last_frame=None
 try:
  meta=next(reader);w,h=meta['size']
  for raw in reader:
   frame=np.frombuffer(raw,dtype=np.uint8).reshape(h,w,3);small=cv2.resize(frame,(270,480))
   if first is None:first=small
   last_frame=small;actual_frames+=1
 finally:reader.close()
 if actual_frames!=frames or first is None:raise ValueError('상품 사진 영상의 실제 프레임 수가 다릅니다.')
 changed=int(np.count_nonzero(np.max(np.abs(first.astype(np.int16)-last_frame.astype(np.int16)),axis=2)>3))
 if changed<100:raise ValueError('계획한 카메라 이동이 실제 출력에서 판독되지 않습니다.')
 receipt={'contract':'shopping_source_photo_motion/v1','source_sha256':digest,'original_product_sha256':motion['source_sha256'],
  'output_sha256':hashlib.sha256(target.read_bytes()).hexdigest(),'camera':motion['camera'],'frames':frames,'fps':24,
  'duration':frames/24,'scene_duration':duration,'ai_video_generated':False,'product_pixels':'source-only geometric camera transform; no generated geometry',
  'source_plane_safe_inset':.88,'maximum_camera_zoom':1.06,'full_source_plane_retained':True,
  'source_box':motion.get('source_box'),'source_evidence':motion['source_evidence'],'decoded_frames':actual_frames,'first_last_changed_pixels_at_270x480':changed}
 (directory/'product-photo-motion.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf8')
 return target,receipt

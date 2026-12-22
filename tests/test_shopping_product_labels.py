import subprocess,wave
import numpy as np
import imageio_ffmpeg
from services.ffmpeg_slideshow_service import render_ffmpeg_slideshow

def test_actual_product_labels_get_a_separate_header_without_covering_source(tmp_path):
 ff=imageio_ffmpeg.get_ffmpeg_exe();source=tmp_path/'product.mp4';audio=tmp_path/'silent.wav'
 subprocess.run([ff,'-v','error','-y','-f','lavfi','-i','color=red:s=360x640:r=24','-t','0.5','-c:v','libx264',str(source)],check=True)
 with wave.open(str(audio),'wb')as f:f.setnchannels(1);f.setsampwidth(2);f.setframerate(48000);f.writeframes(b'\0\0'*24000)
 settings={'shopping_product_frame_clock':'source_photo_motion/v1','shopping_product_labels':[{'start':0,'end':.5,'text':'09 BLACK / M'}],'subtitle_font_family':'Noto Sans KR'}
 out=render_ffmpeg_slideshow(temp_dir=str(tmp_path),images=[str(source)],durations=[.5],audio_path=str(audio),subtitles=[],subtitle_settings=settings,image_effects=['none'],transition_effects=['none'],resolution=(360,640),use_gpu=False)
 reader=imageio_ffmpeg.read_frames(out);meta=next(reader);frames=list(reader);assert len(frames)==12
 import cv2
 video=cv2.VideoCapture(out)
 assert video.get(cv2.CAP_PROP_SAR_NUM)==1 and video.get(cv2.CAP_PROP_SAR_DEN)==1
 video.release()
 pixels=np.frombuffer(frames[0],np.uint8).reshape((640,360,3));header=pixels[:66].astype(np.int16)
 assert np.count_nonzero(np.max(np.abs(header-np.array([32,32,32])),axis=2)<35)>10
 assert np.count_nonzero((pixels[:,:,0]>200)&(pixels[:,:,1]<40)&(pixels[:,:,2]<40))>150000

def test_ugc_disclosure_renders_with_no_spoken_subtitle_and_keeps_the_full_frame(tmp_path):
 ff=imageio_ffmpeg.get_ffmpeg_exe();source=tmp_path/'ugc.mp4';audio=tmp_path/'silent.wav'
 subprocess.run([ff,'-v','error','-y','-f','lavfi','-i','color=red:s=360x640:r=24','-t','0.5','-c:v','libx264',str(source)],check=True)
 with wave.open(str(audio),'wb')as f:f.setnchannels(1);f.setsampwidth(2);f.setframerate(48000);f.writeframes(b'\0\0'*24000)
 settings={'shopping_ugc_disclosure':{'start':0,'end':.5,'text':'AI 연출 · 상품 소개'},'subtitle_font_family':'Noto Sans KR'}
 out=render_ffmpeg_slideshow(temp_dir=str(tmp_path),images=[str(source)],durations=[.5],audio_path=str(audio),subtitles=[],subtitle_settings=settings,image_effects=['none'],transition_effects=['none'],resolution=(360,640),use_gpu=False)
 reader=imageio_ffmpeg.read_frames(out);next(reader);pixels=np.frombuffer(next(reader),np.uint8).reshape((640,360,3))
 assert np.count_nonzero(np.all(pixels[30:90,30:250]>180,axis=2))>8
 assert np.count_nonzero((pixels[:,:,0]>200)&(pixels[:,:,1]<40)&(pixels[:,:,2]<40))>220000


def test_new_editorial_header_has_large_readable_text_and_preserves_entire_product_plane(tmp_path):
 ff=imageio_ffmpeg.get_ffmpeg_exe();source=tmp_path/'editorial.mp4';audio=tmp_path/'silent.wav'
 subprocess.run([ff,'-v','error','-y','-f','lavfi','-i','color=red:s=360x640:r=24','-t','0.5','-c:v','libx264',str(source)],check=True)
 with wave.open(str(audio),'wb') as f:f.setnchannels(1);f.setsampwidth(2);f.setframerate(48000);f.writeframes(b'\0\0'*24000)
 settings={'shopping_product_frame_clock':'source_photo_motion/v1','shopping_product_labels':[{'start':0,'end':.5,'text':'크게 보세요\n상품 구조','editorial_profile':'concise_source/v1'}],'subtitle_font_family':'Noto Sans KR'}
 out=render_ffmpeg_slideshow(temp_dir=str(tmp_path),images=[str(source)],durations=[.5],audio_path=str(audio),subtitles=[],subtitle_settings=settings,image_effects=['none'],transition_effects=['none'],resolution=(360,640),use_gpu=False)
 reader=imageio_ffmpeg.read_frames(out);next(reader);pixels=np.frombuffer(next(reader),np.uint8).reshape((640,360,3));reader.close()
 assert np.count_nonzero(np.all(pixels[40:125]>180,axis=2))>100
 assert np.count_nonzero((pixels[:,:,0]>200)&(pixels[:,:,1]<40)&(pixels[:,:,2]<40))>140000
 assert np.all(np.abs(pixels[5,5].astype(int)-[17,29,39])<6)

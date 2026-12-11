"""Native technical fixture. Never registers, approves or publishes a user's production."""
import argparse
import hashlib
import json
import sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path[:0]=[str(ROOT),str(ROOT/'worker'),str(ROOT/'tests')]

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--render',action='store_true');parser.add_argument('--directory',type=Path,default=ROOT/'output/video-toon-verification');args=parser.parse_args()
    directory=args.directory.resolve();directory.mkdir(parents=True,exist_ok=True)
    from test_video_toon import fixture
    import video_toon as toon
    snapshot,scene,paths,voice=fixture(directory/'input')
    (directory/'frozen.json').write_text(json.dumps(snapshot,ensure_ascii=False,indent=2),encoding='utf-8')
    from ae_flat_scene import prepare
    runtime=toon.prepare(scene,snapshot,directory/'runtime',lambda:None,lambda a,p:p.write_bytes(paths[a['id']].read_bytes()),voice)
    direction=dict(source='image',fit='contain',keys=[dict(t=t,x=.5,y=.5,scale=1,rotation=0,opacity=100) for t in (0,1)],effects=[],transition='cut')
    prepared=toon.bind_prepared(prepare(paths['bg'],scene,snapshot['motion'],direction),runtime)
    from ae_flat_scene import write_jsx
    write_jsx(prepared['plan'],prepared['layers'],directory/'scene.aep',directory/'native.avi',directory/'scene.jsx',6,24)
    if not args.render:print('Prepared video-toon technical fixture; Adobe rendering not requested');return
    from ae_scene_production import _render_native,_video_info
    from ae_media_utils import ffmpeg,run
    native=_render_native(prepared,directory,6)
    final=directory/'video-toon-test.mp4'
    run([ffmpeg(),'-v','error','-y','-i',str(native),'-i',str(voice),'-map','0:v:0','-map','1:a:0','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-t','6','-movflags','+faststart',str(final)])
    info=_video_info(final)
    if info['frames']!=144 or abs(info['fps']-24)>.001:raise ValueError('Native output did not preserve the 144-frame clock')
    import cv2,numpy as np
    cap=cv2.VideoCapture(str(final));frames=[]
    for t in (0,.25,.5,1,2,3.75,4.2,5.7):
        cap.set(cv2.CAP_PROP_POS_MSEC,t*1000);ok,frame=cap.read()
        if not ok:raise ValueError('Cannot decode actual video-toon frame')
        path=directory/f'frame-{t:.2f}.png';cv2.imwrite(str(path),frame);frames.append((t,frame,path))
    cap.release()
    # A far-left strip never intersects the fixed actor's full travel envelope.
    differences=[float(np.abs(f[:,0:250].astype(float)-frames[0][1][:,0:250]).mean()) for _,f,_ in frames]
    if max(differences)>.1:raise ValueError('Fixed background moved during isolated character animation')
    import subprocess
    def pcm(path):return np.frombuffer(subprocess.run([ffmpeg(),'-v','error','-i',str(path),'-ac','1','-ar','16000','-f','f32le','pipe:1'],capture_output=True,check=True).stdout,dtype='<f4')
    a,b=pcm(voice),pcm(final);n=min(len(a),len(b));error=float(np.sqrt(np.mean((a[:n]-b[:n])**2))/max(1e-9,np.sqrt(np.mean(a[:n]**2))))
    if abs(len(b)/16000-6)>.05 or error>.1:raise ValueError('Encoded technical audio differs from original fixed-clock signal')
    receipt=dict(test_only=True,renderer=toon.VERSION,**info,sha256=hashlib.sha256(final.read_bytes()).hexdigest(),final=str(final),aep=str(directory/'scene.aep'),fixed_background_mean_difference=max(differences),relative_audio_error=error,samples=[str(p) for _,_,p in frames],quality='Technical fixture with synthetic shapes and tones; not production artwork, speech or listening approval')
    (directory/'verification.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps(receipt,ensure_ascii=True))

if __name__=='__main__':main()

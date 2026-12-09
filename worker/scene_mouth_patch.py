"""Source-bound local mouth repair: preview, one contour morph, cached render.

No AE, browser, model API, voice generation or database mutation. Geometry and
clean artwork must be prepared from the actual character, never guessed here.
"""
import argparse
import hashlib
import json
import math
import subprocess
import time
from pathlib import Path

CONTRACT = 'scene_mouth_patch/v1'
ENGINE = 'mouth-contour-roi/v1'
NAMES = ['REST', 'A', 'EO', 'EI', 'O', 'U', 'L']


def digest(path):
    h = hashlib.sha256()
    with Path(path).open('rb') as file:
        for block in iter(lambda: file.read(1024 * 1024), b''): h.update(block)
    return h.hexdigest()


def load(path):
    import numpy as np
    path = Path(path).resolve()
    plan = json.loads(path.read_text(encoding='utf-8-sig'))
    if plan.get('contract') != CONTRACT: raise ValueError('Unsupported mouth repair plan')
    for name in ['video', 'artwork', 'clean_plate', 'mask', 'tracking', 'visemes']:
        entry = plan[name]
        if digest(entry['file']) != entry['sha256']: raise ValueError('Changed input: ' + name)
    clock = plan['clock']
    if not (0 < clock['fps'] <= 120 and 0 < clock['frames'] <= 72000): raise ValueError('Invalid clock')
    if not (0 <= plan.get('preserve_tail_frames', 0) < clock['frames']): raise ValueError('Invalid protected tail')
    if plan['source_review']['artwork_sha256'] != plan['artwork']['sha256'] or not plan['source_review']['notes'].strip():
        raise ValueError('Actual source-bound geometry review required')
    tracks = json.loads(Path(plan['tracking']['file']).read_text(encoding='utf-8-sig'))
    mouths = json.loads(Path(plan['visemes']['file']).read_text(encoding='utf-8-sig'))
    mouth = next(m for m in mouths if m['id'] == plan['mouth_id'])
    if mouth['recording_master_sha256'] != plan['recording_sha256']: raise ValueError('Voice clock changed')
    weights = np.asarray(mouth['weights'], dtype=float)
    active_frames = clock['frames'] - plan.get('preserve_tail_frames', 0)
    # AE sampling can include the final boundary sample (N+1); it is not a
    # displayed frame and must not stretch the fixed N-frame output.
    if weights.shape not in ((clock['frames'],7),(clock['frames']+1,7)) or not np.isfinite(weights).all() or (weights < 0).any() or not np.allclose(weights.sum(axis=1), 1, atol=.002):
        raise ValueError('Invalid original phoneme clock')
    weights=weights[:clock['frames']]
    if len(tracks) < active_frames: raise ValueError('Missing tracking frames')
    for i, track in enumerate(tracks[:active_frames]):
        matrix = np.asarray(track['matrix'], dtype=float)
        if track['frame'] != i or matrix.shape != (2, 3) or not np.isfinite(matrix).all() or track['median_error'] > plan.get('max_tracking_error_px', 1):
            raise ValueError('Uncertain tracking frame: ' + str(i))
    for name in NAMES:
        points = np.asarray(plan['contours'][name], dtype=float)
        if points.ndim != 2 or points.shape[1] != 2 or len(points) < 3 or not np.isfinite(points).all(): raise ValueError('Invalid contour: ' + name)
    fingerprint = hashlib.sha256(json.dumps({'engine':ENGINE,'plan':plan}, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    return plan, tracks, weights, fingerprint


def contour(points, origin, scale):
    import numpy as np
    p = np.asarray(points, dtype=float); samples = []
    for i in range(len(p)):
        a,b,c,d = p[(i-1)%len(p)],p[i],p[(i+1)%len(p)],p[(i+2)%len(p)]
        for t in np.linspace(0,1,12,endpoint=False):
            q = .5*((2*b)+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t*t*t)
            samples.append((q-np.asarray(origin))*scale)
    a = np.asarray(samples); a = np.vstack([a,a[:1]])
    lengths = np.r_[0,np.cumsum(np.linalg.norm(np.diff(a,axis=0),axis=1))]
    if lengths[-1] <= 0: raise ValueError('Degenerate mouth contour')
    t = np.linspace(0,lengths[-1],64,endpoint=False)
    return np.c_[np.interp(t,lengths,a[:,0]),np.interp(t,lengths,a[:,1])]


class Compositor:
    def __init__(self, plan, tracks, weights):
        import cv2,numpy as np
        from PIL import Image
        self.p,self.tracks,self.weights = plan,tracks,weights
        self.src = cv2.imread(plan['artwork']['file']); self.plate = cv2.imread(plan['clean_plate']['file'])
        mask = cv2.imread(plan['mask']['file'],cv2.IMREAD_GRAYSCALE)
        if self.src is None or self.plate is None or mask is None or self.src.shape != self.plate.shape or mask.shape != self.src.shape[:2]: raise ValueError('Unreadable or mismatched artwork')
        if not 0 < np.count_nonzero(mask) <= mask.size*.05:raise ValueError('Mouth mask is empty or includes too much scenery')
        self.scale = 6
        self.x,self.y,self.x2,self.y2 = plan['crop']
        if not (0 <= self.x < self.x2 <= self.src.shape[1] and 0 <= self.y < self.y2 <= self.src.shape[0]): raise ValueError('Invalid lip crop')
        self.base = Image.fromarray(cv2.cvtColor(self.plate[self.y:self.y2,self.x:self.x2],cv2.COLOR_BGR2RGB)).resize(((self.x2-self.x)*6,(self.y2-self.y)*6),Image.Resampling.LANCZOS)
        self.contours = [contour(plan['contours'][name],(self.x,self.y),6) for name in NAMES]
        self.mask = cv2.GaussianBlur(mask.astype(np.float32)/255,(0,0),1)
        self.mask[self.mask < .003] = 0
        my,mx=np.where(self.mask>0)
        self.bounds=np.array([[mx.min(),my.min()],[mx.max()+1,my.min()],[mx.max()+1,my.max()+1],[mx.min(),my.max()+1]],dtype=float)
        self.teeth = np.asarray(plan.get('teeth_fractions',[.82,.25,0,.58,0,0,.42]))
        if self.teeth.shape != (7,) or not np.isfinite(self.teeth).all() or (self.teeth < 0).any() or (self.teeth > 1).any(): raise ValueError('Invalid teeth settings')

    def frame(self, frame, number):
        import cv2,numpy as np
        from PIL import Image,ImageDraw
        if number >= self.p['clock']['frames']-self.p.get('preserve_tail_frames',0) or self.weights[number,1:].sum() <= .001:
            return frame.copy(), None
        weight = self.weights[number]
        points = sum(c*w for c,w in zip(self.contours,weight))
        im = self.base.copy(); d = ImageDraw.Draw(im); pp = [tuple(v) for v in points]
        d.polygon(pp,fill=tuple(self.p.get('inside_rgb',[59,24,25])))
        d.line(pp+[pp[0]],fill=tuple(self.p.get('outline_rgb',[72,38,37])),width=6,joint='curve')
        cm = np.zeros((im.height,im.width),np.uint8); cv2.fillPoly(cm,[points.astype(np.int32)],255)
        teeth = np.zeros_like(cm); fraction = float(weight@self.teeth)
        for col in range(cm.shape[1]):
            ys = np.where(cm[:,col]>0)[0]
            if len(ys)>2 and fraction>.01:
                lo=int(ys.min()+4.2); hi=min(int(ys.max()-4.2),int(ys.min()+len(ys)*fraction))
                if hi>lo: teeth[lo:hi,col]=255
        im.paste(Image.new('RGB',im.size,tuple(self.p.get('teeth_rgb',[245,236,219]))),(0,0),Image.fromarray(teeth))
        patch = cv2.cvtColor(np.array(im.resize((self.x2-self.x,self.y2-self.y),Image.Resampling.LANCZOS)),cv2.COLOR_RGB2BGR)
        canvas = self.src.copy(); canvas[self.y:self.y2,self.x:self.x2]=patch
        matrix = np.asarray(self.tracks[number]['matrix'],dtype=float)
        mapped=self.bounds@matrix[:,:2].T+matrix[:,2]
        x1,y1=np.maximum(np.floor(mapped.min(axis=0)).astype(int)-3,0)
        x2,y2=np.minimum(np.ceil(mapped.max(axis=0)).astype(int)+3,[frame.shape[1],frame.shape[0]])
        if x2<=x1 or y2<=y1:raise ValueError('Tracked mouth is outside the reviewed frame')
        local=matrix.copy();local[:,2]-=[x1,y1]
        alpha = cv2.warpAffine(self.mask,local,(x2-x1,y2-y1),flags=cv2.INTER_LINEAR)
        warped = cv2.warpAffine(canvas,local,(x2-x1,y2-y1),flags=cv2.INTER_CUBIC)
        original=frame[y1:y2,x1:x2]
        result=frame.copy()  # Everything outside this lip ROI is untouched.
        result[y1:y2,x1:x2]=np.rint(original*(1-alpha[...,None])+warped*alpha[...,None]).clip(0,255).astype(np.uint8)
        if not np.array_equal(result[y1:y2,x1:x2][alpha==0],original[alpha==0]):raise ValueError('Protected pixels changed')
        return result, {'bounds':(x1,y1,x2,y2),'alpha':alpha}


def preview(plan_file):
    import cv2,numpy as np
    from PIL import Image,ImageDraw
    plan,tracks,weights,fingerprint=load(plan_file); engine=Compositor(plan,tracks,weights)
    # Peaks of all actual phonemes + difficult mixed transitions + first/last.
    end=plan['clock']['frames']-plan.get('preserve_tail_frames',0)
    chosen={0,end-1,plan['clock']['frames']-1,*np.argmax(weights[:end],axis=0).tolist()}
    mixed=1-np.max(weights[:end],axis=1)
    chosen.update(np.argsort(mixed)[-3:].tolist()); chosen=sorted(chosen)
    sheet=Image.new('RGB',(720,180*len(chosen)),(20,20,20));capture=cv2.VideoCapture(plan['video']['file'])
    try:
        for row,i in enumerate(chosen):
            capture.set(cv2.CAP_PROP_POS_FRAMES,i);ok,frame=capture.read()
            if not ok: raise ValueError('Missing preview source frame')
            result,alpha=engine.frame(frame,i)
            t=np.asarray(tracks[min(i,end-1)]['matrix']); cx,cy=t@np.array([(engine.x+engine.x2)/2,(engine.y+engine.y2)/2,1])
            x,y=max(0,int(cx)-90),max(0,int(cy)-65)
            for col,pixels in enumerate([frame,result]):
                im=Image.fromarray(cv2.cvtColor(pixels[y:y+130,x:x+180],cv2.COLOR_BGR2RGB)).resize((360,156))
                sheet.paste(im,(col*360,row*180+24))
            ImageDraw.Draw(sheet).text((5,row*180+4),f'frame {i}: source -> patch',fill='white')
    finally: capture.release()
    out=Path(plan_file).resolve().parent;file=out/'mouth-preview.jpg';sheet.save(file,quality=94)
    receipt={'input_sha256':fingerprint,'preview_sha256':digest(file),'file':str(file),'frames':chosen}
    (out/'mouth-preview.json').write_text(json.dumps(receipt,indent=2),encoding='utf-8')
    return receipt


def render(plan_file, reviewed_preview_sha):
    import cv2
    import imageio_ffmpeg
    from worker.flow_scene_finish import delivery_lock
    started=time.monotonic(); plan,tracks,weights,fingerprint=load(plan_file);root=Path(plan_file).resolve().parent
    pre=json.loads((root/'mouth-preview.json').read_text(encoding='utf-8'))
    if pre['input_sha256']!=fingerprint or pre['preview_sha256']!=reviewed_preview_sha or digest(root/'mouth-preview.jpg')!=reviewed_preview_sha:
        raise ValueError('Review the preview of these exact inputs first')
    output=root/'mouth-patch.mp4';receipt_path=root/'mouth-patch-result.json'
    with delivery_lock(root/'mouth-patch.lock'):
        if receipt_path.exists():
            prior=json.loads(receipt_path.read_text(encoding='utf-8'))
            if prior['input_sha256']==fingerprint and output.is_file() and digest(output)==prior['sha256']:
                return {**prior,'reused':True,'elapsed_seconds':time.monotonic()-started}
        engine=Compositor(plan,tracks,weights); c=plan['clock'];temp=root/'mouth-patch.partial.mp4';capture=cv2.VideoCapture(plan['video']['file']);ff=imageio_ffmpeg.get_ffmpeg_exe()
        actual=(int(capture.get(7)),capture.get(5),int(capture.get(3)),int(capture.get(4)))
        if actual!=(c['frames'],c['fps'],c['width'],c['height']): capture.release();raise ValueError('Source clock or dimensions changed')
        command=[ff,'-y','-v','error','-f','rawvideo','-pix_fmt','bgr24','-s',f"{c['width']}x{c['height']}",'-r',str(c['fps']),'-i','-', '-i',plan['video']['file'],'-map','0:v:0','-map','1:a?','-frames:v',str(c['frames']),'-c:v','libx264','-preset','fast','-crf','16','-pix_fmt','yuv420p','-c:a','copy','-movflags','+faststart',str(temp)]
        with (root/'mouth-encoder.log').open('wb') as log:
            process=subprocess.Popen(command,stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,stderr=log)
            try:
                for i in range(c['frames']):
                    ok,f=capture.read()
                    if not ok:raise ValueError('Incomplete source')
                    result,_=engine.frame(f,i);process.stdin.write(result.tobytes())
                process.stdin.close()
                if process.wait(timeout=120):raise ValueError('Mouth encoder failed')
                subprocess.run([ff,'-v','error','-i',str(temp),'-f','null','-'],check=True,timeout=120,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
                if load(plan_file)[3]!=fingerprint:raise ValueError('Inputs changed during rendering')
                temp.replace(output)
            finally:
                capture.release()
                if process.poll() is None:process.terminate();process.wait(timeout=10)
                if process.stdin and not process.stdin.closed:process.stdin.close()
                temp.unlink(missing_ok=True)
        receipt={'contract':CONTRACT,'input_sha256':fingerprint,'plan_file_sha256':digest(plan_file),'file':str(output),'sha256':digest(output),'clock':c,'full_decode_passed':True,'outside_mask_preserved_before_encoding':True,'reviewed_preview_sha256':reviewed_preview_sha,'elapsed_seconds':time.monotonic()-started}
        receipt_path.write_text(json.dumps(receipt,indent=2),encoding='utf-8');return receipt


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('action',choices=['preview','render']);parser.add_argument('plan',type=Path);parser.add_argument('--reviewed-preview-sha')
    a=parser.parse_args();print(json.dumps(preview(a.plan) if a.action=='preview' else render(a.plan,a.reviewed_preview_sha),ensure_ascii=False))

if __name__=='__main__':main()

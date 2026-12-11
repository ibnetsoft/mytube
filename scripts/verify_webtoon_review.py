"""Reproducible technical AE smoke test; never registers or approves production media."""
from pathlib import Path
import argparse
import hashlib
import json
import sys

ROOT=Path(__file__).resolve().parents[1]
sys.path[:0]=[str(ROOT),str(ROOT/'worker')]

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--directory',type=Path,default=ROOT/'output/webtoon-review-verification');parser.add_argument('--analyze',action='store_true');args=parser.parse_args()
    directory=args.directory.resolve();directory.mkdir(parents=True,exist_ok=True)
    from PIL import Image,ImageDraw,ImageFont
    from worker.webtoon_review import write_review_jsx,run_isolated_script
    from worker.adobe_tools import find_afterfx,find_aerender
    from worker.ae_media_utils import ffmpeg,run
    import ae_highlight_worker as ae
    plan=json.loads((ROOT/'tests/fixtures/webtoon-review-plan.json').read_text(encoding='utf-8'))
    paths={};font=ImageFont.truetype(r'C:\Windows\Fonts\malgunbd.ttf',30)
    for i,(key,line) in enumerate([('art-a','같이 갈래?'),('art-b','이건 뭐야?')]):
        image=Image.new('RGB',(1280,720),'#e9eef4' if i==0 else '#d8e7f0');d=ImageDraw.Draw(image)
        d.rectangle((128,360,510,680),fill='#26609c' if i==0 else '#a15a2a');d.ellipse((150,170,460,450),fill='#efd1b8',outline='#142333',width=7)
        d.ellipse((220,285,240,315),fill='#142333');d.ellipse((355,285,375,315),fill='#142333');d.arc((255,330,335,380),0,180,fill='#142333',width=5)
        d.ellipse((785,35,1230,275),fill='white',outline='#142333',width=4);d.text((850,115),line,fill='#142333',font=font)
        path=directory/(key+'.png');image.save(path);paths[key]=path
    for s in plan['review']['sources']:s['sha256']=hashlib.sha256(paths[s['id']].read_bytes()).hexdigest()
    if args.analyze:
        from worker.webtoon_review import prepare_review
        from worker.codex_content_runner import CodexStagedContentRunner
        snapshot={'duration':5,'subtitles':plan['review']['subtitles'],'review':{'sources':[{'id':key,'file_name':p.name,'metadata':{'gcs_path':key,'sha256':hashlib.sha256(p.read_bytes()).hexdigest()}} for key,p in paths.items()],
            'sounds':[],'context':{'current':'An invitation followed by a discovery. This is a technical drawing fixture, not production artwork.'}}}
        def download(bucket,key,target):target.write_bytes(paths[key].read_bytes())
        reference,_=prepare_review(snapshot,directory/'analysis',download,CodexStagedContentRunner())
        plan=json.loads((reference.parent/'direction.json').read_text(encoding='utf-8'))['webtoon']
    # The test bubble text is wholly inside the designated white text rectangle.
    jsx,project,native=write_review_jsx(paths,plan,directory,5,24)
    afterfx,aerender=find_afterfx(),find_aerender()
    if not afterfx or not aerender:raise RuntimeError('Native AE is required for this smoke test')
    run_isolated_script(afterfx,jsx,project,timeout=240)
    ae._run_checked([str(aerender),'-project',str(project),'-comp','horizontal_webtoon','-output',str(native)],timeout=300)
    actual=[p for p in directory.glob('native.*') if p.suffix.lower() in ('.avi','.mov','.mp4','.mxf') and p.stat().st_size]
    if len(actual)!=1:raise RuntimeError('Expected one AE rendered file')
    video=directory/'review.mp4'
    run([ffmpeg(),'-v','error','-y','-i',str(actual[0]),'-an','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart',str(video)])
    import cv2
    cap=cv2.VideoCapture(str(video));frames=round(cap.get(cv2.CAP_PROP_FRAME_COUNT));fps=cap.get(cv2.CAP_PROP_FPS)
    if frames!=120 or abs(fps-24)>.01:raise RuntimeError('Actual review output clock differs from 120 frames at 24 fps')
    samples=[]
    for t in (.25,.75,1.75,2.25,2.75,4.5):
        cap.set(cv2.CAP_PROP_POS_MSEC,t*1000);ok,frame=cap.read()
        if not ok:raise RuntimeError('Cannot decode review sample')
        path=directory/f'frame-{t:.2f}.png';cv2.imwrite(str(path),frame);samples.append(str(path))
    cap.release()
    receipt={'test_only':True,'actual_codex_analysis':args.analyze,'aep':str(project),'video':str(video),'frames':frames,'fps':fps,'sha256':hashlib.sha256(video.read_bytes()).hexdigest(),'samples':samples,'review':'technical decoding; actual visual samples require inspection; no production or audio approval'}
    (directory/'verification.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(receipt,ensure_ascii=True))

if __name__=='__main__':main()

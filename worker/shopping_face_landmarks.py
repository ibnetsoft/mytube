"""Isolated local facial-landmark proposals; never pixel-review approval."""
from pathlib import Path
import hashlib
import json
import subprocess

MODEL_SHA = '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff'
MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'
ROOT=Path(__file__).resolve().parents[1]

def eye_geometry(points,width,height):
    """Pupil offsets in each eye's own basis remove head travel/scale/rotation."""
    import math
    eyes=[]
    for left,right,iris in ((33,133,468),(263,362,473)):
        a,b=sorted([[points[i].x*width,points[i].y*height] for i in (left,right)])
        center=[(a[0]+b[0])/2,(a[1]+b[1])/2]
        axis=[b[0]-a[0],b[1]-a[1]];length2=sum(v*v for v in axis)
        if not math.isfinite(length2) or length2<4:raise ValueError('Eye axis cannot be measured safely')
        offset=[points[iris].x*width-center[0],points[iris].y*height-center[1]]
        relative=[sum(offset[i]*axis[i] for i in (0,1))/length2,(-offset[0]*axis[1]+offset[1]*axis[0])/length2]
        eyes.append((center[0],axis,relative))
    eyes.sort(key=lambda e:e[0])
    return {'eye_axes':[e[1] for e in eyes],'relative_irises':[e[2] for e in eyes]}


def _run(source, frames=None):
    executable=ROOT/'_dev/shopping-landmarks-runtime/Scripts/python.exe'
    if not executable.is_file():
        raise ValueError('Prepare the isolated shopping landmark runtime with scripts/prepare_shopping_motion_runtime.py')
    result=subprocess.run([str(executable),str(Path(__file__).resolve()),str(Path(source).resolve()),
            *(['--frames',str(frames)] if frames is not None else [])],
        capture_output=True,text=True,encoding='utf-8',timeout=120,
        creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    if result.returncode:raise ValueError('Local shopping landmarks failed: '+result.stderr[-600:])
    return json.loads(result.stdout)


def eye_candidates(source):return _run(source)


def video_eye_observations(source, frames):return _run(source,frames)


def detect(source, frames=None):
    import mediapipe as mp
    from mediapipe.tasks import python
    from mediapipe.tasks.python import vision
    model=ROOT/'_dev/shopping-motion-runtime/face_landmarker.task'
    if not model.is_file() or hashlib.sha256(model.read_bytes()).hexdigest()!=MODEL_SHA:
        raise ValueError('Official face-landmarker model is absent or changed')
    import math
    def openness(points):
        return [math.dist((points[a].x,points[a].y),(points[b].x,points[b].y)) /
                max(.00001,math.dist((points[c].x,points[c].y),(points[d].x,points[d].y)))
                for a,b,c,d in [(159,145,33,133),(386,374,263,362)]]
    def irises(points,width,height):
        return sorted([[points[i].x*width,points[i].y*height] for i in (468,473)])
    options=vision.FaceLandmarkerOptions(base_options=python.BaseOptions(model_asset_path=str(model)),num_faces=2)
    if frames is not None:
        import cv2
        cap=cv2.VideoCapture(str(source));values=[]
        try:
            with vision.FaceLandmarker.create_from_options(options) as detector:
                for _ in range(frames):
                    ok,bgr=cap.read()
                    if not ok:raise ValueError('Actual donor is shorter than the requested motion window')
                    image=mp.Image(image_format=mp.ImageFormat.SRGB,data=cv2.cvtColor(bgr,cv2.COLOR_BGR2RGB))
                    result=detector.detect(image)
                    if len(result.face_landmarks)==1:
                        points=result.face_landmarks[0]
                        values.append({'openness':openness(points),'iris_centers':irises(points,image.width,image.height),**eye_geometry(points,image.width,image.height)})
                    else:values.append(None)
        finally:cap.release()
        return values
    image=mp.Image.create_from_file(str(source))
    with vision.FaceLandmarker.create_from_options(options) as detector:result=detector.detect(image)
    if len(result.face_landmarks)!=1:return None
    points=result.face_landmarks[0]
    loops=[[33,7,163,144,145,153,154,155,133,173,157,158,159,160,161,246],
           [263,249,390,373,374,380,381,382,362,398,384,385,386,387,388,466]]
    polygons=[[[points[i].x*image.width,points[i].y*image.height] for i in loop] for loop in loops]
    polygons.sort(key=lambda p:sum(x for x,y in p)/len(p))
    return {'polygons':polygons,'eye_openness':openness(points),'iris_centers':irises(points,image.width,image.height),
            **eye_geometry(points,image.width,image.height),
            'model_sha256':MODEL_SHA,'runtime':'mediapipe-0.10.32-isolated','approval':False}


if __name__=='__main__':
    import sys
    print(json.dumps(detect(sys.argv[1],int(sys.argv[3]) if len(sys.argv)>3 and sys.argv[2]=='--frames' else None)))

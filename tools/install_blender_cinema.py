"""Provision the Korean aligner and bake consistent high-frequency skin detail offline."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import urllib.request

import cv2
import numpy as np
import onnxruntime as ort

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from worker.blender_actor import MODELS, library, checksum
from worker.blender_scene_render import blender_binary

KO='https://huggingface.co/chegrowk/ko-jamo-base/resolve/1b0c51cc6ba347001c05ecda4ac73029717481ff/'
GF='https://huggingface.co/sidkonduru/gfpgan-v1.4-onnx/resolve/3777aaa98f90f704884e977670d8abfc15ede03f/'
FILES={
    'model.onnx':(KO+'onnx/model.onnx','f5351acad927a63ca59fe6d7e3680dee314313ccf56a99e6de6cdf15207278e0'),
    'vocab.json':(KO+'vocab.json','70340da7e5ddd6aaf42b71df8dbffe25664743649abf1115e8ec4814ca5862dc'),
    'LICENSE':(KO+'LICENSE','cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30'),
    'README.md':(KO+'README.md','03bad1c20e1db4af1614fdda155156cf3068dd74a3c9834445c33e7dbc2fb100'),
    'gf-readme.md':(GF+'README.md','24c7e454255946fe712c045a39f5301dbc8d0f4d149a2016d8de74ce7c42a8b4'),
    'gfpgan14-fp16.onnx':(GF+'gfpgan14-fp16.onnx','6b12e9428c2a0983b2726604f09c4eec9e2e250370c79946a31b139f9befc1ea')
}


def bake(folder, weights):
    opts=ort.SessionOptions()
    opts.intra_op_num_threads=6
    opts.log_severity_level=3
    session=ort.InferenceSession(str(weights),sess_options=opts,providers=['CPUExecutionProvider'])
    for name in MODELS:
        src=cv2.imread(str(folder/(name+'.png'))).astype(np.float32)
        tensor=np.ascontiguousarray((src[:,:,::-1]/127.5-1).transpose(2,0,1)[None])
        result=session.run(None,{'input':tensor})[0][0]
        restored=(result.transpose(1,2,0)[:,:,::-1]+1)*127.5
        # Use high frequencies only. Keep original proportions, skin tone and lip border.
        delta=restored-src
        detail=src+np.clip(delta-cv2.GaussianBlur(delta,(0,0),9),-32,32)*.77
        if not cv2.imwrite(str(folder/(name+'-detail.png')),np.clip(detail,0,255).astype(np.uint8)):
            raise ValueError('Texture bake failed')


def install(stage,source):
    for name,(url,sha) in FILES.items():
        if source:
            shutil.copyfile(source/name,stage/name)
        else:
            with urllib.request.urlopen(url,timeout=120) as response,(stage/name).open('xb') as out:
                shutil.copyfileobj(response,out)
        if checksum(stage/name)!=sha:raise ValueError('Unexpected download: '+name)
    for model,sha in MODELS.items():
        if checksum(library()/(model+'.glb'))!=sha:raise ValueError('Invalid rig: '+model)
    (stage/'models.json').write_text(json.dumps(list(MODELS)))
    subprocess.run([blender_binary(),'-b','--factory-startup','--disable-autoexec','--python-exit-code','1',
                    '-P',str(Path(__file__).with_name('blender_actor_portraits.py')),'--',str(library().resolve()),str(stage)],check=True)
    bake(stage,stage/'gfpgan14-fp16.onnx')
    target=library()/'cinema-v1'
    target.mkdir(exist_ok=True)
    files=[n for n in FILES if not n.startswith('gfpgan')]+[k+s for k in MODELS for s in ('.json','-detail.png')]
    for name in files:
        if (target/name).exists() and checksum(target/name)!=checksum(stage/name):
            raise ValueError('Different installed file: '+name)
    for name in files:
        if not (target/name).exists():shutil.copyfile(stage/name,target/name)


if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('--source',type=Path)
    cli.add_argument('--prep',type=Path,default=Path('G:/WorkData/Temp/CodexPrep'))
    args=cli.parse_args()
    with tempfile.TemporaryDirectory(prefix='Cinema-',dir=args.prep) as tmp:
        install(Path(tmp),args.source)

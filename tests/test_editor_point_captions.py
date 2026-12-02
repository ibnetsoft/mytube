"""Opt-in captions must match the editor's frozen rows and motion on both output canvases."""
import json
import math
import os
from pathlib import Path
import subprocess
import sys

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'worker'))
from editor_typography import validate_editor_paint


def test_point_captions_require_frozen_rows_and_the_correct_playback_canvas():
    fill = {'role':'glyph-fill','fill':'#ffffff'}
    keys = [dict(t=t,dy=0,scale=1,opacity=opacity) for t,opacity in [(0,0),(.2,1),(1,0)]]
    caption = dict(width=1080,height=1920,keys=keys,lines=[{'text':'석문','bounds':[-48,-20,48,20]}])
    item = dict(kind='point_caption',animation='fade',vector=True,paths=[[[0,0],[0,3],[3,0]]],
                paint=[fill],caption=caption,start=0,duration=1,x=.5,y=.5)
    validate_editor_paint([item],{'width':1080,'height':1920})
    background = {'role':'caption-background','fill':'#112233','opacity':.35,
                  'paths':[[[-50,-25],[50,-25],[50,25],[-50,25]]]}
    styled = {**item, 'captionStyle':{'fontFamily':'GmarketSansBold'}, 'paint':[background,fill]}
    validate_editor_paint([styled],{'width':1080,'height':1920})
    with pytest.raises(ValueError,match='배경 바'):
        validate_editor_paint([{**styled,'paint':[{**background,'opacity':2},fill]}])

    with pytest.raises(ValueError,match='캔버스'):
        validate_editor_paint([item],{'width':1920,'height':1080})
    with pytest.raises(ValueError,match='문구'):
        validate_editor_paint([{**item,'caption':{**caption,'lines':[]}}])
    with pytest.raises(ValueError,match='움직임'):
        validate_editor_paint([{**item,'caption':{**caption,'keys':[keys[0],keys[1],keys[1],keys[2]]}}])


FREEZE = r"""
const load=require('./tests/load-ts-module.cjs'), fx=load('lib/stdEffectText.ts');
const {loadServerPointCaptionOutline}=load('lib/stdBrushGlyphsServer.ts');
(async()=>{
const input=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
const glyph=await loadServerPointCaptionOutline();
const texts=input.items.map(record=>({...fx.NEW_POINT_CAPTION,...record}));
texts.push({...fx.NEW_EFFECT_TEXT,text:'쿵!',preset:'ink',start:3.5,duration:.6,x:.28,y:.5,color:'#e92828'});
const items=fx.freezeEffectTexts(fx.parseEffectTexts(texts),1,4.25,24,undefined,undefined,glyph,input.aspect);
process.stdout.write(JSON.stringify(items));
})().catch(error=>{console.error(error);process.exitCode=1});
"""


@pytest.mark.skipif(os.getenv('AIR_TEST_AE_TYPOGRAPHY') != '1', reason='Requires installed AE and aerender')
@pytest.mark.parametrize('aspect',['16:9','9:16'])
def test_native_caption_frames_and_three_motions(tmp_path,aspect):
    import cv2
    import numpy as np
    from ae_media_utils import ffmpeg, run
    from speech_bubbles import apply

    rows = [
        dict(text='잠깐, 여길 보세요\n석문이 열립니다',animation='fade',start=.25,duration=.75,x=.48,y=.32),
        dict(text='뒤쪽 문이 열린다',animation='slide_up',start=1.25,duration=.875,x=.35,y=.67),
        dict(text='균열의 순간!',animation='pop',start=2.375,duration=.875,x=.72,y=.38,
             gradient={'endColor':'#ffcd62','direction':'horizontal'}),
    ]
    frozen = subprocess.run(['node','-e',FREEZE],cwd=ROOT/'auth-web',
                            input=json.dumps(dict(items=rows,aspect=aspect)),encoding='utf8',capture_output=True,check=True)
    items=json.loads(frozen.stdout)
    snapshot = dict(editor_typography={'version':1,'items':items},motion={'fps':24,'aspect':aspect},
                    subtitles=[],ae_playbook='wuxia_ae_playbook/v1')
    scene = dict(number=1,start=0,end=4.25)
    # Drive the same overlay entry point used after a base render or an uploaded clip.
    source=tmp_path/'base.mp4'
    canvas='320x180' if aspect=='16:9' else '180x320'
    run([ffmpeg(),'-v','error','-y','-f','lavfi','-i',f'color=c=0x727272:s={canvas}:r=24',
         '-frames:v','102','-an','-c:v','libx264','-pix_fmt','yuv420p',str(source)])
    visual=apply(None,snapshot,scene,source,tmp_path,lambda:None,typography=snapshot['editor_typography'])
    cap=cv2.VideoCapture(str(visual))
    width,height=items[0]['caption']['width'],items[0]['caption']['height']
    assert (round(cap.get(3)),round(cap.get(4)),round(cap.get(7)))==(width,height,102)
    def read(frame):
        cap.set(cv2.CAP_PROP_POS_FRAMES,frame)
        ok,pixels=cap.read()
        assert ok,frame
        return pixels
    try:
        base=read(0)
        evidence=[]
        for item in items[:3]:
            t0=round(item['start']*24)
            for blank in (t0-1,t0,math.ceil(24*(item['start']+item['duration']))):
                assert np.mean(cv2.absdiff(read(blank),base))<.20,blank
            for n in (2,4,10,round(item['duration']*24)-2):
                t=n/24
                keys=item['caption']['keys']
                dy,scale,opacity=[np.interp(t,[k['t'] for k in keys],[k[attr] for k in keys])
                                  for attr in ('dy','scale','opacity')]
                center=np.array([width*item['x'],height*item['y']+dy])
                contours=[np.rint(np.array(path)*scale+center).astype('int32') for path in item['paths']]
                reference=cv2.fillPoly(np.zeros((height,width),np.uint8),contours,255)
                # Red remains bright for both the white text and the gold gradient.
                delta=read(t0+n)[:,:,2].astype(float)-base[:,:,2]
                # The halfway coverage of a bright red channel over the dark stroke
                # is ~25 levels above the neutral plate at full group opacity.
                face=delta>max(6,25*opacity)
                iou=np.sum(face&(reference>0))/np.sum(face|(reference>0))
                interior=cv2.erode(reference,np.ones((7,7),np.uint8))>0
                level=float(np.median(delta[interior]))
                assert iou>.90,(aspect,item['animation'],n,iou)
                if n==10:
                    hold=level
                    assert hold>120
                    stroke=(cv2.dilate(reference,np.ones((9,9),np.uint8))>0)&~(reference>0)
                    assert np.count_nonzero(stroke & (delta < -35))>400
                yy,xx=np.nonzero(face)
                evidence.append(dict(animation=item['animation'],frame=t0+n,iou=round(iou,4),
                                     width=int(xx.max()-xx.min()+1),center_y=round(float((yy.min()+yy.max())/2),1),
                                     relative_opacity=round(float(opacity),3),observed_delta=round(level,1)))
            group=evidence[-4:]
            for event in group:
                assert abs(event['observed_delta']/hold-event['relative_opacity'])<.14,event
            if item['animation']=='slide_up':
                assert 29<group[0]['center_y']-group[2]['center_y']<36
            elif item['animation']=='pop':
                assert group[0]['width']<group[2]['width']<group[1]['width']
            else:
                assert abs(group[0]['center_y']-group[2]['center_y'])<2
        legacy=read(90).astype('int16')
        assert ((legacy[:,:,2]-legacy[:,:,0])>115).sum()>1000
        (tmp_path/'caption-check.json').write_text(json.dumps(evidence,indent=2))
    finally:
        cap.release()

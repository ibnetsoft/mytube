"""Native optical regression for the web editor's frozen glyph geometry and editable ink."""
import json
import os
from pathlib import Path
import subprocess
import sys

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'worker'))
from editor_typography import validate_editor_paint


# Use the same font loaders and freeze function as an actual per-scene request.
FREEZE = r"""
const fs=require('fs'),ts=require('typescript');
require.extensions['.ts']=(m,p)=>m._compile(ts.transpileModule(fs.readFileSync(p,'utf8'),
  {compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText,p);
const {freezeEffectTexts,parseEffectTexts}=require('./lib/stdEffectText.ts');
const {loadServerBrushOutline,loadServerInkOutline}=require('./lib/stdBrushGlyphsServer.ts');
(async()=>{const items=parseEffectTexts(JSON.parse(fs.readFileSync(0,'utf8')));
const [brush,ink]=await Promise.all([loadServerBrushOutline(),loadServerInkOutline()]);
process.stdout.write(JSON.stringify(freezeEffectTexts(items,1,4.5,24,brush,ink)))})();
"""


def test_old_frozen_paint_remains_valid_and_custom_fill_cannot_disappear():
    validate_editor_paint([{'preset':'ink','vector':False},{'preset':'speed','paint':[{'fill':'#ffffcc'}]}])
    gradient={'endColor':'#0011ff','start':[0,-50],'end':[0,50]}
    item={'gradient':{'endColor':'#0011ff','direction':'vertical'},'vector':True,
          'paths':[[[0,-50],[40,0],[0,50]]],'paint':[{'role':'glyph-fill','fill':'#ff1100','gradient':gradient}]}
    validate_editor_paint([item])
    with pytest.raises(ValueError,match='윤곽'):
        validate_editor_paint([{**item,'paths':[]}])
    with pytest.raises(ValueError,match='그라데이션'):
        validate_editor_paint([{**item,'paint':[{'role':'glyph-fill','fill':'#ff1100'}]}])
    with pytest.raises(ValueError,match='외곽선'):
        validate_editor_paint([{**item,'outline':{'enabled':True,'width':5,'color':'#00ff00'}}])


@pytest.mark.skipif(os.getenv('AIR_TEST_AE_TYPOGRAPHY') != '1', reason='Requires installed AE, aerender and web dependencies')
def test_native_frozen_gradient_bounds_holes_outline_and_editable_ink(tmp_path):
    import cv2
    import numpy as np
    from PIL import Image
    from ae_flat_scene import prepare
    from ae_scene_production import _render_native

    opts = [('ink','용','horizontal',0,0), ('ink','용','horizontal',4,0), ('ink','용','horizontal',26,0),
            ('brush_glow','슈욱','vertical',0,0), ('metal','콰앙','diagonal',16,24), ('ink','용',None,0,0)]
    cases=[]
    for i,(preset,text,direction,width,angle) in enumerate(opts):
        item=dict(preset=preset,text=text,color='#ec202e',size=.40 if preset=='ink' else .32,
                  x=.51,y=.49,angle=angle,motion='right',start=i*.75,duration=.64)
        if direction:
            item.update(gradient={'endColor':'#244beb','direction':direction},
                        outline={'enabled':bool(width),'color':'#1ce529','width':max(width,1)})
        cases.append(item)
    freeze=subprocess.run(['node','-e',FREEZE],cwd=ROOT/'auth-web',input=json.dumps(cases),encoding='utf8',
                          capture_output=True,check=True,timeout=35)
    items=json.loads(freeze.stdout)
    source=tmp_path/'blank.png'
    Image.new('RGB',(640,360),(25,25,25)).save(source)
    keys=[dict(t=t,x=.5,y=.5,scale=1,rotation=0,opacity=100) for t in (0,1)]
    prepared=prepare(source,dict(start=0,end=4.5,source_kind='image'),dict(fps=24,aspect='16:9'),
                     {'keys':keys,'fit':'cover'})
    # The native H.264 template has its own color conversion. Render the exact input
    # swatches in the same movie so we can test the fill separately from that conversion.
    rect=[[-18,-18],[18,-18],[18,18],[-18,18]]
    swatches=dict(vector=True,preset='speed',paths=[rect],x=.05,y=.05,angle=0,scale=1,offset=[0,0],
                  start=0,duration=4.5,entry=.03,fade=.03,paint=[
                      {'fill':'#ec202e'},{'fill':'#244beb','offset':[64,0]}])
    prepared['plan'].update(ae_playbook='wuxia_ae_playbook/v1',editor_typography={'version':1,'items':[*items,swatches]})
    output=_render_native(prepared,tmp_path,4.5)
    cap=cv2.VideoCapture(str(output))
    def image_at(frame):
        cap.set(cv2.CAP_PROP_POS_FRAMES,frame)
        ok,bgr=cap.read()
        assert ok
        return cv2.cvtColor(bgr,cv2.COLOR_BGR2RGB)

    green_pixels=[]
    observations=[]
    for i,item in enumerate(items):
        if not item.get('paint'):  # Existing native point text still draws with its historical fill and border.
            rgb=image_at(18*i+7)
            assert (rgb[:,:,0].astype(int)-rgb[:,:,2]>120).sum()>1000
            continue
        angle=np.deg2rad(item['angle'])
        rot=np.array([[np.cos(angle),np.sin(angle)],[-np.sin(angle),np.cos(angle)]])
        grad=next(p['gradient'] for p in item['paint'] if p.get('gradient'))
        for n in ([1,7] if item['preset']=='metal' else [7]):
            rgb=image_at(18*i+n)
            h,w=rgb.shape[:2]
            u=min(1,n/(24*item['entry']))
            pos=np.array([item['x']*w,item['y']*h])+np.array(item['offset'])*(1-u)
            scale=item['scale']*(.9+.1*u)
            paths=[np.int32(np.round(np.array(p)@rot*scale+pos)) for p in item['paths']]
            mask=cv2.fillPoly(np.zeros((h,w),np.uint8),paths,255)
            interior=cv2.erode(mask,np.ones((13,13),np.uint8))>0
            y,x=np.nonzero(interior)
            a,b=np.array(grad['start']),np.array(grad['end'])
            local=(np.column_stack((x,y))-pos)@rot.T/scale
            t=np.clip(((local-a)@(b-a))/np.dot(b-a,b-a),0,1)
            r,g,blue=rgb[y,x].astype(float).T
            correlation=float(np.corrcoef(t,blue-r)[0,1])
            assert correlation>.95,(i,n,correlation)
            expected_start=rgb[48:60,90:102].mean(axis=(0,1))
            expected_end=rgb[48:60,154:166].mean(axis=(0,1))
            assert expected_start[0]-expected_start[2]>135 and expected_end[2]-expected_end[0]>155
            expected=expected_start+(expected_end-expected_start)*t[:,None]
            expected=25+(expected-25)*u
            error=float(np.median(np.max(abs(rgb[y,x].astype(float)-expected),axis=1)))
            assert error<8,(i,n,error)
            observations.append(dict(preset=item['preset'],frame=18*i+n,correlation=correlation,median_rgb_error=error))
            if i==3:
                halo=(cv2.dilate(mask,np.ones((75,75),np.uint8))>0)&(cv2.dilate(mask,np.ones((15,15),np.uint8))==0)
                assert np.count_nonzero(halo & (rgb[:,:,0].astype(int)>rgb[:,:,1].astype(int)+20))>2000
            if i==4 and u==1:
                outside=cv2.dilate(mask,np.ones((51,51),np.uint8))==0
                assert np.count_nonzero(outside & (rgb.min(axis=2)>140))>200  # metal glints beyond the fill
            if i==0:
                # Enclosed counters must show the original plate, both dark and ungraded.
                _,labels,stats,_=cv2.connectedComponentsWithStats(255-mask)
                holes=np.zeros_like(mask)
                for j in range(1,len(stats)):
                    if stats[j,0]>0 and stats[j,1]>0:holes[labels==j]=255
                centers=cv2.erode(holes,np.ones((9,9),np.uint8))>0
                assert centers.sum()>100 and np.abs(rgb[centers].astype(float)-25).mean()<4
                chroma=rgb.max(axis=2).astype(float)-rgb.min(axis=2)
                rendered=chroma>38
                rendered[:100,:200]=False  # reference swatches
                assert np.count_nonzero(rendered & (mask>0))/np.count_nonzero(rendered | (mask>0))>.93
        if i<3:
            r,g,b=rgb.astype(int).transpose(2,0,1)
            green_pixels.append(int(((g>140)&(g>r+70)&(g>b+70)).sum()))
    cap.release()
    assert green_pixels[0]<10 and green_pixels[1]>400 and green_pixels[2]>2.5*green_pixels[1], green_pixels
    (tmp_path/'paint-check.json').write_text(json.dumps({'outline_pixels':green_pixels,'checks':observations},indent=2))

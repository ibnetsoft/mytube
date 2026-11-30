"""Bind the web editor's normalized artwork rectangles to editable native AE layers."""
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

PAGE_SIZE = (1920,1080)

def _number(value):
    return type(value) in (float, int) and math.isfinite(value)


def _valid_rect(rect):
    return (isinstance(rect, dict) and all(_number(rect.get(key)) for key in ('x','y','w','h'))
            and min(rect['x'], rect['y']) >= 0 and min(rect['w'], rect['h']) > 0
            and rect['x'] + rect['w'] <= 1.000001 and rect['y'] + rect['h'] <= 1.000001)


def validate(scene, motion):
    layout = scene['scene_panel_composition']
    duration = scene['end'] - scene['start']
    if (not isinstance(layout, dict) or type(layout.get('version')) is not int or layout['version'] != 1
            or motion['aspect'] not in ('16:9','9:16') or scene.get('source_kind') != 'image'
            or not scene.get('panel_source_asset_id') or scene['panel_source_asset_id'] != (scene.get('source') or {}).get('id')):
        raise ValueError('패널 구성의 원화 또는 화면 비율이 바뀌었습니다. 현재 원화로 다시 적용해 주세요.')
    panels = layout.get('panels')
    if not isinstance(panels, list) or not 1 <= len(panels) <= 6:
        raise ValueError('패널 구성에는 1~6개의 패널이 필요합니다.')
    seen = set()
    for p in panels:
        if (not isinstance(p, dict) or not isinstance(p.get('id'), str) or not p['id'] or p['id'] in seen
                or not isinstance(p.get('name'), str)
                or not _valid_rect(p.get('crop')) or not _valid_rect(p.get('frame'))
                or p.get('fit') not in ('contain','cover') or not _number(p.get('start')) or not 0 <= p['start'] < duration):
            raise ValueError('패널 영역, 화면 위치 또는 등장 시간이 씬 구간에 맞지 않습니다.')
        seen.add(p['id'])
    caption = layout.get('caption')
    if (not isinstance(caption, str) or len(caption) > 48 or any(ord(c)<32 for c in caption)
            or not _number(layout.get('captionStart')) or layout['captionStart'] < 0
            or (caption and layout['captionStart'] >= duration)):
        raise ValueError('패널 자막 문구와 등장 시간을 확인해 주세요.')
    return layout


def oriented_source(path, directory):
    """Crop coordinates describe browser-upright pixels, including camera JPEGs."""
    with Image.open(path) as image:
        if image.getexif().get(274, 1) == 1 and image.format in ('PNG','JPEG') and not getattr(image,'is_animated',False):
            return path
        target = directory / 'panel-upright-source.png'
        # Canvas.drawImage(HTMLImageElement) draws an animation's default/first image.
        image.seek(0)
        ImageOps.exif_transpose(image).convert('RGBA').save(target)
        return target


def _caption_art(text, size, directory):
    # Supersample only the trimmed lettering. Align the actual ink center to the
    # same screen anchor as the web canvas, including asymmetric font bearings.
    w,h = size
    sample = 3
    font_path = Path(__file__).resolve().parents[1] / 'auth-web/public/fonts/BlackHanSans-Regular.ttf'
    font = ImageFont.truetype(str(font_path), math.floor(h*.071+.5)*sample)
    # Measure the ink, rather than the advance box (which includes side bearings).
    mask, offset = font.getmask2(text, mode='L')
    bounds = mask.getbbox()
    if not bounds:
        raise ValueError('패널 자막에 표시할 글자가 필요합니다.')
    l,t,r,b = (bounds[0]+offset[0],bounds[1]+offset[1],bounds[2]+offset[0],bounds[3]+offset[1])
    radius = round(h*.009*sample/2)
    pad = radius+sample
    img = Image.new('RGBA',(r-l+pad*2,b-t+pad*2))
    ImageDraw.Draw(img).text((pad-l,pad-t),text,font=font,fill='white',stroke_width=radius,stroke_fill='#171b24')
    scale = min(1,w*.88*sample/(r-l))
    img = img.resize((max(1,round(img.width*scale/sample)), max(1,round(img.height/sample))),Image.Resampling.LANCZOS)
    path = directory / 'panel-caption.png'
    img.save(path)
    return str(path.resolve())


def bind(prepared, scene, motion, directory):
    layout = validate(scene,motion)
    plan = prepared['plan']
    runtime = {k:layout[k] for k in ('version','panels','caption','captionStart')}
    runtime['page_width'],runtime['page_height'] = PAGE_SIZE
    if layout['caption']:
        runtime['caption_file'] = _caption_art(layout['caption'], PAGE_SIZE, directory)
    plan['scene_panel_composition'] = runtime
    # The manual frame is the scene's camera. Automatic pan/zoom would move the
    # placed rectangles away from the exact positions authored on the web.
    plan['camera'] = [dict(t=t,x=.5,y=.5,scale=1,rotation=0,opacity=100) for t in (0,1)]
    plan['fit'] = 'contain'


def boundary_frame(source, entry, directory, fps, *, last, aspect):
    """Render the neighbor's actual first/last sample, using the regular native panel layer graph."""
    from ae_flat_scene import prepare
    from ae_media_utils import ffmpeg, run
    from ae_scene_production import _render_native
    from camera_speed_policy import editor_camera_keys

    duration = entry.get('duration')
    if not _number(duration) or not 0 < duration <= 3600 or fps not in (24,30):
        raise ValueError('패널 전환에 사용할 인접 씬의 확정 구간을 확인해 주세요.')
    scene = {'start':0,'end':duration,'source_kind':'image','source':entry['asset'],
             'panel_source_asset_id':entry['panel_source_asset_id'],'scene_panel_composition':entry['scene_panel_composition']}
    motion = {'fps':fps,'aspect':aspect}
    validate(scene,motion)
    directory.mkdir(parents=True,exist_ok=True)
    source = oriented_source(source,directory)
    # AE rounds fractional composition duration down; include the last displayed frame.
    frames = max(1,math.ceil(duration*fps-1e-7))
    render_span = max(.1,frames/fps)
    base = prepare(source,{**scene,'end':render_span},motion,{'fit':'contain','keys':editor_camera_keys('fixed'),'effects':[]})
    bind(base,scene,motion,directory)
    base['plan']['ae_playbook'] = 'scene_editor_ae/v1'
    native = _render_native(base,directory,render_span,only_frame=frames-1 if last else 0)
    png = directory/'panel-boundary.png'
    run([ffmpeg(),'-v','error','-y','-i',str(native),'-frames:v','1',str(png)])
    return png


def with_panels(script):
    marker = '    comp.layers.addSolid([0,0,0],"fade_backing",O.width,O.height,1,S.duration);'
    if script.count(marker) != 1:
        raise ValueError('AE 패널 원화 컴포지션 연결을 확인해 주세요.')
    return script.replace(marker, PANEL_JSX + marker.replace('[0,0,0]','[1,1,1]'))


PANEL_JSX = r'''
    var layout=P.scene_panel_composition;
    var PW=layout.page_width,PH=layout.page_height;
    var page=app.project.items.addComp("editor_panel_page",PW,PH,1,S.duration,S.fps);
    page.layers.addSolid([1,1,1],"white_page",PW,PH,1,S.duration);
    // The source precomp retains original resolution. Masks crop its pixels
    // before their shared, uniform screen transform; no precomp rounding.
    for(var pi=0;pi<layout.panels.length;pi++){
      var p=layout.panels[pi],r=p.crop,f=p.frame;
      var sw=r.w*W,sh=r.h*H,fw=f.w*PW,fh=f.h*PH;
      var scale=(p.fit==="cover"?Math.max:Math.min)(fw/sw,fh/sh);
      var cw=Math.min(sw,fw/scale),ch=Math.min(sh,fh/scale);
      var cx=(r.x+r.w*.5)*W,cy=(r.y+r.h*.5)*H;
      var px=(f.x+f.w*.5)*PW,py=(f.y+f.h*.5)*PH;
      var layer=page.layers.add(source); layer.name="panel_"+(pi+1)+"_"+p.name;
      var tr=layer.property("ADBE Transform Group");
      tr.property("ADBE Anchor Point").setValue([cx,cy]);
      tr.property("ADBE Scale").setValue([scale*100,scale*100]);
      var mask=layer.property("ADBE Mask Parade").addProperty("ADBE Mask Atom");
      var shape=new Shape();
      shape.vertices=[[cx-cw/2,cy-ch/2],[cx+cw/2,cy-ch/2],[cx+cw/2,cy+ch/2],[cx-cw/2,cy+ch/2]];
      shape.inTangents=[[0,0],[0,0],[0,0],[0,0]];shape.outTangents=shape.inTangents;shape.closed=true;
      mask.property("ADBE Mask Shape").setValue(shape);
      var pos=tr.property("ADBE Position"),op=tr.property("ADBE Opacity");
      if(p.start>0){
        op.setValueAtTime(p.start,0);op.setValueAtTime(p.start+.18,100);linear(op);
        pos.setValueAtTime(p.start,[px,py+PH*.014]);pos.setValueAtTime(p.start+.18,[px,py]);linear(pos);
      }else{pos.setValue([px,py]);}
    }
    if(layout.caption_file){
      var title=page.layers.add(app.project.importFile(new ImportOptions(new File(layout.caption_file))));
      title.name="panel_caption_"+layout.caption;title.outPoint=S.duration;
      var tt=title.property("ADBE Transform Group"),alpha=tt.property("ADBE Opacity");
      tt.property("ADBE Position").setValue([PW*.5,PH*.855]);
      alpha.setValueAtTime(layout.captionStart,0);alpha.setValueAtTime(layout.captionStart+.14,100);linear(alpha);
    }
    source=page;W=PW;H=PH;
'''

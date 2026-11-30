"""AE overlay for the frame-relative text design frozen by the scene editor."""
import math
import re


def validate_editor_paint(items):
    """A customized saved item must carry its resolved glyph paint before AE starts."""
    def color(value):
        return isinstance(value, str) and re.fullmatch(r'#[0-9a-fA-F]{6}',value)
    def point(value):
        return isinstance(value,list) and len(value)==2 and all(type(x) in (int,float) and math.isfinite(x) for x in value)
    for item in items:
        if not any(k in item for k in ('outline','gradient','fillMode')):
            continue
        paint=item.get('paint') or []
        faces=[p for p in paint if p.get('role')=='glyph-fill']
        outlines=[p for p in paint if p.get('role')=='glyph-outline']
        if (not item.get('vector') or not item.get('paths') or len(faces)!=1 or not color(faces[0].get('fill'))
                or len(outlines)>1 or any(p.get('gradient') for p in paint if p is not faces[0])):
            raise ValueError('효과 글자 채움에 사용할 저장된 글자 윤곽을 확인해 주세요.')
        if outlines and (not color(outlines[0].get('stroke')) or type(outlines[0].get('width')) not in (int,float)
                         or not 1<=outlines[0]['width']<=40):
            raise ValueError('효과 글자의 외곽선 색상과 두께를 확인해 주세요.')
        if 'outline' in item and bool(outlines) != item['outline']['enabled']:
            raise ValueError('저장된 외곽선과 표시 설정이 서로 다릅니다.')
        gradient = faces[0].get('gradient')
        if ('gradient' in item) != bool(gradient) or (gradient and (not color(gradient.get('endColor'))
                or not point(gradient.get('start')) or not point(gradient.get('end')) or gradient['start']==gradient['end'])):
            raise ValueError('효과 글자의 그라데이션 색상과 방향을 확인해 주세요.')


EDITOR_TYPOGRAPHY_JSX = r'''
function renderEditorTypography(comp) {
  var items=(P.editor_typography||{}).items||[], W=O.width,H=O.height;
  function rgb(hex){
    return [parseInt(hex.substr(1,2),16)/255,parseInt(hex.substr(3,2),16)/255,parseInt(hex.substr(5,2),16)/255];
  }
  function shapeLayer(paths, color, stroke, width, offset, target) {
    var layer=(target||comp).layers.addShape();
    var container=layer.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group");
    var group=container.property("ADBE Vectors Group");
    for(var j=0;j<paths.length;j++){
      var shape=new Shape(), zeros=[];
      for(var n=0;n<paths[j].length;n++)zeros.push([0,0]);
      shape.vertices=paths[j];shape.inTangents=zeros;shape.outTangents=zeros;shape.closed=true;
      group.addProperty("ADBE Vector Shape - Group").property("ADBE Vector Shape").setValue(shape);
    }
    if(color){
      var fill=group.addProperty("ADBE Vector Graphic - Fill");
      fill.property("ADBE Vector Fill Color").setValue(color);
      fill.property("ADBE Vector Fill Rule").setValue(2);
    }
    if(stroke&&width){
      var border=group.addProperty("ADBE Vector Graphic - Stroke");
      border.property("ADBE Vector Stroke Color").setValue(stroke);
      border.property("ADBE Vector Stroke Width").setValue(width);
      border.property("ADBE Vector Stroke Line Join").setValue(2);
    }
    if(offset)container.property("ADBE Vector Transform Group").property("ADBE Vector Position").setValue(offset);
    return layer;
  }
  function applyGlyphRamp(local,matte,origin,paint) {
    var g=paint.gradient;
    function point(p){return p instanceof Array && p.length===2 &&
      typeof p[0]==="number" && isFinite(p[0]) && typeof p[1]==="number" && isFinite(p[1]);}
    if(paint.role!=="glyph-fill" || !/^#[0-9a-f]{6}$/i.test(paint.fill) ||
       !/^#[0-9a-f]{6}$/i.test(g.endColor) || !point(g.start) || !point(g.end) ||
       (g.start[0]===g.end[0] && g.start[1]===g.end[1]))throw new Error("Invalid glyph gradient");
    var solid=local.layers.addSolid([1,1,1],"glyph_gradient",local.width,local.height,1,S.duration);
    var ramp=sceneFx(solid,"ADBE Ramp");
    ramp.property(1).setValue([origin[0]+g.start[0],origin[1]+g.start[1]]);
    ramp.property(2).setValue(rgb(paint.fill));
    ramp.property(3).setValue([origin[0]+g.end[0],origin[1]+g.end[1]]);
    ramp.property(4).setValue(rgb(g.endColor));
    matte.moveBefore(solid);
    solid.trackMatteType=TrackMatteType.ALPHA;
  }
  function glyphCompLayer(local,origin,target){
    var layer=(target||comp).layers.add(local);
    layer.property("ADBE Transform Group").property("ADBE Anchor Point").setValue(origin);
    return layer;
  }
  function gradientGlyph(paths,paint,name,target) {
    // Both the matte and ramp are in glyph-local coordinates, before the outer motion/rotation.
    var local=app.project.items.addComp(name+"_glyph",16,16,1,S.duration,S.fps);
    var matte=shapeLayer(paths,[1,1,1],null,0,null,local);
    matte.name="glyph_alpha";
    var rect=matte.sourceRectAtTime(0,false), pad=2;
    local.width=Math.max(4,Math.ceil(rect.width)+pad*2);
    local.height=Math.max(4,Math.ceil(rect.height)+pad*2);
    var origin=[pad-rect.left,pad-rect.top],tr=matte.property("ADBE Transform Group");
    tr.property("ADBE Anchor Point").setValue([0,0]);
    tr.property("ADBE Position").setValue(origin);
    applyGlyphRamp(local,matte,origin,paint);
    return glyphCompLayer(local,origin,target);
  }
  function paintGroup(item,name) {
    var left=0,top=0,right=0,bottom=0;
    for(var i=0;i<item.paint.length;i++){
      var p=item.paint[i],paths=p.paths||item.paths,d=p.offset||[0,0];
      var pad=3+(p.width||0)/2+4*(p.blur||0);
      for(var j=0;j<paths.length;j++)for(var k=0;k<paths[j].length;k++){
        var v=paths[j][k],x=v[0]+d[0],y=v[1]+d[1];
        left=Math.min(left,x-pad);right=Math.max(right,x+pad);
        top=Math.min(top,y-pad);bottom=Math.max(bottom,y+pad);
      }
    }
    var local=app.project.items.addComp(name,Math.max(4,Math.ceil(right-left)),
      Math.max(4,Math.ceil(bottom-top)),1,S.duration,S.fps);
    return {comp:local,origin:[-left,-top]};
  }
  function editableInk(item,name) {
    var fill=null,border=null;
    for(var i=0;i<item.paint.length;i++){
      if(item.paint[i].role==="glyph-fill")fill=item.paint[i];
      else if(item.paint[i].role==="glyph-outline")border=item.paint[i];
      else throw new Error("Unexpected native ink paint layer");
    }
    if(!fill)throw new Error("Missing native ink fill");
    var left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
    for(var k=0;k<item.paths.length;k++)for(var j=0;j<item.paths[k].length;j++){
      var pt=item.paths[k][j];left=Math.min(left,pt[0]);right=Math.max(right,pt[0]);
      top=Math.min(top,pt[1]);bottom=Math.max(bottom,pt[1]);
    }
    var pad=Math.ceil(border?border.width:0)+4,origin=[pad-left,pad-top];
    var local=app.project.items.addComp(name+"_ink",Math.ceil(right-left)+2*pad,
      Math.ceil(bottom-top)+2*pad,1,S.duration,S.fps);
    var text=local.layers.addText(item.text);text.name="editable_ink";
    var prop=text.property("ADBE Text Properties").property("ADBE Text Document"),doc=prop.value;
    doc.font="BlackHanSans-Regular";doc.fontSize=Math.min(235,560/Math.max(2,String(item.text).length));
    doc.justification=ParagraphJustification.CENTER_JUSTIFY;
    doc.applyFill=true;doc.fillColor=rgb(fill.fill);doc.applyStroke=false;prop.setValue(doc);
    if(prop.value.font!=="BlackHanSans-Regular")throw new Error("Missing Black Han Sans display font for editor typography");
    var r=text.sourceRectAtTime(0,false),tr=text.property("ADBE Transform Group");
    if(r.width<=0||r.height<=0)throw new Error("Empty native ink glyph");
    var sx=(right-left)/r.width,sy=(bottom-top)/r.height;
    tr.property("ADBE Anchor Point").setValue([r.left+r.width/2,r.top+r.height/2]);
    tr.property("ADBE Position").setValue([pad+(right-left)/2,pad+(bottom-top)/2]);
    tr.property("ADBE Scale").setValue([100*sx,100*sy]);
    var matte=text;
    if(border){
      if(fill.gradient){
        matte=text.duplicate();matte.name="glyph_alpha";
        // Keep the matte linked when the user edits the native AE text layer.
        matte.property("ADBE Text Properties").property("ADBE Text Document").expression=
          'thisComp.layer("editable_ink").text.sourceText.toString();';
      }
      doc=prop.value;doc.applyFill=!fill.gradient;doc.applyStroke=true;doc.strokeOverFill=false;
      doc.strokeWidth=border.width/((sx+sy)/2);doc.strokeColor=rgb(border.stroke);prop.setValue(doc);
    }
    if(fill.gradient)applyGlyphRamp(local,matte,origin,fill);
    return glyphCompLayer(local,origin);
  }
  function renderLayer(item, halo) {
    var layer,color=halo?[1,.10,.17]:rgb(item.color),stroke=halo?[1,.10,.17]:item.preset==="brush_glow"?[1,.96,.93]:[.09,.07,.10];
    if(item.vector) {
      layer=shapeLayer(item.paths,color,stroke,halo?22:6);
    } else {
      layer=comp.layers.addText(item.text);
      var prop=layer.property("ADBE Text Properties").property("ADBE Text Document"),doc=prop.value;
      doc.font="BlackHanSans-Regular";doc.fontSize=Math.min(235,560/Math.max(2,String(item.text).length));
      doc.justification=ParagraphJustification.CENTER_JUSTIFY;
      doc.applyFill=true;doc.fillColor=color;doc.applyStroke=true;doc.strokeColor=stroke;
      doc.strokeWidth=halo?26:item.preset==="brush_glow"?8:12;doc.strokeOverFill=false;prop.setValue(doc);
      if(prop.value.font!=="BlackHanSans-Regular")throw new Error("Missing Black Han Sans display font for editor typography");
      var r=layer.sourceRectAtTime(0,false);
      layer.property("ADBE Transform Group").property("ADBE Anchor Point").setValue([r.left+r.width/2,r.top+r.height/2]);
    }
    if(halo) {
      var blur=sceneFx(layer,"ADBE Gaussian Blur 2");
      blur.property(1).setValue(16*W/1920);
    }
    return layer;
  }
  function animateLayer(layer,item,peak) {
    var tr=layer.property("ADBE Transform Group"),begin=item.start,entry=begin+item.entry,end=begin+item.duration;
    var position=tr.property("ADBE Position"),size=tr.property("ADBE Scale"),opacity=tr.property("ADBE Opacity");
    var x=item.x*W,y=item.y*H,k=100*item.scale*W/1920;
    position.setValueAtTime(begin,[x+item.offset[0]*W/1920,y+item.offset[1]*H/1080]);
    position.setValueAtTime(entry,[x,y]);linear(position);
    size.setValueAtTime(begin,[k*.90,k*.90]);size.setValueAtTime(entry,[k,k]);linear(size);
    tr.property("ADBE Rotate Z").setValue(item.angle);
    opacity.setValueAtTime(begin,0);opacity.setValueAtTime(entry,peak);
    opacity.setValueAtTime(end-item.fade,peak);opacity.setValueAtTime(end,0);linear(opacity);
    layer.inPoint=begin;layer.outPoint=end;
  }
  for(var i=0;i<items.length;i++){
    var item=items[i];
    if(item.paint&&item.vector){
      if(item.preset==="ink"){
        var ink=editableInk(item,"editor_effect_ink_"+i);
        ink.name="editor_effect_ink_"+i;animateLayer(ink,item,100);
        continue;
      }
      // SVG fades the completed glyph, border and decoration together. Applying
      // opacity to each overlapping layer would leak border color through the face.
      var group=(item.outline||item.gradient||item.fillMode==="solid")?paintGroup(item,"editor_paint_"+i):null;
      var target=group?group.comp:comp;
      for(var k=0;k<item.paint.length;k++){
        var paint=item.paint[k];
        var name="editor_effect_"+item.preset+"_"+i+"_"+k;
        var layer=paint.gradient?gradientGlyph(paint.paths||item.paths,paint,name,target):
          shapeLayer(paint.paths||item.paths,paint.fill?rgb(paint.fill):null,
                     paint.stroke?rgb(paint.stroke):null,paint.width,paint.offset,target);
        if(paint.blur)sceneFx(layer,"ADBE Gaussian Blur 2").property(1).setValue(paint.blur*(group?1:W/1920));
        layer.name=name;
        var opacity=(paint.opacity===undefined?1:paint.opacity)*100;
        if(group){
          var t=layer.property("ADBE Transform Group");
          t.property("ADBE Position").setValue(group.origin);
          t.property("ADBE Opacity").setValue(opacity);
        }else animateLayer(layer,item,opacity);
      }
      if(group)animateLayer(glyphCompLayer(group.comp,group.origin),item,100);
      continue;
    }
    if(item.preset==="brush_glow"){
      var halo=renderLayer(item,true);halo.name="editor_effect_glow_"+i;animateLayer(halo,item,88);
    }
    var layer=renderLayer(item,false);layer.name="editor_effect_text_"+i;animateLayer(layer,item,100);
  }
}
renderEditorTypography(comp);
'''

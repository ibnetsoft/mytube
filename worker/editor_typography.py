"""AE overlay for the frame-relative text design frozen by the scene editor."""
EDITOR_TYPOGRAPHY_JSX = r'''
function renderEditorTypography(comp) {
  var items=(P.editor_typography||{}).items||[], W=O.width,H=O.height;
  function rgb(hex){
    return [parseInt(hex.substr(1,2),16)/255,parseInt(hex.substr(3,2),16)/255,parseInt(hex.substr(5,2),16)/255];
  }
  function shapeLayer(paths, color, stroke, width, offset) {
    var layer=comp.layers.addShape();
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
      for(var k=0;k<item.paint.length;k++){
        var paint=item.paint[k];
        var layer=shapeLayer(paint.paths||item.paths,paint.fill?rgb(paint.fill):null,
          paint.stroke?rgb(paint.stroke):null,paint.width,paint.offset);
        if(paint.blur)sceneFx(layer,"ADBE Gaussian Blur 2").property(1).setValue(paint.blur*W/1920);
        layer.name="editor_effect_"+item.preset+"_"+i+"_"+k;
        animateLayer(layer,item,(paint.opacity===undefined?1:paint.opacity)*100);
      }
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

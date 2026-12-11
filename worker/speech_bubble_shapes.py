"""One raster layer per bubble; editable source text remains in the job plan."""
BUBBLE_JSX = r'''
function renderPresetBubbles(comp) {
 var cues=(P.speech_bubbles||{}).bubbles||[],W=O.width,H=O.height;
 for(var i=0;i<cues.length;i++){
  var c=cues[i],image=c.bubble_image;
  if(!image||image.contract!=='bubble_png/v1')throw new Error('Missing speech bubble PNG');
  var footage=app.project.importFile(new ImportOptions(new File(image.file)));
  var layer=comp.layers.add(footage);layer.name='bubble_png_'+c.style+'_'+i;
  layer.property('Anchor Point').setValue([0,0]);layer.property('Position').setValue(image.origin);
  var tracking=c.tracking||[],position=layer.property('Position');
  for(var ti=0;ti<tracking.length;ti++){
   var sample=tracking[ti],offset=sample.offset;
   position.setValueAtTime(sample.at_seconds,[image.origin[0]+offset[0]*W,image.origin[1]+offset[1]*H]);
   position.setInterpolationTypeAtKey(position.numKeys,KeyframeInterpolationType.LINEAR,KeyframeInterpolationType.LINEAR);
  }
  layer.inPoint=c.start_seconds;layer.outPoint=c.end_seconds;
  var op=layer.property('Opacity'),fade=Math.min(.08,(c.end_seconds-c.start_seconds)/4);
  op.setValueAtTime(c.start_seconds,0);op.setValueAtTime(c.start_seconds+fade,100);
  op.setValueAtTime(c.end_seconds-fade,100);op.setValueAtTime(c.end_seconds,0);
 }
}
renderPresetBubbles(comp);
'''

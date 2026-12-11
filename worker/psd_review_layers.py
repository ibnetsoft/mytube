"""Export source-bound PSD review states, preserving native merged pixels outside real layer alpha."""
from pathlib import Path
import hashlib,json
from PIL import Image,ImageChops

CONTRACT='psd_review_layers/v1'
def sha(path):return hashlib.sha256(Path(path).read_bytes()).hexdigest()
def layer_at(psd,identity):
 current=psd
 for n in identity.strip('/').split('/'):current=current[int(n)]
 return current
def layer_mask(layer,box):
 # These masks come from actual PSD channels; there is no generated or automatic foreground matte.
 image=layer.composite(viewport=box) if layer.is_group() else layer.topil()
 mask=Image.new('L',(box[2]-box[0],box[3]-box[1]))
 if image is None:return mask
 image=image.convert('RGBA')
 if layer.is_group():mask.paste(image.getchannel('A'),(0,0))
 else:mask.paste(image.getchannel('A'),(layer.left-box[0],layer.top-box[1]))
 return mask
def export_cut(psd,source,box,out,groups):
 import numpy as np
 source=Path(source);out=Path(out);out.mkdir(parents=True,exist_ok=True);box=tuple(box)
 if len(box)!=4 or min(box[:2])<0 or box[2]>psd.width or box[3]>psd.height or box[2]<=box[0] or box[3]<=box[1]:raise ValueError('Cut must stay inside actual PSD document')
 with Image.open(source) as merged:reference=merged.convert('RGB').crop(box)
 reference.save(out/'reference.png')
 roles=[];union=Image.new('L',reference.size)
 for group in groups:
  layers=[layer_at(psd,p) for p in group['paths']];mask=Image.new('L',reference.size)
  for layer in layers:mask=ImageChops.lighter(mask,layer_mask(layer,box))
  binary=mask.point(lambda p:255 if p>0 else 0)
  ratio=float(np.count_nonzero(np.asarray(binary)))/(binary.width*binary.height)
  if group['kind']=='text' and ratio>.38:raise ValueError('Text group alpha is too broad; inspect its actual contents')
  if not ratio:continue
  union=ImageChops.lighter(union,binary)
  roles.append({**group,'objects':layers,'mask':binary,'alpha_ratio':ratio})
 union.save(out/'reviewed-source-alpha.png')
 hidden={id(l) for r in roles for l in r['objects']}
 def composite_without(hidden_ids):
  return psd.composite(viewport=box,force=True,layer_filter=lambda l:l.is_visible() and id(l) not in hidden_ids).convert('RGB')
 if roles:
  under=composite_without(hidden);base=Image.composite(under,reference,union)
 else:base=reference.copy()
 base.save(out/'base.png');stages=[]
 for i,role in enumerate(roles):
  hidden-=set(map(id,role['objects']))
  # At the full final state restore the original Photoshop merged pixels exactly.
  state=reference if i==len(roles)-1 else Image.composite(composite_without(hidden),reference,union)
  patch=state.convert('RGBA');patch.putalpha(union);path=out/(role['name']+'.png');patch.save(path)
  stages.append({'name':role['name'],'kind':role['kind'],'source_paths':role['paths'],'alpha_ratio':role['alpha_ratio'],'file':str(path.resolve()),'sha256':sha(path)})
 rebuilt=base.convert('RGBA')
 for stage in stages:
  with Image.open(stage['file']) as p:rebuilt=Image.alpha_composite(rebuilt,p)
 difference=np.abs(np.asarray(reference).astype('int16')-np.asarray(rebuilt.convert('RGB')).astype('int16'))
 error=int(difference.max())
 if error:raise ValueError('Fully revealed PSD state does not match original merged pixels')
 receipt={'contract':CONTRACT,'source':str(source),'source_sha256':sha(source),'document_size':[psd.width,psd.height],'crop':list(box),'reference':str((out/'reference.png').resolve()),'reference_sha256':sha(out/'reference.png'),'base':str((out/'base.png').resolve()),'base_sha256':sha(out/'base.png'),'stages':stages,'native_reconstruction_max_channel_error':error,'source_alpha_policy':'actual_psd_channels_only','character_travel':False}
 (out/'package.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf-8')
 return receipt

def export_balloon(psd,source,body_path,letter_path,seed,out):
 """Select a connected balloon in a genuine PSD alpha channel, never an art foreground matte."""
 import numpy as np
 from scipy.ndimage import label,find_objects
 body=layer_at(psd,body_path);letters=layer_at(psd,letter_path)
 box=tuple(body.bbox);alpha=layer_mask(body,box);labels,count=label(np.asarray(alpha)>0)
 x,y=seed[0]-box[0],seed[1]-box[1]
 if not 0<=x<alpha.width or not 0<=y<alpha.height:raise ValueError('Balloon seed is outside actual PSD layer')
 identity=int(labels[y,x])
 if not identity:raise ValueError('Balloon seed does not touch actual body alpha')
 selected=labels==identity;ys,xs=np.where(selected);crop=(int(xs.min()),int(ys.min()),int(xs.max()+1),int(ys.max()+1))
 if crop[0]==0 or crop[1]==0 or crop[2]==alpha.width or crop[3]==alpha.height:
  # A component may legitimately touch its layer bbox; this is a whole-layer alpha, not a guessed crop.
  pass
 doc=(crop[0]+box[0],crop[1]+box[1],crop[2]+box[0],crop[3]+box[1]);mask=Image.fromarray(np.where(selected,np.asarray(alpha),0).astype('uint8')).crop(crop)
 body_img=body.composite(viewport=doc) if body.is_group() else body.topil().convert('RGBA').crop((doc[0]-body.left,doc[1]-body.top,doc[2]-body.left,doc[3]-body.top))
 text_img=letters.composite(viewport=doc) if letters.is_group() else letters.topil().convert('RGBA').crop((doc[0]-letters.left,doc[1]-letters.top,doc[2]-letters.left,doc[3]-letters.top))
 result=Image.alpha_composite(body_img.convert('RGBA'),text_img.convert('RGBA'));result.putalpha(mask)
 out=Path(out);out.parent.mkdir(parents=True,exist_ok=True);result.save(out)
 receipt={'contract':CONTRACT,'kind':'original_balloon_component','source':str(source),'source_sha256':sha(source),'body_path':body_path,'letter_path':letter_path,'seed':seed,'document_crop':list(doc),'file':str(out.resolve()),'sha256':sha(out),'alpha_origin':'actual PSD body component; original PSD letters'}
 out.with_suffix('.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf-8');return receipt

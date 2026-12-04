"""Technical test artwork only. Never approves or overwrites production artwork."""
from pathlib import Path
import json,sys,hashlib
from PIL import Image,ImageDraw
root=Path(__file__).resolve().parents[1]
def main():
 out=Path(sys.argv[1]).resolve();out.mkdir(parents=True,exist_ok=True);old=root/'output/air-motion-004-20261204';p=json.loads((old/'preparation.json').read_text(encoding='utf-8'));size=(960,540)
 original=Image.open(p['source']).convert('RGBA');plate=original.copy();alpha=Image.new('L',size);ImageDraw.Draw(alpha).ellipse((320,80,640,475),fill=255);plate.putalpha(alpha);plate.save(out/'plate.png')
 char=plate.copy();regions=[]
 for name,box,color in [('hair',(320,105,355,185),'#9440d0'),('cloth',(600,365,635,445),'#e68b26')]:
  layer=Image.new('RGBA',size);draw=ImageDraw.Draw(layer);draw.rectangle((box[0],box[1],box[2]-1,box[3]-1),fill=color);mask=Image.new('RGBA',size);ImageDraw.Draw(mask).rectangle((box[0],box[1],box[2]-1,box[3]-1),fill='white');layer.save(out/(name+'.png'));mask.save(out/(name+'-mask.png'));char.alpha_composite(layer)
  regions.append({'role':name,'box':box,'anchor':[(box[0]+box[2])/2/960,box[1]/540],'polygon':[[box[0]/960,box[1]/540],[box[2]/960,box[1]/540],[box[2]/960,box[3]/540],[box[0]/960,box[3]/540]]})
 char.save(out/'character-reference.png')
 for name,color in [('background-a','#233143'),('background-b','#273d50')]:
  im=Image.new('RGBA',size,color);d=ImageDraw.Draw(im);d.text((20,20),'MOTION-005 TECHNICAL FIXTURE / NOT APPROVED PRODUCTION ART',fill='white');d.text((20,45),name,fill='white');im.save(out/(name+'.png'))
 fg=Image.new('RGBA',size);ImageDraw.Draw(fg).rectangle((500,300,549,419),fill='#287c50');fg.save(out/'foreground.png')
 manifest={'qualification':'technical_fixture','approvedProductionArtwork':False,'sourceOriginal':p['source'],'voice':p['voice'],'regions':regions,'files':{f.stem:{'path':str(f),'sha256':hashlib.sha256(f.read_bytes()).hexdigest()}for f in out.glob('*.png')},'newPaidGeneration':0,'newTts':0}
 (out/'fixture.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8');print('Prepared unapproved technical geometry fixture; originals unchanged')
if __name__=='__main__':main()

"""Native source-bound PSD review film composition for the platform and supervised production."""
from pathlib import Path
import hashlib,json,subprocess,time,math,re
from PIL import Image
def digest(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def validate_film(p):
 if p.get('contract') not in ('psd_review_film/v1','psd_review_film/v2') or p.get('fps')!=24 or type(p.get('duration')) not in (int,float) or not math.isfinite(p['duration']) or not 1<=p['duration']<=600 or abs(p['duration']*24-round(p['duration']*24))>1e-6 or (p['contract']=='psd_review_film/v1' and p['duration']!=180):raise ValueError('Frozen reviewed film clock required')
 cursor=0
 for s in p['shots']:
  if any(type(s.get(k)) not in (int,float) or not math.isfinite(s[k]) for k in ('start','end')):raise ValueError('Film shot clock must be finite')
  if abs(s['start']-cursor)>1e-6 or s['end']<=cursor or s['end']-cursor<.25:raise ValueError('Film shots must be contiguous and readable')
  for q in s['panels']:
   if q['asset'] not in p['assets'] or len(q['frame'])!=4 or not all(isinstance(n,(int,float)) and math.isfinite(n) for n in q['frame']) or min(q['frame'])<0 or min(q['frame'][2:])<=0 or q['frame'][0]+q['frame'][2]>1.001 or q['frame'][1]+q['frame'][3]>1.001:raise ValueError('Invalid source panel')
   asset=p['assets'][q['asset']]
   reveal=q.get('reveal',0)
   if type(reveal) not in (int,float) or not math.isfinite(reveal) or not 0<=reveal<1:raise ValueError('Invalid panel reveal clock')
   media=asset.get('media')
   if media:
    if media.get('kind')!='video' or media.get('fps')!=24 or type(media.get('frames')) is not int or media['frames']<1 or asset.get('stages'):raise ValueError('Verified 24fps intermediate video required')
    offset=q.get('source_start_frame',0)
    needed=round((s['end']-s['start'])*(1-q.get('reveal',0))*24)
    if type(offset) is not int or offset<0 or offset+needed>media['frames']:raise ValueError('Intermediate video does not cover normal-speed panel interval')
   elif 'source_start_frame' in q:raise ValueError('Video offset on still source')
   if ('pan_from' in q)!=('pan_to' in q):raise ValueError('Camera pan requires both source anchors')
   if 'pan_from' in q:
    for anchor in (q['pan_from'],q['pan_to']):
     if not isinstance(anchor,list) or len(anchor)!=2 or not all(type(n) in (int,float) and math.isfinite(n) and 0<=n<=1 for n in anchor):raise ValueError('Invalid source camera anchor')
    window=q.get('camera_window',[0,1])
    if not isinstance(window,list) or len(window)!=2 or not all(type(n) in (int,float) and math.isfinite(n) for n in window) or not 0<=window[0]<window[1]<=1:raise ValueError('Invalid camera motion window')
   hidden=False;previous=0
   for state in p['assets'][q['asset']].get('stages',[]):
    at=q.get('stages',{}).get(state['name'])
    if at is None:hidden=True;continue
    if hidden or not isinstance(at,(int,float)) or not math.isfinite(at) or not previous<=at<1:raise ValueError('Cumulative PSD stages would leak a future reveal')
    previous=at
  cursor=s['end']
 if abs(cursor-p['duration'])>1e-6:raise ValueError('Film must cover exactly the frozen duration')
 sources={}
 for a in p['assets'].values():
  if digest(a['file'])!=a['sha256']:raise ValueError('Prepared original file changed')
  if a.get('source'):sources[a['source']]=a['source_sha256']
  for stage in a.get('stages',[]):
   if digest(stage['file'])!=stage['sha256']:raise ValueError('Prepared PSD stage changed')
  if a.get('background') and digest(a['background']['file'])!=a['background']['sha256']:raise ValueError('Actual background changed')
 for path,sha in sources.items():
  if digest(path)!=sha:raise ValueError('Registered PSD original changed')
 if digest(p['audio'])!=p['audio_sha256']:raise ValueError('Final voice/mix clock changed')
 if p.get('source_text'):
  from worker.webtoon_source_text import validate_source_text
  validate_source_text(p['source_text'],p['subtitles'],{a.get('source_id',a.get('source')):a.get('source_sha256') for a in p['assets'].values() if a.get('source')})
 return p
def film_name(film):
 return 'Saint_Review_180' if film['contract']=='psd_review_film/v1' else 'PSD_Review_'+str(round(film['duration']*film['fps']))+'frames'

def verify_video_assets(film,ffmpeg):
 """Decode real intermediates before native composition; a declared frame count is not evidence."""
 receipts=[]
 for key,asset in film['assets'].items():
  if not asset.get('media'):continue
  checked=subprocess.run([str(ffmpeg),'-hide_banner','-nostdin','-i',str(asset['file']),'-map','0:v:0','-an','-f','null','-','-progress','pipe:1'],capture_output=True,text=True,timeout=600,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
  counts=re.findall(r'^frame=(\d+)',checked.stdout,re.M)
  geometry=re.search(r'Video: [^\r\n]*?(\d{2,5})x(\d{2,5})[^\r\n]*?, ([\d.]+) fps',checked.stderr)
  errors=re.search(r'Error|Invalid|corrupt|failed',checked.stderr,re.I)
  if checked.returncode or errors or not counts or int(counts[-1])!=asset['media']['frames'] or not geometry or [int(geometry[1]),int(geometry[2])]!=[asset['width'],asset['height']] or abs(float(geometry[3])-24)>1e-6:raise ValueError('Actual intermediate video decode/geometry/frame clock mismatch: '+key)
  receipts.append({'asset':key,'sha256':digest(asset['file']),'frames':int(counts[-1]),'fps':24,'width':int(geometry[1]),'height':int(geometry[2]),'audio_policy':'all intermediate audio disabled; frozen master used once'})
 return receipts

def write_project(film,directory,samples=True):
 validate_film(film);directory=Path(directory);directory.mkdir(parents=True,exist_ok=True)
 frozen=json.dumps(film,ensure_ascii=True,sort_keys=True);receipt=directory/'frozen-film.json'
 if receipt.exists() and receipt.read_text(encoding='utf-8')!=frozen:raise ValueError('Preserve existing film; use a new version directory')
 if not receipt.exists() and (directory/(film_name(film)+'.aep')).exists():raise ValueError('Existing project has no frozen input receipt; do not silently reuse it')
 receipt.write_text(frozen,encoding='utf-8')
 data={**film,'composition':film_name(film).upper() if film['contract']=='psd_review_film/v1' else film_name(film),'project':str((directory/(film_name(film)+'.aep')).resolve()),'native':str((directory/'native.avi').resolve()),'status':str((directory/'compose.status.txt').resolve()),'sample_directory':str((directory/'samples').resolve()),'samples':[p*film['duration'] for p in (.04,.15,.28,.4,.55,.7,.82,.9,.96)] if samples else []}
 (directory/'samples').mkdir(exist_ok=True)
 jsx=directory/'compose.jsx';jsx.write_text('var P='+json.dumps(data,ensure_ascii=True)+';\n'+JSX,encoding='utf-8')
 return jsx,Path(data['project']),Path(data['native'])
def produce(film,directory,compose_only=False):
 from worker.webtoon_review import run_isolated_script
 from worker.adobe_tools import find_afterfx,find_aerender
 from worker.motion_runtime import executable
 import os,shutil
 def ffmpeg():
  bundled=executable('ffmpeg')
  if bundled:return bundled
  host=os.getenv('FFMPEG_PATH') or shutil.which('ffmpeg')
  if host:return host
  import imageio_ffmpeg
  return imageio_ffmpeg.get_ffmpeg_exe()
 directory=Path(directory).resolve();validate_film(film)
 videos=verify_video_assets(film,ffmpeg())
 jsx,project,native=write_project(film,directory,samples=False)
 (directory/'intermediate-video-receipt.json').write_text(json.dumps(videos,indent=2),encoding='utf-8')
 afterfx=find_afterfx();aerender=find_aerender()
 if not afterfx or not aerender:raise ValueError('Installed native AE runtime required')
 if afterfx.suffix.lower()=='.com' and afterfx.with_suffix('.exe').is_file():afterfx=afterfx.with_suffix('.exe')
 if not project.exists() or not jsx.with_suffix('.status.txt').exists():run_isolated_script(afterfx,jsx,project,timeout=600)
 if compose_only:return project
 log=directory/'aerender.log'
 from worker.ae_region_motion import rendered_media
 existing=[p for p in directory.glob('native.*') if p.suffix.lower() in ('.avi','.mp4','.mov','.mxf') and p.stat().st_size>0]
 if not existing:
  with log.open('w',encoding='utf-8') as stream:
   result=subprocess.run([str(aerender),'-project',str(project),'-comp',film_name(film).upper() if film['contract']=='psd_review_film/v1' else film_name(film),'-s','0','-e',str(round(film['duration']*film['fps'])-1),'-output',str(native)],stdout=stream,stderr=subprocess.STDOUT,timeout=1800,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
  if result.returncode:raise ValueError('Native film render failed: '+log.read_text(encoding='utf-8',errors='replace')[-1600:])
 native=rendered_media(native)
 output=directory/'picture.mp4'
 result=subprocess.run([ffmpeg(),'-v','error','-y','-i',str(native),'-an','-frames:v',str(round(film['duration']*film['fps'])),'-r','24','-c:v','libx264','-crf','18','-preset','fast','-pix_fmt','yuv420p','-movflags','+faststart',str(output)],capture_output=True,timeout=600,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
 if result.returncode:raise ValueError('Native picture encoding failed: '+result.stderr.decode(errors='replace')[-1000:])
 checked=subprocess.run([ffmpeg(),'-v','error','-i',str(output),'-map','0:v:0','-f','null','-','-progress','pipe:1'],capture_output=True,text=True,timeout=600,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
 counts=re.findall(r'^frame=(\d+)',checked.stdout,re.M)
 if checked.returncode or checked.stderr.strip() or not counts or int(counts[-1])!=round(film['duration']*film['fps']):raise ValueError('Actual film frame-count/decode verification failed')
 (directory/'picture-receipt.json').write_text(json.dumps({'contract':film['contract'],'native_source':str(native),'picture':str(output),'picture_sha256':digest(output),'project':str(project),'duration':film['duration'],'frames':round(film['duration']*film['fps']),'fps':film['fps'],'project_saved':True,'owned_ui_cleanup':'verify separately; launcher exit is not proof that Adobe child windows closed'},indent=2),encoding='utf-8')
 return output
JSX=r"""
function log(message){var f=new File(P.status);f.encoding='UTF-8';if(!f.open('w'))throw new Error('Status is not writable');f.write(message);f.close();}
var footageCache={};function footage(path){if(footageCache[path])return footageCache[path];var f=app.project.importFile(new ImportOptions(new File(path)));try{if(f.mainSource.hasAlpha)f.mainSource.alphaMode=AlphaMode.STRAIGHT;}catch(e){}footageCache[path]=f;return f;}
function tr(l,n){return l.property('ADBE Transform Group').property(n);}
function fit(l,w,h,cover){var s=(cover?Math.max(w/l.source.width,h/l.source.height):Math.min(w/l.source.width,h/l.source.height))*100;tr(l,'ADBE Position').setValue([w/2,h/2]);tr(l,'ADBE Scale').setValue([s,s]);return s;}
function textLayer(C,text,size,color,y,stroke){var l=C.layers.addText(text),p=l.property('ADBE Text Properties').property('ADBE Text Document'),d=p.value;d.font='MalgunGothicBold';d.fontSize=size;d.applyFill=true;d.fillColor=color;d.applyStroke=true;d.strokeColor=[.08,.065,.09];d.strokeWidth=stroke;d.strokeOverFill=false;d.justification=ParagraphJustification.CENTER_JUSTIFY;p.setValue(d);var b=l.sourceRectAtTime(0,false);if(b.width>1740){d.fontSize=size*1740/b.width;p.setValue(d);b=l.sourceRectAtTime(0,false);}tr(l,'ADBE Anchor Point').setValue([b.left+b.width/2,b.top+b.height/2]);tr(l,'ADBE Position').setValue([960,y]);return l;}
app.beginSuppressDialogs();app.newProject();
try{
 var C=app.project.items.addComp(P.composition,1920,1080,1,P.duration,P.fps);C.bgColor=[.985,.976,.956];
 C.layers.addSolid([.985,.976,.956],'Original paper canvas',1920,1080,1,P.duration);
 for(var i=0;i<P.shots.length;i++){
  var shot=P.shots[i],a=P.assets[shot.background],bg=a.background;
  if(bg){var bl=C.layers.add(footage(bg.file));bl.name='actual-background '+shot.id;fit(bl,1920,1080,true);tr(bl,'ADBE Opacity').setValue(shot.background_opacity===undefined?18:shot.background_opacity);bl.inPoint=shot.start;bl.outPoint=shot.end;}
  for(var j=0;j<shot.panels.length;j++){
   var panel=shot.panels[j],asset=P.assets[panel.asset],rect=panel.frame,w=Math.round(rect[2]*1920),h=Math.round(rect[3]*1080);
   var begin=shot.start+panel.reveal*(shot.end-shot.start);
   var src=app.project.items.addComp(shot.id+' source '+j,asset.width,asset.height,1,P.duration,P.fps),sourceLayer=src.layers.add(footage(asset.file));
   if(asset.media&&asset.media.kind==='video'){
    sourceLayer.startTime=begin-(panel.source_start_frame||0)/P.fps;sourceLayer.inPoint=begin;sourceLayer.outPoint=shot.end;
    try{sourceLayer.audioEnabled=false;}catch(e){}
   }
   var allowed=true,previous=0;
   for(var k=0;k<(asset.stages||[]).length;k++){
    var state=asset.stages[k],at=panel.stages[state.name];
    if(at===undefined||at===null){allowed=false;continue;}
    if(!allowed||at<previous)throw new Error('PSD stage would reveal future state out of order');
    previous=at;var sl=src.layers.add(footage(state.file));sl.name='PSD '+state.name;var time=shot.start+at*(shot.end-shot.start);sl.inPoint=time;sl.outPoint=shot.end;tr(sl,'ADBE Opacity').setValueAtTime(time,0);tr(sl,'ADBE Opacity').setValueAtTime(Math.min(shot.end,time+.14),100);
   }
   var frame=app.project.items.addComp(shot.id+' frame '+j,w,h,1,P.duration,P.fps),art=frame.layers.add(src),s=fit(art,w,h,panel.fit==='cover')/Math.max(panel.zoom_from,panel.zoom_to),begin=shot.start+panel.reveal*(shot.end-shot.start);
   tr(art,'ADBE Scale').setValueAtTime(begin,[s*panel.zoom_from,s*panel.zoom_from]);tr(art,'ADBE Scale').setValueAtTime(Math.min(shot.end,begin+1.65),[s*panel.zoom_to,s*panel.zoom_to]);
   if(panel.pan_from&&panel.pan_to){
    var window=panel.camera_window||[0,1],p0=panel.pan_from,p1=panel.pan_to;
    tr(art,'ADBE Anchor Point').setValueAtTime(begin+window[0]*(shot.end-begin),[p0[0]*asset.width,p0[1]*asset.height]);
    tr(art,'ADBE Anchor Point').setValueAtTime(begin+window[1]*(shot.end-begin),[p1[0]*asset.width,p1[1]*asset.height]);
   }
   var shown=C.layers.add(frame);shown.name=shot.id+' '+panel.asset;shown.inPoint=begin;shown.outPoint=shot.end;tr(shown,'ADBE Position').setValue([(rect[0]+rect[2]/2)*1920,(rect[1]+rect[3]/2)*1080]);
   if(panel.reveal>0){tr(shown,'ADBE Opacity').setValueAtTime(begin,0);tr(shown,'ADBE Opacity').setValueAtTime(Math.min(shot.end,begin+.12),100);}
  }
 }
 for(var n=0;n<P.subtitles.length;n++){
  var cue=P.subtitles[n],big=cue.style==='emphasis',l=textLayer(C,cue.text,big?(P.emphasis_caption_size||76):(P.normal_caption_size||50),big?[1,.81,.36]:[1,1,1],big?975:1004,big?7:5);l.name='spoken '+cue.line_id;l.inPoint=cue.start;l.outPoint=cue.end;
  if(big){tr(l,'ADBE Scale').setValueAtTime(cue.start,[94,94]);tr(l,'ADBE Scale').setValueAtTime(Math.min(cue.end,cue.start+.12),[102,102]);tr(l,'ADBE Scale').setValueAtTime(Math.min(cue.end,cue.start+.23),[100,100]);}
 }
 var mix=C.layers.add(footage(P.audio));mix.name='Locked source-bound final mix';mix.inPoint=0;mix.outPoint=P.duration;
 var rq=app.project.renderQueue.items.add(C);rq.outputModule(1).file=new File(P.native);app.project.save(new File(P.project));
 for(var z=0;z<P.samples.length;z++)C.saveFrameToPng(P.samples[z],new File(P.sample_directory+'/frame-'+P.samples[z]+'.png'));
 app.project.save(new File(P.project));app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES);log('success|'+P.project);
}catch(error){log('error|'+String(error));throw error;}finally{app.endSuppressDialogs(false);}
"""

if __name__=='__main__':
 import argparse
 parser=argparse.ArgumentParser(description='Render a source-reviewed, immutable frame-clock native PSD review film')
 parser.add_argument('plan');parser.add_argument('--output',required=True);parser.add_argument('--compose-only',action='store_true')
 args=parser.parse_args();print(produce(json.loads(Path(args.plan).read_text(encoding='utf-8')),args.output,args.compose_only))

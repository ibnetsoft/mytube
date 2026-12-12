"""Execute saved flat-image/video camera and effects in Adobe AE, without a substitute renderer."""
import copy
import json
import math
from saved_scene_execution import validate_lights
from pathlib import Path

VERSION = 'adobe_flat_scene/v1'

def prepare(source, scene, motion, direction):
    source = Path(source)
    duration = float(scene['end']) - float(scene['start'])
    if not math.isfinite(duration) or not .1 <= duration <= 3600:
        raise ValueError('Invalid finalized scene duration')
    if scene['source_kind'] == 'video':
        from ae_scene_production import _video_info
        info = _video_info(source)
        width, height = info['width'], info['height']
        # A sample-accurate audio boundary can sit just beyond the same
        # quantized video frame boundary (12.2514s vs 294/24). Accept only
        # identical verified frame clocks, never an actually missing frame.
        fps=motion['fps']
        same_clock=(info.get('fps')==fps and info.get('frames')==math.floor(duration*fps+.5)
                    and 0 <= duration-info['duration'] < .5/fps)
        if info['duration'] + .001 < duration and not same_clock:
            raise ValueError('Source video is shorter than finalized narration; AE will not freeze, loop or retime it')
    else:
        from PIL import Image
        with Image.open(source) as image:
            width, height = image.size
    if not 1 <= width <= 30000 or not 1 <= height <= 30000:
        raise ValueError('Unsupported source canvas')
    keys = copy.deepcopy(direction['keys'])
    if not 2 <= len(keys) <= 8 or keys[0]['t'] != 0 or keys[-1]['t'] != 1:
        raise ValueError('AE camera needs saved keys spanning the entire scene')
    limits = {'t':(0,1),'x':(0,1),'y':(0,1),'scale':(1,2),'rotation':(-8,8),'opacity':(0,100)}
    for i, key in enumerate(keys):
        for name, (lo, hi) in limits.items():
            v = key.get(name)
            if isinstance(v, bool) or not isinstance(v,(int,float)) or not math.isfinite(v) or not lo <= v <= hi:
                raise ValueError('Invalid saved camera key: ' + name)
        if i and key['t'] <= keys[i-1]['t']:
            raise ValueError('AE camera keys must increase')
    if direction['fit'] not in ('contain','cover'):
        raise ValueError('Invalid saved fit')
    fps = motion['fps']
    if fps not in (24,30):
        raise ValueError('Unsupported final frame rate')
    size = (1080,1920) if motion['aspect'] == '9:16' else (1920,1080)
    identity = [{'t':t,'x':0,'y':0,'scale':1,'rotation':0,'opacity':100} for t in (0,1)]
    runtime=scene.get('_mouth_runtime') or {}
    if runtime.get('enabled'):
        from ae_mouth import digest
        for speaker in runtime.get('speakers',[]):
            for pose in ('closed','half','open'):
                if digest(Path(speaker['layers'][pose]))!=speaker['layer_sha256'][pose]:raise ValueError('Reviewed mouth patch changed before AE rendering')
    plan = {'width':width,'height':height,'output':{'width':size[0],'height':size[1]},
            'camera':keys,'fit':direction['fit'],'layers':[{'id':'original','role':'background','z_index':0,'motion':identity}],
            'effects':copy.deepcopy(direction.get('effects',[])),'lights':validate_lights(direction.get('lights',[])),
            'mouth_runtime':copy.deepcopy(scene.get('_mouth_runtime')),
            'transition':{'in':'none','out':'none','fraction':0}}
    from ae_scene_effects import validate_effects
    validate_effects(plan)
    return {'plan':plan,'layers':{'original':source},'flat_media':True,'video_source':scene['source_kind']=='video','fps':fps}

def write_jsx(plan, layer_paths, project, native, jsx, duration, fps=24):
    from ae_scene_animation import SCENE_JSX
    from ae_scene_effects import EFFECTS_JSX
    from speech_bubble_raster import prepare_plan
    plan = copy.deepcopy(plan)
    prepare_plan(plan, jsx.parent / (jsx.stem + '-bubble-images'))
    from editor_timed_effects import validate_timed_overlays
    validate_timed_overlays(plan, duration, fps)
    for effect in plan['effects']:
        if (effect['end']-effect['start'])*duration*fps < 3:
            raise ValueError('Saved AE effect must span at least three output frames')
    data = {'plan':plan,'layers':plan['layers'],'files':{k:str(Path(v).resolve()) for k,v in layer_paths.items()},
            'duration':duration,'fps':fps,'project':str(project.resolve()),'native':str(native.resolve()),
            'status':str(jsx.with_suffix('.status.txt').resolve())}
    script = SCENE_JSX.replace('/* SCENE_EFFECTS */', EFFECTS_JSX)
    graphic_js=''
    if plan.get('wuxia_runtime') or plan.get('ae_playbook'):
        script=script.replace('item.outputModule(1).file=new File(S.native);', 'var om=item.outputModule(1),lt=null; for(var ti=0;ti<om.templates.length;ti++){if(/^H\\.264/i.test(om.templates[ti]) && /15\\s*Mbps/i.test(om.templates[ti])){lt=om.templates[ti];break;}} if(!lt)throw new Error("Missing H.264 15Mbps template: "+om.templates.join(",")); om.applyTemplate(lt); om.file=new File(S.native);')
    if plan.get('wuxia_runtime'):
        from wuxia_native_timeline import jsx as wuxia_jsx
        # Each SHA-verified Wuxia state/patch is independently object-covered by wimage.
        # The generic original layer is disabled; its pixel canvas need not equal output.
        script=script.replace('if(footage.width!==W || footage.height!==H) throw new Error("Layer canvas mismatch "+L.id);','')
        # Web vectors and PNG artwork use non-linear sRGB channel compositing.
        script=script.replace('    ownsProject=true;', '    ownsProject=true; app.project.workingSpace=""; app.project.linearBlending=false; app.project.linearizeWorkingSpace=false; app.project.bitsPerChannel=8;')
        source_js,graphic_js=wuxia_jsx(plan['wuxia_runtime'],duration,fps)
        script=script.replace('    applySceneEffects(source,semanticLayers);',source_js+'\n    applySceneEffects(source,semanticLayers);')
    faces = plan.get('face_expressions') or ([plan['face_expression']] if plan.get('face_expression') else [])
    if faces and not (plan.get('mouth_runtime') or {}).get('enabled'):
        from editor_face_expression import jsx as face_jsx
        anchor = '    applySceneEffects(source,semanticLayers);'
        script = script.replace(anchor, ''.join(face_jsx(face, 'source', duration) for face in faces) + anchor)
    if plan.get('editor_face_motion'):
        from editor_face_motion import jsx as face_motion_jsx
        anchor = '    applySceneEffects(source,semanticLayers);'
        script = script.replace(anchor, face_motion_jsx(plan['editor_face_motion']) + anchor)
    if plan.get('ambient_runtime'):
        from ambient_loop import jsx as ambient_jsx
        script=script.replace('    applySceneEffects(source,semanticLayers);',ambient_jsx(plan['ambient_runtime'],duration,fps)+'\n    applySceneEffects(source,semanticLayers);')
    from wuxia_ae_playbook import native_jsx
    authored_js = native_jsx(plan)
    if authored_js:
        script=script.replace('    applySceneEffects(source,semanticLayers);',authored_js+'\n    applySceneEffects(source,semanticLayers);')
    if plan.get('mouth_runtime'):
        from ae_mouth import mouth_jsx
        mouth_script = mouth_jsx(plan['mouth_runtime'])
        if plan['mouth_runtime'].get('enabled') and faces:
            from editor_face_expression import jsx as face_jsx
            anchor = '    var mouthPoses = ["closed", "half", "open"];'
            mouth_script = mouth_script.replace(anchor, ''.join(face_jsx(face, 'mouthComp', duration) for face in faces)+anchor)
        script=script.replace('var footage=app.project.importFile(new ImportOptions(f));', 'var footage=app.project.importFile(new ImportOptions(f)); footage=(function(footage){var DUR=S.duration,FPS=S.fps;'+mouth_script+' return footage;})(footage);')
    # Original footage remains at 1x; only saved camera transforms are animated.
    script = script.replace('layer.outPoint=S.duration;', 'layer.outPoint=S.duration; if(layer.hasAudio) layer.audioEnabled=false;')
    if whip := plan.get('editor_whip_pan'):
        anchor = '    V.property("ADBE Position").setValue([O.width/2,O.height/2]);'
        if whip['version'] == 1:
            script = script.replace(anchor, anchor + ' comp.motionBlur=true; comp.shutterAngle=180; comp.shutterPhase=-90; view.motionBlur=true;')
        else:
            script = script.replace(anchor, anchor + ' view.quality=LayerQuality.BEST; view.samplingQuality=LayerSamplingQuality.BICUBIC; view.motionBlur=false;')
    if plan['fit'] == 'contain':
        script = script.replace('base=Math.max(O.width/W,O.height/H)', 'base=Math.min(O.width/W,O.height/H)')
    start = script.index('    var opacity=V.property("ADBE Opacity"),T=P.transition;')
    end = script.index('    var item=app.project.renderQueue.items.add(comp);', start)
    script = script[:start] + '''    var opacity=V.property("ADBE Opacity");
    for(var a=0;a<P.camera.length;a++) key(opacity,P.camera[a].t,P.camera[a].opacity);
    linear(opacity);
''' + script[end:]
    if graphic_js:
        script=script.replace('    var item=app.project.renderQueue.items.add(comp);',graphic_js+'\n    var item=app.project.renderQueue.items.add(comp);')
    if plan.get('speech_bubbles') and not plan.get('wuxia_runtime'):
        from speech_bubble_shapes import BUBBLE_JSX
        script=script.replace('    var item=app.project.renderQueue.items.add(comp);', BUBBLE_JSX+'\n    var item=app.project.renderQueue.items.add(comp);')
    if plan.get('editor_typography'):
        from editor_typography import EDITOR_TYPOGRAPHY_JSX, validate_editor_paint
        validate_editor_paint(plan['editor_typography']['items'], plan['output'])
        script=script.replace('    var item=app.project.renderQueue.items.add(comp);', EDITOR_TYPOGRAPHY_JSX+'\n    var item=app.project.renderQueue.items.add(comp);')
    if plan.get('scene_panel_composition'):
        from scene_panel_composition import with_panels
        script=with_panels(script)
        script=script.replace('    ownsProject=true;', '    ownsProject=true; app.project.workingSpace=""; app.project.linearBlending=false; app.project.linearizeWorkingSpace=false; app.project.bitsPerChannel=8;')
    from editor_impact_shake import with_editor_shake_jsx
    from video_toon import with_jsx as with_video_toon_jsx
    script=with_video_toon_jsx(script,plan)
    script = with_editor_shake_jsx(script, plan)
    from editor_timed_specials import with_timed_camera_jsx
    script = with_timed_camera_jsx(script, plan)
    jsx.write_text('var S = '+json.dumps(data,ensure_ascii=True,allow_nan=False)+';\n'+script,encoding='utf-8')

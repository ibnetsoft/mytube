"""Scene-editor transforms for ordinary uploaded artwork and incoming footage."""
import math


def with_image_motion_jsx(script, camera):
    for endpoint in ('from', 'to'):
        pose = camera.get(endpoint, {})
        for name, low, high in [('x',-18,18), ('y',-18,18), ('scale',1,1.36)]:
            value = pose.get(name)
            if type(value) not in (int,float) or not math.isfinite(value) or not low - 1e-8 <= value <= high + 1e-8:
                raise ValueError('씬 카메라 위치와 배율을 확인해 주세요.')
    begin = script.index('    V.property("ADBE Position").setValue([O.width/2,O.height/2]);')
    end = script.index('    var opacity=V.property("ADBE Opacity")', begin)
    return script[:begin] + '''
    var cameraFrom=P.editor_image_motion.from,cameraTo=P.editor_image_motion.to;
    var cameraPosition=V.property("ADBE Position"),cameraScale=V.property("ADBE Scale");
    V.property("ADBE Anchor Point").setValue([W/2,H/2]);
    for(var frame=0;frame<Math.ceil(S.duration*S.fps);frame++){
      var at=frame/S.fps,eased=(1-Math.cos(Math.PI*at/S.duration))/2;
      var dx=cameraFrom.x+(cameraTo.x-cameraFrom.x)*eased,dy=cameraFrom.y+(cameraTo.y-cameraFrom.y)*eased;
      var zoom=(cameraFrom.scale+(cameraTo.scale-cameraFrom.scale)*eased)*base*100;
      cameraPosition.setValueAtTime(at,[O.width*(.5+dx/100),O.height*(.5+dy/100)]);
      cameraScale.setValueAtTime(at,[zoom,zoom]);
    }
    linear(cameraPosition);linear(cameraScale);
''' + script[end:]


def displaced_previous(x, y):
    # xfade custom expressions run once per YUV plane.
    return f'if(eq(PLANE,0),a0({x},{y}),if(eq(PLANE,1),a1({x},{y}),a2({x},{y})))'


MORPH = displaced_previous('(X-W/2)/(1+.16*(1-P))+W/2','(Y-H/2)/(1+.16*(1-P))+H/2')
RIPPLE = displaced_previous('X+.012*W*sin(2*PI*(Y/H*4+P))*sin(PI*P)','Y')
TRANSITIONS = {
    'diagonal_wipe':'diagtl', 'morph':f"custom:expr='{MORPH}*P+B*(1-P)'", 'darken':'fadeblack', 'brighten':'fadewhite',
    'color_blend':'distance', 'grayscale_fade':'fadegrays', 'wipe_down':'wipedown', 'focus':'hblur',
    'ripple':f"custom:expr='{RIPPLE}*P+B*(1-P)'", 'clockwise':'radial',
    'blinds':"custom:expr='if(lt(mod(Y,H/12)/(H/12),P),A,B)'", 'circle_spread':'circleopen',
    'horizontal_lines':'hlslice', 'push':'slideleft', 'zoom':'zoomin', 'wipe_left':'wipeleft',
    'wipe_right':'wiperight', 'wipe_up':'wipeup', 'dissolve':'fade', 'blur':'hblur',
    'directional_warp':'squeezeh', 'static':'dissolve', 'mosaic':'pixelize',
}


def incoming_transition(clip, entry, directory, download, fps):
    from ae_media_utils import ffmpeg, run
    from ae_scene_production import _video_info
    from motion_automation_worker import original_preview
    name = entry['effect']
    effect = TRANSITIONS[name]
    info = _video_info(clip)
    source = download(entry['asset'], 'previous-cut-source')
    still = directory / 'previous-cut-frame.png'
    if entry.get('scene_panel_composition') is not None:
        from scene_panel_composition import boundary_frame
        still = boundary_frame(source,entry,directory/'previous-panels',fps,last=True,
                               aspect='16:9' if info['width']>=info['height'] else '9:16')
    elif entry['kind'] == 'video':
        # Use the last displayed source frame of the previous cut at original speed.
        at = max(0, (math.ceil(entry['duration'] * fps - 1e-7) - 1) / fps)
        run([ffmpeg(),'-v','error','-y','-ss',str(at),'-i',str(source),'-frames:v','1',str(still)])
        if not still.is_file():
            raise ValueError('이전 씬 원본 영상의 마지막 프레임을 읽을 수 없습니다.')
    elif entry['kind'] == 'psd':
        still = original_preview(source,'psd',still)
    else:
        still = source
    w, h, frames = info['width'], info['height'], info['frames']
    if frames < 2:
        raise ValueError('화면 전환을 적용할 프레임이 부족합니다.')
    transition_frames = min(frames-1, max(1,round(.52*fps)))
    duration = transition_frames / fps
    fit = (f'scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h}' if entry.get('fit')=='cover'
           else f'scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2')
    # Focus resolves from a briefly softened incoming shot. A plain blur instead sweeps across the boundary.
    incoming_focus = f"gblur=sigma=4:enable='between(n,1,{transition_frames-2})'," if name=='focus' else ''
    filters = (f'[0:v]{fit},setsar=1,format=yuv444p,settb=1/{fps}[a];'
               f'[1:v]setsar=1,format=yuv444p,settb=1/{fps},split[b][remainder];'
               f'[a][b]xfade=transition={effect}:duration={duration:.9f}:offset=0,{incoming_focus}trim=end_frame={transition_frames},setpts=PTS-STARTPTS[head];'
               f'[remainder]trim=start_frame={transition_frames},setpts=PTS-STARTPTS[tail];'
               f'[head][tail]concat=n=2:v=1:a=0,settb=1/{fps},setpts=N[v]')
    output = directory / 'scene-entry.mp4'
    run([ffmpeg(),'-v','error','-y','-loop','1','-framerate',str(fps),'-i',str(still),'-i',str(clip),
         '-filter_complex',filters,'-map','[v]','-frames:v',str(frames),'-r',str(fps),'-an','-c:v','libx264','-pix_fmt','yuv420p',str(output)])
    return output

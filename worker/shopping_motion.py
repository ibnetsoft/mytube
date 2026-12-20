"""Source-bound small-part compositing for reviewed apparel shots.

Only explicitly reviewed eye apertures receive generated motion. The fixed
source supplies the rest of the face, garment, hands and background.
"""
from pathlib import Path
import hashlib
import json
import math
import subprocess


CONTRACT = 'shopping_protected_eyes/v1'


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def reviewed_mask(manifest, source_sha, width, height):
    import cv2
    import numpy as np
    if (manifest.get('contract') != CONTRACT or manifest.get('source_sha256') != source_sha
            or manifest.get('pixel_reviewed') is not True or manifest.get('moving_part') != 'eye_apertures'
            or manifest.get('canvas') != [width, height]):
        raise ValueError('Reviewed source-bound eye apertures are required')
    polygons = manifest.get('polygons')
    if not isinstance(polygons, list) or len(polygons) != 2:
        raise ValueError('Exactly two reviewed eye apertures are required')
    mask = np.zeros((height, width), np.uint8)
    for polygon in polygons:
        if not isinstance(polygon, list) or not 4 <= len(polygon) <= 32:
            raise ValueError('Invalid eye aperture')
        points = np.asarray(polygon, dtype=float)
        if points.shape != (len(polygon), 2) or not np.isfinite(points).all():
            raise ValueError('Invalid aperture coordinates')
        if ((points[:, 0] < 0) | (points[:, 0] >= width) | (points[:, 1] < 0)
                | (points[:, 1] >= height*.45)).any():
            raise ValueError('Aperture outside reviewed upper-face canvas')
        x,y,w,h = cv2.boundingRect(points.astype(np.float32))
        if w > width*.09 or h > height*.025 or w < 3 or h < 2:
            raise ValueError('Aperture is not an isolated small eye region')
        cv2.fillPoly(mask, [np.rint(points).astype(np.int32)], 255)
    # Feather inward only: no background/adjacent face pixel can enter the mask.
    alpha = np.minimum(cv2.distanceTransform(mask, cv2.DIST_L2, 3)/1.5, 1).astype(np.float32)
    if not 0 < int((alpha > 0).sum()) < width*height*.002:
        raise ValueError('Moving area exceeds isolated eyes')
    return alpha


def composite(source, donor, alpha, strength=1):
    import numpy as np
    weight = (alpha*max(0,min(1,strength)))[...,None]
    result = np.rint(source.astype(float)*(1-weight)+donor.astype(float)*weight).astype(np.uint8)
    if not np.array_equal(result[alpha == 0], source[alpha == 0]):
        raise ValueError('Protected source pixels changed')
    return result


def blink_motion_weights(baseline, measured):
    """Keep source eyes during unrequested closure/unknown tracking, at the same clock."""
    import numpy as np
    if (not isinstance(baseline,list) or len(baseline)!=2
            or any(not isinstance(v,(int,float)) or not math.isfinite(v) or v<=0 for v in baseline)):
        raise ValueError('Source-bound eye openness required for blink exclusion')
    weights=np.ones(len(measured),dtype=float);excluded=[]
    for index,value in enumerate(measured):
        if value is not None and (not isinstance(value,list) or len(value)!=2
                or any(not isinstance(v,(int,float)) or not math.isfinite(v) or v<0 for v in value)):
            raise ValueError('Invalid actual donor eye openness')
        if value is None or any(value[eye]<baseline[eye]*.65 for eye in range(2)):
            excluded.append(index)
            weights[max(0,index-2):min(len(measured),index+3)]=0
    return np.convolve(np.pad(weights,(2,2),mode='edge'),np.ones(5)/5,mode='valid'),excluded


def source_eye_palette(donor, source):
    """Match each reviewed eye's channel CDF to the original ocular pixels.

    Donor motion must not introduce a new white highlight or iris palette.
    """
    import numpy as np
    result=donor.copy()
    for channel in range(3):
        values,indices,counts=np.unique(donor[:,channel],return_inverse=True,return_counts=True)
        target,target_counts=np.unique(source[:,channel],return_counts=True)
        mapped=np.interp(np.cumsum(counts)/counts.sum(),np.cumsum(target_counts)/target_counts.sum(),target)
        result[:,channel]=np.rint(mapped[indices]).astype(np.uint8)
    return result


def motion_clock_frames(duration,motion_seconds,visible_duration=None,fps=24):
    frames=round(float(duration)*fps)
    visible=frames if visible_duration is None else min(frames,round(float(visible_duration)*fps))
    motion=min(visible,round(float(motion_seconds)*fps))
    if not 1<=motion<=visible<=frames<=240:raise ValueError('Invalid reviewed motion window')
    hold=visible-motion
    return frames,motion,hold,frames-visible


def protect_video(source, donor, directory, manifest, duration, ffmpeg, visible_duration=None):
    import cv2
    import numpy as np
    from PIL import Image
    source, donor, directory = Path(source),Path(donor),Path(directory)
    directory.mkdir(exist_ok=True,parents=True)
    width,height = manifest.get('canvas', [0,0])
    if (width,height) != (720,1280):
        raise ValueError('Reviewed portrait canvas must be 720x1280')
    alpha=reviewed_mask(manifest,sha(source),width,height)
    source_rgb=np.asarray(Image.open(source).convert('RGB').resize((width,height),Image.Resampling.LANCZOS))
    fps=24
    frames,motion_frames,hold_frames,tail_frames=motion_clock_frames(duration,manifest.get('motion_seconds',2.5),visible_duration,fps)
    eye_strength=np.ones(motion_frames,dtype=float)
    blink_frames=[]
    eye_observations=None
    source_geometry=None
    if manifest.get('exclude_unrequested_blinks') is True:
        from worker.shopping_face_landmarks import video_eye_observations
        baseline=manifest.get('landmark_proposal',{}).get('eye_openness')
        eye_observations=video_eye_observations(donor,motion_frames)
        measured=[value['openness'] if value else None for value in eye_observations]
        if len(measured)!=motion_frames:raise ValueError('Incomplete actual donor eye review')
        # Brief source-eye blends around excluded lids do not retime the donor.
        eye_strength,blink_frames=blink_motion_weights(baseline,measured)
        if manifest.get('motion_texture')=='approved_source':
            from worker.shopping_face_landmarks import eye_candidates
            normalized=directory/'approved-source-720.png'
            Image.fromarray(source_rgb).save(normalized)
            source_geometry=eye_candidates(normalized)
            if not source_geometry or len(source_geometry.get('relative_irises',[]))!=2:
                raise ValueError('Source-bound pupil basis is required')
    regions=manifest.get('tracking_rois')
    if not isinstance(regions,list) or len(regions)!=2:
        raise ValueError('Two reviewed eye tracking ROIs required')
    trackers=[]
    for index,crop in enumerate(regions):
        if not isinstance(crop,list) or len(crop)!=4 or not all(isinstance(v,int) for v in crop):raise ValueError('Invalid eye tracking ROI')
        x,y,w,h=crop
        if not (0<=x<x+w<=width and 0<=y<y+h<=height*.45 and 20<w<width*.15 and 20<h<height*.06):raise ValueError('Tracking ROI outside small eye context')
        part=np.zeros((height,width),np.uint8)
        cv2.fillPoly(part,[np.rint(manifest['polygons'][index]).astype(np.int32)],255)
        if np.any(part) and int(part.sum()) != int(part[y:y+h,x:x+w].sum()):raise ValueError('Tracking ROI does not contain its reviewed eye')
        template=cv2.cvtColor(source_rgb[y:y+h,x:x+w],cv2.COLOR_RGB2GRAY).astype(np.float32)/255
        context_eye=part.copy()
        landmark_eyes=manifest.get('landmark_proposal',{}).get('polygons')
        if isinstance(landmark_eyes,list) and len(landmark_eyes)==2:
            cv2.fillPoly(context_eye,[np.rint(landmark_eyes[index]).astype(np.int32)],255)
        tracking_mask=255-cv2.dilate(context_eye[y:y+h,x:x+w],np.ones((5,5),np.uint8))
        trackers.append((crop,template,tracking_mask,part>0))
    target=directory/'protected-motion.mp4'
    temporary=directory/'protected-motion.pending.mp4'
    command=[str(ffmpeg),'-v','error','-y','-f','rawvideo','-pixel_format','rgb24','-video_size',f'{width}x{height}',
             '-framerate',str(fps),'-i','pipe:0','-an','-c:v','libx264','-crf','0','-pix_fmt','yuv420p','-movflags','+faststart',str(temporary)]
    process=subprocess.Popen(command,stdin=subprocess.PIPE,stderr=subprocess.PIPE,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    cap=cv2.VideoCapture(str(donor));tracks=[];previous_gray=None;tracked=[];gaze_offsets=[np.zeros(2),np.zeros(2)]
    if abs(cap.get(cv2.CAP_PROP_FPS)-fps)>.05:
        cap.release();process.terminate();process.wait(timeout=15)
        raise ValueError('Reviewed small motion must retain its original 24fps speed')
    try:
        for _ in range(hold_frames):process.stdin.write(source_rgb.tobytes())
        for number in range(motion_frames):
            ok,frame=cap.read()
            if not ok:raise ValueError('Actual motion source is too short; no looping or slowdown')
            if frame.shape[:2]!=(height,width):frame=cv2.resize(frame,(width,height),interpolation=cv2.INTER_LANCZOS4)
            rgb=cv2.cvtColor(frame,cv2.COLOR_BGR2RGB)
            full_gray=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY)
            aligned=source_rgb.copy();frame_tracks=[]
            for eye,(crop,template,tracking_mask,part) in enumerate(trackers):
                if manifest.get('motion_texture')=='approved_source':
                    if source_geometry is None or eye_observations is None:
                        raise ValueError('Source-bound pupil trajectories required')
                    observation=eye_observations[number]
                    delta=np.zeros(2)
                    if observation:
                        relative=np.asarray(observation['relative_irises'][eye])-np.asarray(source_geometry['relative_irises'][eye])
                        axis=np.asarray(source_geometry['eye_axes'][eye]);perpendicular=np.array([-axis[1],axis[0]])
                        delta=np.clip(relative[0]*axis+relative[1]*perpendicular,[-.75,-.35],[.75,.35])
                    gaze_offsets[eye]=gaze_offsets[eye]*.6+delta*.4
                    movement=np.eye(2,3,dtype=np.float32);movement[:,2]=gaze_offsets[eye]
                    shifted=cv2.warpAffine(source_rgb,movement,(width,height),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT)
                    aligned[part]=shifted[part]
                    frame_tracks.append({'eye':eye,'method':'source_relative_iris_landmarks','observation_available':observation is not None,'source_offset':gaze_offsets[eye].tolist()})
                    continue
                x,y,w,h=crop
                gray=cv2.cvtColor(rgb[y:y+h,x:x+w],cv2.COLOR_RGB2GRAY).astype(np.float32)/255
                if previous_gray is None:
                    transform=np.eye(2,3,dtype=np.float32)
                    correlation,transform=cv2.findTransformECC(template,gray,transform,cv2.MOTION_TRANSLATION,
                        (cv2.TERM_CRITERIA_EPS|cv2.TERM_CRITERIA_COUNT,100,.00001),tracking_mask,3)
                    if not math.isfinite(correlation) or correlation<.95 or np.abs(transform[:,2]).max()>6:
                        raise ValueError('Initial eye source cannot be aligned safely')
                    feature_mask=np.zeros((height,width),np.uint8)
                    feature_mask[y:y+h,x:x+w]=tracking_mask
                    points=cv2.goodFeaturesToTrack(full_gray,maxCorners=24,qualityLevel=.02,minDistance=3,mask=feature_mask,blockSize=3)
                    if points is None or len(points)<5:raise ValueError('Insufficient reviewed eye-context tracking features')
                    tracked.append({'points':points,'initial':points.copy(),'offset':transform[:,2].copy(),'initial_correlation':float(correlation)})
                else:
                    state=tracked[eye]
                    moved,status,_error=cv2.calcOpticalFlowPyrLK(previous_gray,full_gray,state['points'],None,winSize=(15,15),maxLevel=2)
                    back,back_status,_=cv2.calcOpticalFlowPyrLK(full_gray,previous_gray,moved,None,winSize=(15,15),maxLevel=2)
                    valid=(status[:,0]==1)&(back_status[:,0]==1)&(np.linalg.norm(back-state['points'],axis=2)[:,0]<.8)
                    if valid.sum()<5:raise ValueError('Eye-context tracking lost; no unreviewed fallback')
                    moved=moved[valid];initial=state['initial'][valid]
                    offsets=(moved-initial).reshape(-1,2)
                    median=np.median(offsets,axis=0)
                    if float(np.median(np.linalg.norm(offsets-median,axis=1)))>2.5:raise ValueError('Eye-context motion is not locally consistent')
                    transform=np.eye(2,3,dtype=np.float32);transform[:,2]=state['offset']+median
                    if np.abs(transform[:,2]).max()>24:raise ValueError('Eye donor leaves reviewed small-motion envelope')
                    state.update(points=moved,initial=initial)
                    correlation=state['initial_correlation']
                local=cv2.warpAffine(rgb,transform,(width,height),flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP,borderMode=cv2.BORDER_REFLECT)
                aligned[part]=source_eye_palette(local[part],source_rgb[part]) if manifest.get('match_source_eye_palette') is True else local[part]
                frame_tracks.append({'eye':eye,'initial_correlation':float(correlation),'tracked_context_points':len(tracked[eye]['points']),'transform':transform.tolist()})
            # A four-frame entry blends the first actual donor aperture; nothing outside it moves.
            exit_strength=min(1,(motion_frames-1-number)/4) if tail_frames else 1
            rendered=composite(source_rgb,aligned,alpha,min(1,number/4)*exit_strength*eye_strength[number])
            process.stdin.write(rendered.tobytes())
            if number in (0,12,24,36,48,motion_frames-1):Image.fromarray(rendered).save(directory/f'review-frame-{number:03d}.png')
            tracks.append({'frame':number,'eyes':frame_tracks})
            previous_gray=full_gray
        for _ in range(tail_frames):process.stdin.write(source_rgb.tobytes())
        process.stdin.close()
        error=process.stderr.read().decode('utf-8',errors='replace')
        if process.wait(timeout=60):raise RuntimeError(error[-1500:])
        temporary.replace(target)
    except BaseException:
        if process.poll() is None:process.terminate();process.wait(timeout=15)
        raise
    finally:cap.release()
    mask=np.rint(alpha*255).astype(np.uint8)
    Image.fromarray(mask).save(directory/'reviewed-eye-alpha.png')
    overlay=source_rgb.copy();overlay[alpha>0]=np.array([255,40,80],dtype=np.uint8)
    Image.fromarray(overlay).save(directory/'reviewed-eye-overlay.png')
    report={'contract':CONTRACT,'source_sha256':sha(source),'donor_sha256':sha(donor),'output_sha256':sha(target),
        'manifest':manifest,'frames':frames,'fps':fps,'duration':frames/fps,'actual_motion_frames':motion_frames,
        'start_hold_frames':hold_frames,'end_hold_frames':tail_frames,'visible_window_frames':frames-tail_frames,
        'changed_area_pixels':int((alpha>0).sum()),'protected_pixels_exact_before_encoding':True,
        'background_garment_face_outside_eyes':'fixed approved source pixels',
        'raw_motion_preserved':not bool(blink_frames) and manifest.get('motion_texture')!='approved_source',
        'motion_speed_preserved':True,'excluded_donor_blink_frames':blink_frames,'audio_tracks':0,
        'source_eye_palette_matched':manifest.get('match_source_eye_palette') is True and manifest.get('motion_texture')!='approved_source',
        'original_eye_texture_reused':manifest.get('motion_texture')=='approved_source',
        'generated_eye_pixels_used':manifest.get('motion_texture')!='approved_source',
        'motion_texture':manifest.get('motion_texture','generated_apertures'),'gaze_offset_limit_pixels':[.75,.35] if manifest.get('motion_texture')=='approved_source' else None,
        'tracking':tracks,'visual_output_reviewed':False}
    (directory/'preservation-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    return target,report
